/**
 * The budget for one request to the model. Pure functions, no I/O.
 *
 * One request should not cost a day's allowance or outgrow the upload limit,
 * whichever screen it comes from. Material that is longer than the budget is
 * sampled from beginning to end rather than cut off after its first pages, so
 * what comes back still reflects the whole document.
 */
import type { AIImagePart } from "@shared/lib/fileExtract";
import { estimateTokens } from "@shared/lib/tokenEstimate";

/* The budget for one request. Text is counted in tokens (as estimateTokens
   counts them), because that is what a request costs by, and the same number
   of characters is three times the tokens in Chinese and twice in a page of
   formulas. 19,000 is about 48,000 characters of English notes: a full
   chapter, or a long slide deck.
   A page image costs about 1.5k tokens and a few hundred kilobytes. Scans and
   photos are the material itself and may fill every image slot; figure pages
   from a file that also has text are extra (on slides they are often only a
   logo), so they get fewer. */
export const TEXT_BUDGET = 19_000;
const IMAGE_LIMIT = 6;
const FIGURE_LIMIT = 3;
const IMAGE_BYTES = 2_600_000;
const SINGLE_IMAGE_BYTES = 3_800_000;
/** Size of one excerpt when a text has to be sampled, in characters. */
const EXCERPT = 3_000;
/** Every file keeps at least this many tokens, however many share the budget. */
const FILE_FLOOR = 700;
const GAP = "\n\n[...]\n\n";

/** Evenly spaced excerpts from a text that is longer than `budget`
 *  characters. */
export function sampleText(text: string, budget: number): string {
  if (text.length <= budget) return text;
  const count = Math.max(2, Math.floor(budget / EXCERPT));
  const size = Math.floor(budget / count);
  const step = (text.length - size) / (count - 1);
  const excerpts: string[] = [];
  for (let i = 0; i < count; i++) {
    let start = Math.round(i * step);
    // Begin on a fresh line when one is close, rather than mid-sentence.
    if (start > 0) {
      const lineBreak = text.indexOf("\n", start);
      if (lineBreak !== -1 && lineBreak - start < 200) start = lineBreak + 1;
    }
    excerpts.push(text.slice(start, start + size).trim());
  }
  return excerpts.join(GAP);
}

interface TextPart {
  name: string;
  text: string;
}

/** Share the text budget (in tokens) between files in proportion to their
 *  size. */
export function fitText(
  parts: TextPart[],
  budget: number = TEXT_BUDGET
): { parts: TextPart[]; sampled: boolean } {
  const sizes = parts.map((p) => estimateTokens(p.text));
  const total = sizes.reduce((sum, size) => sum + size, 0);
  if (total <= budget) return { parts, sampled: false };
  const floor = Math.min(FILE_FLOOR, Math.floor(budget / parts.length));
  return {
    sampled: true,
    parts: parts.map((p, i) => {
      const size = sizes[i]!;
      const share = Math.max(floor, Math.floor((size / total) * budget));
      // From tokens back to characters, at the rate of this file's own text.
      const characters =
        size > 0 ? Math.floor((share / size) * p.text.length) : 0;
      return { name: p.name, text: sampleText(p.text, characters) };
    }),
  };
}

interface ImagePart {
  name: string;
  image: AIImagePart;
  /** The file has no text: this image is the only way to read it. */
  primary: boolean;
}

/** Keep an evenly spread subset of the images that fits the count and size. */
export function fitImages(
  images: ImagePart[],
  limit: number = IMAGE_LIMIT,
  maxBytes: number = IMAGE_BYTES
): { images: ImagePart[]; sampled: boolean } {
  let kept = images;
  if (kept.length > limit) {
    const step = limit > 1 ? (kept.length - 1) / (limit - 1) : 0;
    const picked = new Set<number>();
    for (let i = 0; i < limit; i++) picked.add(Math.round(i * step));
    kept = kept.filter((_, i) => picked.has(i));
  }
  const within: ImagePart[] = [];
  let bytes = 0;
  for (const item of kept) {
    const size = item.image.base64.length;
    // A lone image may run over the shared size (one large photo is still
    // worth sending) as long as the request itself stays under the limit.
    const alone = within.length === 0 && maxBytes >= IMAGE_BYTES;
    if (alone ? size > SINGLE_IMAGE_BYTES : bytes + size > maxBytes) continue;
    bytes += size;
    within.push(item);
  }
  return { images: within, sampled: within.length < images.length };
}

