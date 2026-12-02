/**
 * What the stress evals share: class files that are read from memory, and a
 * few small helpers. (The mocks themselves have to stand in each eval file,
 * where the test runner can hoist them; see evals/stress/thin.eval.ts.)
 */
import type { FileRow } from "@data/types";

/** Files "added in this visit": the app reads these and fetches nothing. */
export const blobs = new Map<string, Blob>();

let made = 0;
/** A class file holding `content`, as the generators receive one. */
export function fileRow(
  name: string,
  content: string | Blob | Uint8Array,
  type = "text/plain"
): FileRow {
  const id = `stress-file-${++made}`;
  const blob =
    content instanceof Blob
      ? content
      : new Blob([content as BlobPart], { type });
  blobs.set(id, blob);
  return {
    id,
    class_id: "stress-class",
    user_id: "eval",
    name,
    path: `stress-class/${name}`,
    size: blob.size,
    type,
    created_at: null,
  };
}

/** Run `work` over `items`, `lanes` at a time. */
export async function each<T>(
  items: T[],
  work: (item: T, index: number) => Promise<void>,
  lanes = 5
): Promise<void> {
  const queue = items.map((item, index) => ({ item, index }));
  await Promise.all(
    Array.from({ length: Math.min(lanes, queue.length) }, async () => {
      for (let next = queue.shift(); next; next = queue.shift())
        await work(next.item, next.index);
    })
  );
}

export const share = (hits: number, of: number) =>
  of ? Math.round((hits / of) * 100) : 0;
export const words = (text: string) =>
  text.trim().split(/\s+/).filter(Boolean).length;
/** The dash Lumi is told never to use. */
export const EM_DASH = String.fromCharCode(8212);
