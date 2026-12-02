/**
 * Getting at a stored file: its bytes, and an address for it.
 *
 * The bytes are asked for in one trip, with the person's own sign-in. (It
 * used to be two, one after the other: ask storage for a signed address,
 * then fetch the file from it. On an ordinary connection that second wait
 * was a fifth of a second before anything could be shown, for a note of two
 * kilobytes as much as for a set of slides.)
 *
 * What has been fetched is kept for a while, so that asking twice costs
 * once: a file whose row the mouse rested on is already on its way when it
 * is opened, a file opened a second time is not fetched a second time, and
 * Download hands over what the preview already holds.
 */
import { supabase } from "@shared/lib/supabaseClient";
import { onDemoSwitch } from "@data/demo/mode";
import type { FileRow } from "@data/types";

/** An address is good for an hour; one older than this is asked for again. */
const ADDRESS_FOR_MS = 50 * 60 * 1000;
/** Files up to this size are kept whole, and fetched ahead of being opened. */
export const KEEP_BYTES = 20 * 1024 * 1024;
const AHEAD_BYTES = 8 * 1024 * 1024;
/** How many files are kept. The least recently used goes first. */
const KEEP_FILES = 4;

interface Kept {
  address?: { promise: Promise<string>; at: number };
  bytes?: Promise<ArrayBuffer>;
}

const kept = new Map<string, Kept>();
// The demo's files and a person's own are different files.
onDemoSwitch(() => kept.clear());

function entry(file: FileRow): Kept {
  let e = kept.get(file.id);
  if (e) kept.delete(file.id);
  else e = {};
  kept.set(file.id, e); // most recently used last
  while (kept.size > KEEP_FILES) {
    const oldest = kept.keys().next().value as string;
    kept.delete(oldest);
  }
  return e;
}

/** An address the file can be fetched from. */
export function addressOf(file: FileRow): Promise<string> {
  const e = entry(file);
  if (e.address && Date.now() - e.address.at < ADDRESS_FOR_MS)
    return e.address.promise;
  // Signed here, and a signing that fails is a failure. (The shared helper
  // falls back to a public address when signing fails, which for a private
  // store is an address that can never work: kept, it made the file
  // unopenable for as long as it was kept, "Try again" or not.)
  const promise = supabase.storage
    .from("files")
    .createSignedUrl(file.path, 3600)
    .then(({ data, error }) => {
      if (error || !data?.signedUrl)
        throw error ?? new Error("no address for the file");
      return data.signedUrl;
    });
  e.address = { promise, at: Date.now() };
  // A failure is not kept: the next ask tries again.
  promise.catch(() => {
    if (e.address?.promise === promise) e.address = undefined;
  });
  return promise;
}

/** Fetch the file: straight from storage, or failing that by an address. */
async function read(file: FileRow): Promise<ArrayBuffer> {
  const { data, error } = await supabase.storage
    .from("files")
    .download(file.path);
  if (data) return data.arrayBuffer();
  // Storage answered and said no. The rule that lets a person read their
  // file is the same for both ways of asking, so the other way is not
  // expected to fare better; it costs one more trip to be sure, and only
  // here. A connection that gave no answer at all is not asked twice.
  const answered =
    typeof (error as { status?: unknown } | null)?.status === "number";
  if (!answered) throw error ?? new Error("the file could not be fetched");
  const resp = await fetch(await addressOf(file));
  if (!resp.ok) throw new Error(String(resp.status));
  return resp.arrayBuffer();
}

/** The file itself. */
export function bytesOf(file: FileRow): Promise<ArrayBuffer> {
  const e = entry(file);
  if (e.bytes) return e.bytes;
  const promise = read(file);
  if ((file.size ?? 0) <= KEEP_BYTES) e.bytes = promise;
  // A file that could not be fetched: neither the failure nor the address
  // it failed at is kept, so the next ask starts from a fresh address.
  promise.catch(() => {
    if (e.bytes === promise) e.bytes = undefined;
    e.address = undefined;
  });
  return promise;
}

const isPdf = (file: FileRow) =>
  (file.type || "").toLowerCase().includes("pdf") ||
  file.name.toLowerCase().endsWith(".pdf");

/**
 * The code that draws PDFs, fetched and its worker started ahead of the
 * first PDF that needs them. It is loaded on demand so that it stays out of
 * the app's own bundle, which made the first PDF opened wait for it.
 */
export function warmPdf(): void {
  void import("@shared/lib/pdf").then((pdf) => pdf.readyPdf()).catch(() => {});
}

/**
 * The file may be about to be opened: start on what opening it will wait
 * for. The code that draws PDFs when it is one, and the file itself only
 * with `whole`, and only when it is small enough to be worth fetching on a
 * guess. `whole` is for a mouse that has come to rest on the row, or been
 * pressed on it. A finger landing on a row is as often the start of a
 * scroll, and the keyboard passes over every row on its way down the list:
 * fetched then, files nobody opened were downloaded, megabytes each.
 */
export function warm(file: FileRow, whole = false): void {
  if (isPdf(file)) warmPdf();
  if (whole && (file.size ?? 0) <= AHEAD_BYTES)
    void bytesOf(file).catch(() => {});
}

/** Whether any of these is a PDF. */
export const anyPdf = (files: readonly FileRow[]) => files.some(isPdf);

/** Forget a file, e.g. once it has been deleted. */
export function forget(fileId: string): void {
  kept.delete(fileId);
}
