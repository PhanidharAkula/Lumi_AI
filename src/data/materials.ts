/**
 * Reading a class's files for card and test generation.
 *
 * Each file goes through the same reader the chat uses (resolveFileForAI):
 * extracted text for PDFs, Word, PowerPoint, code and data files, plus page
 * images for photos, scans and figure pages. What comes back is fitted to the
 * per-request budget (see budget.ts).
 */
import { resolveFileForAI } from "@shared/lib/fileExtract";
import { getFilePublicUrl } from "@shared/utils/storageUtils";
import type { UploadedFile } from "@shared/services/aiService";
import { fitMaterials, type ReadFile } from "./budget";
import { localCopy } from "./uploads";

/** A class file row as the generators receive it. */
export interface StudyFile {
  id: string;
  name: string;
  path?: string;
  file_path?: string;
  [key: string]: any;
}

export interface StudyMaterials {
  /** Named text blocks for the generation prompt; "" if none. */
  context: string;
  /** Per-file vision carriers for fetchStreamingResponse's `files` param. */
  imageFiles: UploadedFile[];
  /** Files that yielded usable text or images. */
  usableCount: number;
  /** Files attempted. */
  attempted: number;
  /** True when the material was over budget and a sample of it was used. */
  sampled: boolean;
  /** The names of the files that were read. */
  used: string[];
  /** The files that gave nothing, by name: opened and found empty or
   *  unreadable, or not fetched at all (deleted, or no connection). */
  unreadable: string[];
  unfetched: string[];
}

/** A stored file's bytes, or null when it can't be fetched. */
async function download(file: StudyFile): Promise<Blob | null> {
  const { url, error } = await getFilePublicUrl(
    "files",
    (file.path || file.file_path) as string
  );
  if (!url || error) {
    console.warn(`resolveStudyFiles: no URL for ${file.name}`, error);
    return null;
  }
  const resp = await fetch(url);
  if (!resp.ok) {
    console.warn(`resolveStudyFiles: fetch ${file.name} -> ${resp.status}`);
    return null;
  }
  return resp.blob();
}

/**
 * Read the given class files into prompt text and vision images, fitted to
 * the request budget. A file added during this visit is read from the copy
 * already on the device; anything else is downloaded. Never throws: a file that can't be fetched or read is
 * skipped and simply doesn't count toward usableCount.
 */
export async function resolveStudyFiles(
  files: StudyFile[]
): Promise<StudyMaterials> {
  const read: (ReadFile & { name: string })[] = [];
  const unreadable: string[] = [];
  const unfetched: string[] = [];

  for (const file of files) {
    try {
      let blob = await localCopy(file.id);
      if (!blob) {
        try {
          blob = await download(file);
        } catch {
          blob = null;
        }
        if (!blob) {
          unfetched.push(file.name);
          continue;
        }
      }
      const resolved = await resolveFileForAI(blob, file.name || "file");
      if (!resolved.text.trim() && resolved.images.length === 0) {
        unreadable.push(file.name);
        continue;
      }
      read.push({
        // Two files can share a name, so the position is the key.
        key: String(read.length),
        name: file.name,
        text: resolved.text,
        images: resolved.images,
      });
    } catch (e) {
      console.warn(`resolveStudyFiles: failed for ${file?.name}`, e);
      unreadable.push(file.name);
    }
  }

  const fitted = fitMaterials(read);

  // One block per file: its text, and a line saying which images belong to it
  // so the model can tie a figure back to its document.
  const blocks: string[] = [];
  const imageFiles: UploadedFile[] = [];
  for (const file of read) {
    const text = fitted.texts.get(file.key) ?? "";
    const images = fitted.images.get(file.key) ?? [];
    if (images.length) imageFiles.push({ name: file.name, images });
    if (text) {
      blocks.push(
        `=== ${file.name} ===\n${text}${
          images.length
            ? `\n[${images.length} page image(s) from "${file.name}" are attached.]`
            : ""
        }`
      );
    } else if (images.length) {
      blocks.push(
        `=== ${file.name} ===\n[This file is attached as ${images.length} image(s).]`
      );
    }
  }

  return {
    context: blocks.join("\n\n"),
    imageFiles,
    usableCount: read.length,
    attempted: files.length,
    sampled: fitted.sampled,
    used: read.map((file) => file.name),
    unreadable,
    unfetched,
  };
}
