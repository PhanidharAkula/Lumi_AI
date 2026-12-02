// Shared PDF text extraction. One build with a worker bundled locally (via Vite
// `?url`, so there is no runtime CDN dependency that a blocked network could
// break), used by both the chat input (uploads) and the class-file context
// builder. Extracts every page with no page or character limit.
//
// This module pulls in the whole PDF engine, so it is only ever imported
// dynamically (see fileExtract.ts and FileViewer): nothing pays for it until a
// PDF is actually opened.
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.js?url";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

// A crafted PDF can smuggle JavaScript into a font definition, and this
// version of pdf.js will run it unless told not to build fonts with eval
// (CVE-2024-4367). Uploaded files are untrusted, so that path is off.
const SAFE = { isEvalSupported: false } as const;

// pdf.js takes ownership of the bytes it is given: they are moved to its
// worker, and the caller is left holding an empty, detached buffer. A file is
// read more than once here (text first, then page images), so every open gets
// its own copy and the caller's buffer stays usable. Without this the second
// read fails, which meant scanned PDFs could not be read at all and figure
// pages were never attached.
const copyOf = (data: ArrayBuffer | Uint8Array): Uint8Array =>
  data instanceof Uint8Array ? data.slice() : new Uint8Array(data.slice(0));

/**
 * Extract all text from a PDF - every page, no limit. A page that fails to
 * parse is skipped so the rest still comes through; returns "" if the document
 * itself can't be opened.
 */
export async function extractPdfText(
  data: ArrayBuffer | Uint8Array
): Promise<string> {
  let pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>["promise"]> | null =
    null;
  try {
    pdf = await pdfjsLib.getDocument({ data: copyOf(data), ...SAFE }).promise;
    let fullText = "";
    for (let p = 1; p <= pdf.numPages; p++) {
      try {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const pageText = content.items
          .map((it: any) => (typeof it.str === "string" ? it.str : ""))
          .join(" ");
        fullText += pageText + "\n\n";
      } catch {
        /* skip a page that fails to parse; keep the rest */
      }
    }
    return fullText.trim();
  } catch (error) {
    console.error("Error extracting PDF text:", error);
    return "";
  } finally {
    // Free the document's memory in the worker.
    void pdf?.destroy().catch(() => {});
  }
}

export interface RenderedPdfImage {
  type: "image/jpeg";
  base64: string;
}

// pdfjs operator codes for "this page paints a raster image" - used to render
// ONLY the pages of a text PDF that actually contain a figure/photo.
const IMAGE_OPS = new Set<number>(
  [
    (pdfjsLib as any).OPS?.paintImageXObject,
    (pdfjsLib as any).OPS?.paintInlineImageXObject,
    (pdfjsLib as any).OPS?.paintImageMaskXObject,
  ].filter((n) => typeof n === "number")
);

/**
 * Rasterize PDF pages to JPEG data URLs for vision. Used for scanned/image-only
 * PDFs (the only way to "read" them) and to capture figures embedded in an
 * otherwise-text PDF. Pages are downscaled so the long edge is <= maxDim (so the
 * payload + token cost stay sane), and the page count is capped.
 */
/** Whether a drawn page is white paper and nothing else. Looked at small:
 *  a mark has to cover something to count, a speck of dust does not. */
function isBlank(page: HTMLCanvasElement): boolean {
  try {
    const small = document.createElement("canvas");
    small.width = 48;
    small.height = 64;
    const ctx = small.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(page, 0, 0, small.width, small.height);
    const { data } = ctx.getImageData(0, 0, small.width, small.height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i]! < 235 || data[i + 1]! < 235 || data[i + 2]! < 235)
        return false;
    }
    return true;
  } catch {
    return false;
  }
}

