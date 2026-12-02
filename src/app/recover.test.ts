import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** What a browser says when a screen's code is no longer there. */
const gone = () =>
  new TypeError(
    "Failed to fetch dynamically imported module: https://example.test/assets/Progress-abc.js"
  );

const store = new Map<string, string>();
let reload: ReturnType<typeof vi.fn>;
let online: boolean;
let listeners: Map<string, () => void>;
/** The main script the server's page names now. The one running is "old". */
let served: string | null;
let asked: number;

/** A promise that has had time to settle, or not. */
const settled = async (work: Promise<unknown>) => {
  let state = "pending";
  work.then(
    () => (state = "resolved"),
    () => (state = "rejected")
  );
  await new Promise((r) => setTimeout(r, 5));
  return state;
};

// The module remembers that a reload is on its way, so each test gets its own.
const fresh = () => import("./recover");

beforeEach(() => {
  vi.resetModules();
  store.clear();
  reload = vi.fn();
  online = true;
  listeners = new Map();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  });
  vi.stubGlobal("navigator", {
    get onLine() {
      return online;
    },
  });
  vi.stubGlobal("window", {
    location: { reload },
    addEventListener: (name: string, fn: () => void) => listeners.set(name, fn),
  });
  // A release has happened unless a test says otherwise.
  served = "/assets/index-new.js";
  asked = 0;
  vi.stubGlobal("document", {
    querySelector: () => ({ getAttribute: () => "/assets/index-old.js" }),
  });
  vi.stubGlobal("fetch", async () => {
    asked += 1;
    if (served === null) throw new TypeError("Load failed");
    return {
      ok: true,
      text: async () => `<script type="module" src="${served}"></script>`,
    };
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("telling a failed fetch of code from any other error", () => {
  it("knows each browser's wording, and the build's own", async () => {
    const { isLoadFailure } = await fresh();
    expect(isLoadFailure(gone())).toBe(true);
    expect(
      isLoadFailure(new TypeError("Importing a module script failed."))
    ).toBe(true);
    expect(
      isLoadFailure(
        new TypeError("error loading dynamically imported module: /a.js")
      )
    ).toBe(true);
    expect(
      isLoadFailure(new Error("Unable to preload CSS for /assets/a.css"))
    ).toBe(true);
  });

  it("does not take a mistake in a screen for one", async () => {
    const { isLoadFailure } = await fresh();
    expect(
      isLoadFailure(
        new TypeError("Cannot read properties of undefined (reading 'name')")
      )
    ).toBe(false);
    expect(isLoadFailure(null)).toBe(false);
  });
});

describe("a screen that is being opened", () => {
  it("is handed over when its code arrives", async () => {
    const { screen } = await fresh();
    const page = { default: () => null };
    await expect(screen(async () => page)()).resolves.toBe(page);
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads the page once when its code is gone, and shows no error meanwhile", async () => {
    const { screen } = await fresh();
    const work = screen(() => Promise.reject(gone()))();
    // Never answers: the screen that was showing stays until the reload.
    expect(await settled(work)).toBe("pending");
    expect(reload).toHaveBeenCalledTimes(1);
    expect(store.has("lumi:reloaded-at")).toBe(true);
  });

  it("gives the error to the error screen when a reload was tried a moment ago", async () => {
    store.set("lumi:reloaded-at", String(Date.now() - 5_000));
    const { screen } = await fresh();
    await expect(screen(() => Promise.reject(gone()))()).rejects.toThrow(
      /dynamically imported module/
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("tries again once that moment has passed", async () => {
    store.set("lumi:reloaded-at", String(Date.now() - 61_000));
    const { screen } = await fresh();
    expect(await settled(screen(() => Promise.reject(gone()))())).toBe(
      "pending"
    );
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload with no connection, where it would only bring up the browser's error page", async () => {
    online = false;
    const { screen } = await fresh();
    await expect(screen(() => Promise.reject(gone()))()).rejects.toThrow();
    expect(reload).not.toHaveBeenCalled();
    expect(asked).toBe(0);
  });

  it("does not reload when no newer version is out: the fetch failed for another reason", async () => {
    served = "/assets/index-old.js";
    const { screen } = await fresh();
    await expect(screen(() => Promise.reject(gone()))()).rejects.toThrow(
      /dynamically imported module/
    );
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not reload when the server cannot be asked, as when the page is being left", async () => {
    served = null;
    const { screen } = await fresh();
    await expect(screen(() => Promise.reject(gone()))()).rejects.toThrow();
    expect(reload).not.toHaveBeenCalled();
  });

  it("asks once when several screens fail together", async () => {
    const { screen } = await fresh();
    const a = screen(() => Promise.reject(gone()))();
    const b = screen(() => Promise.reject(gone()))();
    expect(await settled(a)).toBe("pending");
    expect(await settled(b)).toBe("pending");
    expect(asked).toBe(1);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload for a mistake in the screen itself", async () => {
    const { screen } = await fresh();
    const bug = new TypeError("x is not a function");
    await expect(screen(() => Promise.reject(bug))()).rejects.toBe(bug);
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("a screen fetched ahead of time, in the background", () => {
  it("fails without a reload and without anyone seeing it", async () => {
    const { screen, warmNow } = await fresh();
    const loader = vi.fn(screen(() => Promise.reject(gone())));
    warmNow([loader]);
    await new Promise((r) => setTimeout(r, 5));
    expect(loader).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled();
  });

  it("leaves a screen opened at the same moment to recover in the usual way", async () => {
    const { screen, warmNow } = await fresh();
    let fail!: (error: unknown) => void;
    const slow = screen(
      () => new Promise((_resolve, reject) => (fail = reject))
    );
    warmNow([slow]);
    // Someone opens a screen while that background load is still in flight.
    const opened = screen(() => Promise.reject(gone()))();
    expect(await settled(opened)).toBe("pending");
    expect(reload).toHaveBeenCalledTimes(1);
    fail(gone());
  });
});

describe("other code fetched on demand", () => {
  it("reloads once when the build's loader reports it gone", async () => {
    const { installChunkRecovery } = await fresh();
    installChunkRecovery();
    listeners.get("vite:preloadError")!();
    listeners.get("vite:preloadError")!();
    await new Promise((r) => setTimeout(r, 5));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("leaves it alone while background loads are in flight", async () => {
    const { installChunkRecovery, screen, warmNow } = await fresh();
    installChunkRecovery();
    warmNow([screen(() => new Promise(() => {}))]);
    listeners.get("vite:preloadError")!();
    await new Promise((r) => setTimeout(r, 5));
    expect(reload).not.toHaveBeenCalled();
  });
});
