/**
 * Where someone was headed when they were asked to sign in.
 *
 * Opening a link to a class while signed out leads to the sign-in screen, and
 * signing in should end at that class. The page is kept in the tab's own
 * storage because the trip to Google and back reloads the page.
 *
 * It is forgotten when someone signs out on purpose. It used to be kept then
 * too: signing out on the chat and signing in again, even as somebody else,
 * opened the chat instead of Today, and a brand-new account started on a
 * screen that was not its first.
 */
const KEY = "lumi:return-to";

/** A path inside this app, and nothing that could lead anywhere else. */
const local = (path: string | null | undefined): path is string =>
  !!path && path.startsWith("/") && !path.startsWith("//");

export function rememberReturn(path: string | null | undefined): void {
  if (!local(path)) return;
  try {
    sessionStorage.setItem(KEY, path);
  } catch {
    /* storage blocked: signing in ends on Today */
  }
}

/** The page to go to after signing in, once: reading it forgets it. */
export function takeReturn(): string | null {
  try {
    const saved = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    return local(saved) ? saved : null;
  } catch {
    return null;
  }
}

export function forgetReturn(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    /* nothing was kept */
  }
}
