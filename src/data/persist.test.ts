import { QueryClient } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  forgetCache,
  parse,
  persistCache,
  restoreCache,
  serialize,
  snapshotOf,
} from "./persist";

const ME = "user-1";
const OTHER = "user-2";

/** A browser's storage, and the little of `document` and `window` the
 *  writer listens to. */
function fakeBrowser() {
  const items = new Map<string, string>();
  const listeners = new Map<string, () => void>();
  const storage = {
    get length() {
      return items.size;
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("document", {
    visibilityState: "visible",
    addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
    removeEventListener: (name: string) => listeners.delete(name),
  });
  vi.stubGlobal("window", {
    addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
    removeEventListener: (name: string) => listeners.delete(name),
  });
  return { items, listeners };
}

const classes = [{ id: "c1", name: "Cell Biology" }];
const srs = [{ card: 1, next_review: "2026-11-27T09:00:00Z" }];

let browser: ReturnType<typeof fakeBrowser>;
let client: QueryClient;

beforeEach(() => {
  browser = fakeBrowser();
  client = new QueryClient();
});

afterEach(() => {
  client.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("what is kept", () => {
  it("is this person's study data, and nothing else in the cache", () => {
    client.setQueryData(["classes", ME], classes, { updatedAt: 1000 });
    client.setQueryData(["srs", ME], srs, { updatedAt: 2000 });
    client.setQueryData(["classes", OTHER], [{ id: "x" }]);
    client.setQueryData(["admin", "people"], { people: [] });
    client.setQueryData(["app-settings"], { maintenance: false });

    const snapshot = snapshotOf(client, ME, 5000);
    expect(snapshot.at).toBe(5000);
    expect(snapshot.entries).toEqual([
      { key: ["classes", ME], data: classes, at: 1000 },
      { key: ["srs", ME], data: srs, at: 2000 },
    ]);
  });

  it("keeps what is on hand when a refresh of it has failed", async () => {
    // Opened with no connection: the lists are there from the last visit,
    // and every attempt to refresh them fails.
    client.setQueryData(["classes", ME], classes, { updatedAt: 1000 });
    await client
      .fetchQuery({
        queryKey: ["classes", ME],
        queryFn: () => Promise.reject(new Error("no connection")),
        retry: false,
        staleTime: 0,
      })
      .catch(() => {});
    expect(client.getQueryState(["classes", ME])?.status).toBe("error");

    // They are still in the copy, dated when they were really read.
    expect(snapshotOf(client, ME, 5000).entries).toEqual([
      { key: ["classes", ME], data: classes, at: 1000 },
    ]);
    // A list that was never read at all is not.
    await client
      .fetchQuery({
        queryKey: ["srs", ME],
        queryFn: () => Promise.reject(new Error("no connection")),
        retry: false,
      })
      .catch(() => {});
    expect(snapshotOf(client, ME, 5000).entries).toHaveLength(1);
  });

  it("leaves the largest part out when it would not fit, and keeps the rest", () => {
    client.setQueryData(["classes", ME], classes);
    client.setQueryData(["decks", ME], [{ cards: "x".repeat(5000) }]);
    const text = serialize(snapshotOf(client, ME), 1000)!;
    expect(text.length).toBeLessThan(1000);
    const keys = JSON.parse(text).entries.map(
      (e: { key: string[] }) => e.key[0]
    );
    expect(keys).toEqual(["classes"]);
  });

  it("is nothing at all when there is nothing to keep", () => {
    expect(serialize(snapshotOf(client, ME))).toBeNull();
    client.setQueryData(["decks", ME], [{ cards: "x".repeat(5000) }]);
    expect(serialize(snapshotOf(client, ME), 100)).toBeNull();
  });
});

describe("reading a stored copy", () => {
  const stored = (change: Record<string, unknown> = {}) =>
    JSON.stringify({
      v: 1,
      at: 10_000,
      entries: [{ key: ["classes", ME], data: classes, at: 9_000 }],
      ...change,
    });

  it("gives back the entries that are still good", () => {
    expect(parse(stored(), ME, 20_000)).toEqual([
      { key: ["classes", ME], data: classes, at: 9_000 },
    ]);
  });

  it("ignores a copy that is unreadable, from another version, or too old", () => {
    expect(parse(null, ME)).toEqual([]);
    expect(parse("{not json", ME)).toEqual([]);
    expect(parse(stored({ v: 0 }), ME, 20_000)).toEqual([]);
    const month = 30 * 24 * 60 * 60 * 1000;
    expect(parse(stored(), ME, 10_000 + month)).toEqual([]);
  });

  it("ignores anything that is not this person's study data", () => {
    const text = stored({
      entries: [
        { key: ["classes", OTHER], data: classes, at: 9_000 },
        { key: ["is-admin", ME], data: true, at: 9_000 },
        { key: ["classes", ME], at: 9_000 },
        { key: "classes", data: classes, at: 9_000 },
        null,
      ],
    });
    expect(parse(text, ME, 20_000)).toEqual([]);
  });
});

describe("opening on what was there last time", () => {
  it("shows the stored data at once, marked with the time it was read", () => {
    browser.items.set(
      `lumi:cache:${ME}`,
      JSON.stringify({
        v: 1,
        at: Date.now(),
        entries: [
          { key: ["classes", ME], data: classes, at: Date.now() - 3_600_000 },
        ],
      })
    );
    expect(restoreCache(client, ME)).toBe(1);
    expect(client.getQueryData(["classes", ME])).toEqual(classes);
    // An hour old: anything showing it fetches a fresh copy straight away.
    const state = client.getQueryState(["classes", ME])!;
    expect(Date.now() - state.dataUpdatedAt).toBeGreaterThan(3_000_000);
    expect(state.status).toBe("success");
  });

  it("does nothing for someone with no stored copy, or when storage is blocked", () => {
    expect(restoreCache(client, ME)).toBe(0);
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
    });
    expect(restoreCache(client, ME)).toBe(0);
  });

  it("never replaces something newer that is already there", () => {
    client.setQueryData(["classes", ME], [{ id: "new" }], {
      updatedAt: 9_999_999_999_999,
    });
    browser.items.set(
      `lumi:cache:${ME}`,
      JSON.stringify({
        v: 1,
        at: Date.now(),
        entries: [{ key: ["classes", ME], data: classes, at: 1000 }],
      })
    );
    restoreCache(client, ME);
    expect(client.getQueryData(["classes", ME])).toEqual([{ id: "new" }]);
  });
});

describe("keeping the stored copy up to date", () => {
  it("writes once after a burst of changes, and the next launch opens on it", () => {
    vi.useFakeTimers();
    const stop = persistCache(client, () => ME);
    client.setQueryData(["classes", ME], classes);
    client.setQueryData(["srs", ME], srs);
    client.setQueryData(["srs", ME], [...srs, { card: 2 }]);
    expect(browser.items.size).toBe(0);
    vi.advanceTimersByTime(1_100);
    expect(browser.items.size).toBe(1);

    const next = new QueryClient();
    expect(restoreCache(next, ME)).toBe(2);
    expect(next.getQueryData(["srs", ME])).toEqual([...srs, { card: 2 }]);
    expect(next.getQueryData(["classes", ME])).toEqual(classes);
    stop();
  });

  it("writes at once when the tab is hidden or closed", () => {
    vi.useFakeTimers();
    persistCache(client, () => ME);
    client.setQueryData(["classes", ME], classes);
    browser.listeners.get("pagehide")!();
    expect(browser.items.has(`lumi:cache:${ME}`)).toBe(true);
  });

  it("is not triggered by anything it does not keep", () => {
    vi.useFakeTimers();
    persistCache(client, () => ME);
    client.setQueryData(["admin", "people"], { people: [] });
    client.setQueryData(["classes", OTHER], classes);
    vi.advanceTimersByTime(5_000);
    expect(browser.items.size).toBe(0);
  });

  it("writes nothing for someone who has signed out in the meantime", () => {
    vi.useFakeTimers();
    let signedIn: string | null = ME;
    persistCache(client, () => signedIn);
    client.setQueryData(["classes", ME], classes);
    signedIn = null;
    vi.advanceTimersByTime(5_000);
    expect(browser.items.size).toBe(0);
  });

  it("removes the copy rather than leave a stale one when storage is full", () => {
    vi.useFakeTimers();
    browser.items.set(`lumi:cache:${ME}`, "an older copy");
    const real = localStorage.setItem;
    localStorage.setItem = () => {
      throw new Error("QuotaExceededError");
    };
    persistCache(client, () => ME);
    client.setQueryData(["classes", ME], classes);
    vi.advanceTimersByTime(1_100);
    expect(browser.items.has(`lumi:cache:${ME}`)).toBe(false);
    localStorage.setItem = real;
  });
});

describe("forgetting", () => {
  beforeEach(() => {
    browser.items.set(`lumi:cache:${ME}`, "mine");
    browser.items.set(`lumi:cache:${OTHER}`, "theirs");
    browser.items.set("lumi:reminder-time", "19:00");
  });

  it("removes every stored copy on sign-out, and nothing else", () => {
    forgetCache();
    expect([...browser.items.keys()]).toEqual(["lumi:reminder-time"]);
  });

  it("removes everyone else's when someone signs in", () => {
    forgetCache(ME);
    expect([...browser.items.keys()].sort()).toEqual([
      `lumi:cache:${ME}`,
      "lumi:reminder-time",
    ]);
  });
});
