/**
 * Demo mode: the full app running on sample data that lives in this browser
 * tab only. Nothing is sent to the database or to the AI service, so anyone
 * can try the product without an account.
 *
 * The flag lives in sessionStorage: it survives a refresh and ends when the
 * tab closes. It is held here in memory too, and can change while the page
 * is open. Starting and leaving the demo used to load the page afresh,
 * because the data client was chosen once as the page loaded; in an app
 * where nothing else reloads, that showed as a flicker. Now the client is
 * chosen each time it is used (supabaseClient.ts) and the app is started
 * clean around the change (DemoBoundary), with the page still in place.
 */
const FLAG = "lumi:demo";
const DATA = "lumi:demo:data";

function kept(): boolean {
  try {
    return sessionStorage.getItem(FLAG) === "1";
  } catch {
    return false;
  }
}

let on = kept();
const watchers = new Set<() => void>();
const resets = new Set<(demo: boolean) => void>();

export function isDemo(): boolean {
  return on;
}

/** Hear when the demo starts or ends. Returns a way to stop hearing. */
export function watchDemo(watcher: () => void): () => void {
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
}

/**
 * Something that must start clean when the demo starts or ends: the sample
 * data, and everything read so far. Each is run before anyone is told of
 * the change, so nothing that draws next sees what the last mode left.
 */
export function onDemoSwitch(reset: (demo: boolean) => void): () => void {
  resets.add(reset);
  return () => {
    resets.delete(reset);
  };
}

/** Start or end the demo, in place. */
export function setDemo(next: boolean): void {
  try {
    if (next) {
      sessionStorage.setItem(FLAG, "1");
    } else {
      sessionStorage.removeItem(FLAG);
      sessionStorage.removeItem(DATA);
    }
  } catch {
    /* storage blocked: it still holds for as long as this page is open */
  }
  if (on === next) return;
  on = next;
  resets.forEach((reset) => reset(next));
  watchers.forEach((watcher) => watcher());
}

/** The app's own way of moving to another screen, handed over as it starts
 *  (DemoBoundary). Without it, the page is loaded at the address instead. */
let go: ((to: string) => void) | null = null;

export function setDemoNavigator(navigate: ((to: string) => void) | null) {
  go = navigate;
}

/** A place inside the app, and nowhere else. */
export const insideApp = (to: string | null | undefined): to is string =>
  typeof to === "string" && /^\/(?!\/)/.test(to);

/** The address that ends the demo and goes on to `to` (see LeaveDemo in
 *  App.tsx). */
export const leaveAddress = (to: string = "/") =>
  `/demo/leave?to=${encodeURIComponent(insideApp(to) ? to : "/")}`;

/**
 * Leave the demo for `to`. The demo is ended by the screen at the address
 * this goes to, not here: ended here, the screen being left would be drawn
 * once more with nobody signed in, and send itself to the sign-in page
 * before the move to `to` had happened.
 */
export function leaveDemo(to: string = "/"): void {
  const address = leaveAddress(to);
  if (go) go(address);
  else window.location.assign(address);
}