/** One file after reading: its text and page images, under a caller's key. */
export interface ReadFile {
  key: string;
  text: string;
  images: AIImagePart[];
}

export interface FittedMaterials {
  /** Text to send for each file key (possibly excerpts). */
  texts: Map<string, string>;
  /** Images to send for each file key. */
  images: Map<string, AIImagePart[]>;
  /** True when text, or pages of a scan, had to be left out. */
  sampled: boolean;
}

/**
 * Fit a set of read files to the budget for one request. Used by card and
 * test generation and by the chat, so every route to the model carries the
 * same ceiling.
 */
export function fitMaterials(files: ReadFile[]): FittedMaterials {
  const withText = files.filter((f) => f.text.trim().length > 0);
  const fittedText = fitText(
    withText.map((f) => ({ name: f.key, text: f.text }))
  );

  const pictures: ImagePart[] = files.flatMap((f) =>
    f.images.map((image) => ({
      name: f.key,
      image,
      primary: f.text.trim().length === 0,
    }))
  );
  // Scans and photos first; figure pages take what room is left.
  const scans = fitImages(pictures.filter((p) => p.primary));
  const scanBytes = scans.images.reduce(
    (sum, p) => sum + p.image.base64.length,
    0
  );
  const room = Math.min(FIGURE_LIMIT, IMAGE_LIMIT - scans.images.length);
  const figures =
    room > 0
      ? fitImages(
          pictures.filter((p) => !p.primary),
          room,
          IMAGE_BYTES - scanBytes
        ).images
      : [];

  const images = new Map<string, AIImagePart[]>();
  for (const { name, image } of [...scans.images, ...figures]) {
    const list = images.get(name);
    if (list) list.push(image);
    else images.set(name, [image]);
  }

  return {
    texts: new Map(fittedText.parts.map((p) => [p.name, p.text])),
    images,
    // Dropping spare figure pages is not worth mentioning; leaving out text
    // or pages of a scan is.
    sampled: fittedText.sampled || scans.sampled,
  };
}

/** Something a person attached to a message: a photo, or a document that was
 *  read into text and page images. */
export interface Upload {
  name?: string;
  type?: string;
  /** A photo, as a data URL. */
  base64?: string;
  text?: string | null;
  /** Page images of a document (scans, figure pages). */
  images?: { type?: string; base64?: string }[];
}

const isPhoto = (u: Upload) => !!u.base64 && !!u.type?.startsWith("image/");

/**
 * Fit what a person attached to one message to the budget for one request,
 * the same way class material is fitted. Without this a few long documents
 * dropped into the message box were sent whole, every time, however long.
 * A photo that does not fit is left out, and `sampled` says something was.
 */
export function fitUploads<T extends Upload>(
  uploads: T[]
): { uploads: T[]; sampled: boolean } {
  if (uploads.length === 0) return { uploads, sampled: false };
  const fitted = fitMaterials(
    uploads.map((u, i) => ({
      key: String(i),
      text: isPhoto(u) ? "" : (u.text ?? ""),
      images: isPhoto(u)
        ? [{ type: u.type!, base64: u.base64! }]
        : (u.images ?? []).flatMap((image) =>
            image.base64
              ? [{ type: image.type ?? "image/jpeg", base64: image.base64 }]
              : []
          ),
    }))
  );
  const kept: T[] = [];
  for (const [i, upload] of uploads.entries()) {
    const key = String(i);
    if (isPhoto(upload)) {
      if (fitted.images.get(key)?.length) kept.push(upload);
      continue;
    }
    kept.push({
      ...upload,
      text: upload.text ? (fitted.texts.get(key) ?? upload.text) : upload.text,
      images: fitted.images.get(key) ?? [],
    });
  }
  return {
    uploads: kept,
    sampled: fitted.sampled || kept.length < uploads.length,
  };
}
