/**
 * The study data as it was last read, kept in this browser, so the app can
 * open on it.
 *
 * Without this every launch began with a spinner: the session is known at
 * once (it is read from storage), but Today has nothing to draw until the
 * classes, decks and review records have come back from the database, which
 * is a few hundred milliseconds on a good connection and seconds on a bad
 * one. With it, the screen opens on what was there last time and the fresh
 * copy replaces it when it arrives. What is restored is marked as old, so it
 * is always fetched again straight away; it is never trusted, only shown.
 *
 * Only the signed-in person's own study data is kept, under their own id.
 * Signing out removes it, and so does signing in as someone else.
 */
import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** Raise this when the shape of any kept query changes: older copies are
 *  then ignored instead of being read as the new shape. */
const VERSION = 1;
const PREFIX = "lumi:cache:";
/** The queries worth opening on, by the first part of their key. */
const KEPT = new Set([
  "classes",
  "files",
  "decks",
  "srs",
  "quizzes",
  "chat-days",
  "study-log",
  // The messages the person sent from Help: without them "Your messages"
  // came in a moment after the rest of the page on every refresh.
  "my-tickets",
]);
/** Browsers allow about 5 MB for everything a site stores. */
const MAX_CHARS = 2_500_000;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const WRITE_AFTER_MS = 1_000;

interface Entry {
  key: QueryKey;
  data: unknown;
  /** When the data was read from the database. */
  at: number;
}

interface Snapshot {
  v: number;
  at: number;
  entries: Entry[];
}

const storeFor = (userId: string) => `${PREFIX}${userId}`;

const isKept = (key: QueryKey, userId: string) =>
  Array.isArray(key) &&
  typeof key[0] === "string" &&
  KEPT.has(key[0]) &&
  key[1] === userId;

/** What would be written for this person right now. */
export function snapshotOf(
  client: QueryClient,
  userId: string,
  now = Date.now()
): Snapshot {
  const entries: Entry[] = [];
  for (const query of client.getQueryCache().getAll()) {
    if (!isKept(query.queryKey, userId)) continue;
    // Whatever is on hand, whether or not the last attempt to refresh it
    // worked. Kept only after a success, the copy lost a list every time its
    // refresh failed: opened once with no connection, every refresh failed,
    // every list was left out of the next write, and the visit after that
    // (the one the copy exists for) started with nothing at all.
    if (query.state.data === undefined) continue;
    entries.push({
      key: query.queryKey,
      data: query.state.data,
      at: query.state.dataUpdatedAt,
    });
  }
  return { v: VERSION, at: now, entries };
}

/** The snapshot as text that fits, leaving the largest parts out if it has
 *  to (the screens that need them simply load as they did before), or null
 *  when there is nothing worth keeping. */
export function serialize(
  snapshot: Snapshot,
  maxChars = MAX_CHARS
): string | null {
  let entries = snapshot.entries.map((entry) => ({
    entry,
    size: JSON.stringify(entry).length,
  }));
  let total = entries.reduce((sum, e) => sum + e.size, 0);
  if (total > maxChars) {
    // Drop the largest first until the rest fits.
    const bySize = [...entries].sort((a, b) => b.size - a.size);
    const dropped = new Set<Entry>();
    for (const item of bySize) {
      if (total <= maxChars) break;
      dropped.add(item.entry);
      total -= item.size;
    }
    entries = entries.filter((e) => !dropped.has(e.entry));
  }
  if (entries.length === 0) return null;
  return JSON.stringify({ ...snapshot, entries: entries.map((e) => e.entry) });
}

/** The entries of a stored snapshot that can still be used. */
export function parse(
  raw: string | null,
  userId: string,
  now = Date.now()
): Entry[] {
  if (!raw) return [];
  try {
    const snapshot = JSON.parse(raw) as Partial<Snapshot>;
    if (snapshot.v !== VERSION || !Array.isArray(snapshot.entries)) return [];
    if (typeof snapshot.at !== "number" || now - snapshot.at > MAX_AGE_MS)
      return [];
    return snapshot.entries.filter(
      (entry) =>
        entry &&
        isKept(entry.key, userId) &&
        entry.data !== undefined &&
        typeof entry.at === "number"
    );
  } catch {
    return [];
  }
}

/**
 * Put the last-known data for this person into the cache, before the first
 * screen is drawn. Returns how many queries were restored.
 */
export function restoreCache(client: QueryClient, userId: string): number {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(storeFor(userId));
  } catch {
    return 0; // storage blocked: open as before
  }
  const entries = parse(raw, userId);
  for (const entry of entries) {
    // Never over the top of something newer that is already there.
    const existing = client.getQueryState(entry.key);
    if (existing && existing.dataUpdatedAt >= entry.at) continue;
    client.setQueryData(entry.key, entry.data, { updatedAt: entry.at });
  }
  return entries.length;
}

/** Remove what is kept for everyone, or for everyone but one person. */
export function forgetCache(exceptUserId?: string): void {
  try {
    const mine = exceptUserId ? storeFor(exceptUserId) : null;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(PREFIX) && key !== mine) localStorage.removeItem(key);
    }
  } catch {
    /* storage blocked: nothing was kept */
  }
}

function writeNow(client: QueryClient, userId: string): void {
  const text = serialize(snapshotOf(client, userId));
  try {
    if (text === null) localStorage.removeItem(storeFor(userId));
    else localStorage.setItem(storeFor(userId), text);
  } catch {
    // Full, or blocked. Better no copy than a stale one that can no longer
    // be replaced.
    try {
      localStorage.removeItem(storeFor(userId));
    } catch {
      /* blocked */
    }
  }
}

/**
 * Keep the stored copy up to date as the cache changes, for whoever
 * `currentUser` says is signed in. Writes are gathered: a burst of changes
 * (a review session, say) is saved once, a second after it settles, and when
 * the tab is hidden or closed. Returns a function that stops it.
 */
export function persistCache(
  client: QueryClient,
  currentUser: () => string | null
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let dirtyFor: string | null = null;

  const flush = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    const userId = dirtyFor;
    dirtyFor = null;
    // Only for the person still signed in: after a sign-out there is nothing
    // left in the cache, and writing that would be writing nothing.
    if (userId && currentUser() === userId) writeNow(client, userId);
  };

  const unsubscribe = client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" && event.type !== "removed") return;
    const userId = currentUser();
    if (!userId || !isKept(event.query.queryKey, userId)) return;
    dirtyFor = userId;
    if (!timer) timer = setTimeout(flush, WRITE_AFTER_MS);
  });

  const onHide = () => {
    if (document.visibilityState === "hidden") flush();
  };
  document.addEventListener("visibilitychange", onHide);
  window.addEventListener("pagehide", flush);

  return () => {
    unsubscribe();
    document.removeEventListener("visibilitychange", onHide);
    window.removeEventListener("pagehide", flush);
    if (timer) clearTimeout(timer);
  };
}