export async function renderPdfToImages(
  data: ArrayBuffer | Uint8Array,
  opts: { maxPages?: number; maxDim?: number; onlyImagePages?: boolean } = {}
): Promise<{ images: RenderedPdfImage[]; truncated: boolean }> {
  const { maxPages = 12, maxDim = 1568, onlyImagePages = false } = opts;
  const images: RenderedPdfImage[] = [];
  let truncated = false;
  let pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>["promise"]> | null =
    null;
  try {
    pdf = await pdfjsLib.getDocument({ data: copyOf(data), ...SAFE }).promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (images.length >= maxPages) {
        truncated = true;
        break;
      }
      try {
        const page = await pdf.getPage(p);
        if (onlyImagePages) {
          const ops = await page.getOperatorList();
          if (!ops.fnArray.some((fn: number) => IMAGE_OPS.has(fn))) continue;
        }
        const base = page.getViewport({ scale: 1 });
        const longEdge = Math.max(base.width, base.height) || 1;
        const scale = Math.min(2, maxDim / longEdge);
        const viewport = page.getViewport({ scale: scale > 0 ? scale : 1 });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        // White backing: JPEG has no alpha, so transparent areas would go black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport } as any).promise;
        // A page with nothing on it is not sent. It costs as much to read
        // as a full one, and a blank PDF used to go out as pictures of
        // white paper for Lumi to write cards from.
        if (isBlank(canvas)) continue;
        const dataUrl = canvas.toDataURL("image/jpeg", 0.8);
        if (dataUrl.startsWith("data:image/jpeg"))
          images.push({ type: "image/jpeg", base64: dataUrl });
      } catch {
        /* skip a page that fails to render; keep the rest */
      }
    }
  } catch (error) {
    console.error("Error rendering PDF to images:", error);
  } finally {
    void pdf?.destroy().catch(() => {});
  }
  return { images, truncated };
}

/**
 * The worker that reads PDFs for the screen: one, kept for as long as the
 * page is open. Left to itself the library starts a new one for every
 * document and throws it away afterwards, which is a script to compile and
 * a thread to start before the first page of each file.
 */
let screenWorker: InstanceType<typeof pdfjsLib.PDFWorker> | null = null;
function workerForScreen() {
  if (!screenWorker || screenWorker.destroyed) {
    screenWorker = new pdfjsLib.PDFWorker();
  }
  return screenWorker;
}

/** Start that worker ahead of the first PDF to be shown. */
export function readyPdf(): void {
  try {
    workerForScreen();
  } catch {
    /* the first document starts one for itself, as before */
  }
}

/**
 * Draw a PDF's pages for reading on screen, handing each one over as soon
 * as it is drawn. The first page is on screen after the time one page takes,
 * where drawing them all first (renderPdfToImages) kept the reader looking
 * at a spinner for the time thirty took.
 *
 * `width` is how wide a page will be shown, in device pixels: a page is
 * drawn at that size and no larger, since every pixel beyond it is time
 * spent on nothing. Each page comes as the address of a picture held in
 * memory; whoever takes them lets them go again (URL.revokeObjectURL).
 */
export async function drawPdfPages(
  data: ArrayBuffer | Uint8Array,
  opts: {
    maxPages: number;
    width: number;
    onPage: (src: string, index: number) => void;
    signal?: AbortSignal;
  }
): Promise<{ pages: number; truncated: boolean }> {
  const { maxPages, width, onPage, signal } = opts;
  let drawn = 0;
  let truncated = false;
  let pdf: Awaited<ReturnType<typeof pdfjsLib.getDocument>["promise"]> | null =
    null;
  try {
    let worker: ReturnType<typeof workerForScreen> | undefined;
    try {
      worker = workerForScreen();
    } catch {
      worker = undefined;
    }
    pdf = await pdfjsLib.getDocument({
      data: copyOf(data),
      ...SAFE,
      ...(worker ? { worker } : {}),
    }).promise;
    for (let p = 1; p <= pdf.numPages; p++) {
      if (signal?.aborted) break;
      if (drawn >= maxPages) {
        truncated = true;
        break;
      }
      try {
        const page = await pdf.getPage(p);
        const base = page.getViewport({ scale: 1 });
        // Never more than twice the page's own size (what a page was drawn
        // at before): past that the letters get no clearer to read, and
        // every page takes that much longer.
        const scale = Math.min(2, Math.max(0.5, width / (base.width || 1)));
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement("canvas");
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const ctx = canvas.getContext("2d");
        if (!ctx) continue;
        // White backing: JPEG has no alpha, so transparent areas would go black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvasContext: ctx, viewport } as any).promise;
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.85)
        );
        // Let go of the canvas's memory now; thirty of them add up.
        canvas.width = 0;
        canvas.height = 0;
        if (!blob) continue;
        if (signal?.aborted) break;
        onPage(URL.createObjectURL(blob), drawn);
        drawn += 1;
        // A breath between pages: the one just drawn gets on screen, and
        // the page can still be scrolled while the rest are on their way.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      } catch {
        /* skip a page that fails to draw; keep the rest */
      }
    }
  } catch (error) {
    console.error("Error drawing PDF pages:", error);
  } finally {
    void pdf?.destroy().catch(() => {});
  }
  return { pages: drawn, truncated };
}
