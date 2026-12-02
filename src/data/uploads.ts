/**
 * Files added during this visit, by row id.
 *
 * The usual next step after adding a file is asking Lumi to make cards from
 * it. Reading it back from storage would download what the same device
 * uploaded a moment earlier, so the copy that is already here is kept at hand
 * instead. Only a handle is held (the bytes stay on disk until read), and only
 * for this visit: nothing here outlives the tab.
 */
const KEEP = 40;
const added = new Map<string, Blob>();

export function rememberUpload(fileId: string, blob: Blob): void {
  added.delete(fileId);
  added.set(fileId, blob);
  // Oldest out first. A Map hands its keys back in the order they went in.
  for (const oldest of added.keys()) {
    if (added.size <= KEEP) break;
    added.delete(oldest);
  }
}

export function forgetUpload(fileId: string): void {
  added.delete(fileId);
}

/**
 * The local copy of a file added during this visit, or null when there is
 * none or it can no longer be read (the person may have moved or deleted the
 * original since), in which case the caller downloads it as usual.
 */
export async function localCopy(
  fileId: string | undefined
): Promise<Blob | null> {
  if (!fileId) return null;
  const blob = added.get(fileId);
  if (!blob) return null;
  try {
    await blob.slice(0, 1).arrayBuffer();
    return blob;
  } catch {
    added.delete(fileId);
    return null;
  }
}
