/**
 * Loading screens' code, and recovering when that fails.
 *
 * Every screen lives in its own file with a hash in its name. A deploy
 * replaces those files, so a tab opened before the deploy can ask for one that
 * no longer exists. When that happens on the way to a screen, and a newer
 * version really is out, the page reloads once: it comes back on the new
 * version, at the address the person was going to. Anything that can't be
 * fixed that way falls through to the error screen, which offers the reload.
 *
 * "A newer version really is out" is checked, not assumed. A fetch also fails
 * when the connection drops for a moment, and in Safari when the person
 * leaves the page while a screen's code is still on its way: there the
 * failure arrives before the page has gone, and a reload at that point
 * cancelled the very navigation that caused it.
 */

const RELOADED_AT = "lumi:reloaded-at";
const RETRY_WINDOW_MS = 60_000;

/** How browsers, and the build's own loader, word "that code couldn't be
 *  fetched". */
const LOAD_FAILURE =
  /dynamically imported module|Importing a module script failed|module script|Unable to preload CSS/i;

export function isLoadFailure(error: unknown): boolean {
  return LOAD_FAILURE.test(
    String((error as { message?: unknown } | null)?.message ?? error ?? "")
  );
}

/** Background loads in flight. Their failures never interrupt anyone. */
let warming = 0;
/** True only while those loads are being started, so that each loader can
 *  tell it was started in the background and not by someone opening it. */
let startingWarm = false;
/** The page is on its way out, to come back on the new version. */
let reloading = false;

/**
 * Has the app been replaced by a newer one since this page was loaded? The
 * page the server hands out now names its main script; a different name from
 * the one running here means a release has happened. No answer (no
 * connection, or the page is on its way somewhere else) counts as no.
 */
async function newVersionOut(): Promise<boolean> {
  try {
    const mine = document
      .querySelector('script[type="module"][src]')
      ?.getAttribute("src");
    if (!mine) return false;
    const response = await fetch("/", { cache: "no-store" });
    if (!response.ok) return false;
    return !(await response.text()).includes(mine);
  } catch {
    return false;
  }
}

/** The check under way, shared by everything that failed at the same time. */
let checking: Promise<boolean> | null = null;

/** Reload the page onto the new version, if there is one, unless that was
 *  tried a moment ago. Says whether a reload is on its way. */
function reloadIfUpdated(): Promise<boolean> {
  if (reloading) return Promise.resolve(true);
  checking ??= (async () => {
    // Offline: a reload would swap the app for the browser's error page.
    if (!navigator.onLine) return false;
    let last = 0;
    try {
      last = Number(sessionStorage.getItem(RELOADED_AT) || 0);
    } catch {
      /* storage blocked: treat as never reloaded */
    }
    // Reloading didn't help a moment ago, so don't loop.
    if (Date.now() - last < RETRY_WINDOW_MS) return false;
    if (!(await newVersionOut())) return false;
    try {
      sessionStorage.setItem(RELOADED_AT, String(Date.now()));
    } catch {
      return false;
    }
    reloading = true;
    window.location.reload();
    return true;
  })().finally(() => {
    checking = null;
  });
  return checking;
}

/**
 * For code fetched on demand that is not a screen (the PDF reader, say).
 *
 * The failure is always left to reach whoever asked for the code. Marking
 * this event as handled makes the build's loader hand back nothing at all,
 * and a screen that is handed nothing fails with a message about "default"
 * where the one about an update belongs. (It did: with a background load in
 * flight, a screen that could not be fetched said "This screen hit a
 * problem", and was not reloaded.)
 */
export function installChunkRecovery(): void {
  window.addEventListener("vite:preloadError", () => {
    // Possibly a background load, which nobody is waiting on. A screen that
    // someone is opening deals with its own failure (see `screen`).
    if (warming > 0) return;
    void reloadIfUpdated();
  });
}

/**
 * A screen's loader, with the recovery built in. When the code can't be
 * fetched because a newer version has replaced it, the page reloads and this
 * never answers: the screen that was showing stays until the new page
 * replaces it, with no error flashed in between. Started in the background
 * (see `warmNow`), a failure is simply passed on, and nobody sees it.
 */
export function screen<T>(get: () => Promise<T>): () => Promise<T> {
  return () => {
    const background = startingWarm;
    return get().catch(async (error: unknown) => {
      if (!background && isLoadFailure(error) && (await reloadIfUpdated())) {
        return new Promise<T>(() => {});
      }
      throw error;
    });
  };
}

type Loader = () => Promise<unknown>;

/**
 * Fetch some screens' code now, in the background. Used when someone reaches
 * for a control that leads to them. A failure here is silent: the screen is
 * fetched again, in the open, if it is actually chosen.
 */
export function warmNow(loaders: readonly Loader[]): void {
  warming += 1;
  startingWarm = true;
  let work: Promise<unknown>[];
  try {
    work = loaders.map((load) => {
      try {
        return load();
      } catch (error) {
        return Promise.reject(error);
      }
    });
  } finally {
    startingWarm = false;
  }
  void Promise.allSettled(work).finally(() => {
    warming -= 1;
  });
}

interface Connection {
  saveData?: boolean;
  effectiveType?: string;
}

/**
 * Fetch the code for screens the person is likely to open next, once the
 * browser is idle, so moving between them never waits on the network. Skipped
 * on data saver and on slow connections. Returns a cancel function.
 */
export function warmWhenIdle(loaders: readonly Loader[]): () => void {
  const connection = (navigator as Navigator & { connection?: Connection })
    .connection;
  if (
    connection?.saveData ||
    /(^|-)2g$|^3g$/.test(connection?.effectiveType ?? "")
  )
    return () => {};

  const run = () => warmNow(loaders);

  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(run, { timeout: 5000 });
    return () => window.cancelIdleCallback(id);
  }
  const id = window.setTimeout(run, 2500);
  return () => window.clearTimeout(id);
}
