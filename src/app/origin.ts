/**
 * Where each screen was opened from, so that Close and Back return there.
 *
 * A practice test opened from Progress used to close onto its class, because
 * every Close went to a fixed parent. Now each move inside the app is noted
 * against the browser history entry it created, and a Close goes back to the
 * place that entry was opened from. A screen opened directly (a link, a new
 * tab) has no such place, and falls back to its natural parent.
 *
 * The notes live in session storage under the history entry's key, so they
 * are still there after a refresh, and go when the tab is closed.
 */
import { useCallback } from "react";
import { useLocation, useNavigate, useNavigationType } from "react-router-dom";

export interface Origin {
  /** The address the screen was opened from. */
  from: string;
  /** It was opened by moving forward from there, so that place is the entry
   *  just behind this one and going back one step returns to it. */
  pushed: boolean;
}

type Origins = Record<string, Origin>;

const STORE = "lumi:origins";
/** Entries kept. A long session makes many; only recent ones can be reached. */
const KEEP = 60;

function read(): Origins {
  try {
    return JSON.parse(sessionStorage.getItem(STORE) || "{}") as Origins;
  } catch {
    return {};
  }
}

function write(origins: Origins): void {
  try {
    const keys = Object.keys(origins);
    const kept = keys.length > KEEP ? keys.slice(-KEEP) : keys;
    sessionStorage.setItem(
      STORE,
      JSON.stringify(Object.fromEntries(kept.map((k) => [k, origins[k]])))
    );
  } catch {
    /* storage blocked: Close falls back to each screen's parent */
  }
}

interface Place {
  key: string;
  pathname: string;
  /** Path and query. */
  address: string;
}

/**
 * The notes after a move from `prev` to `next`. Pure, so it can be tested.
 *
 * - Forward to another screen: the new entry was opened from the old one.
 * - The entry swapped for a different screen by a flow that replaces itself
 *   (the first-run screen on Today swaps itself for the first review): the
 *   new one was opened from the one it replaced. Only when that was one of
 *   the app's main places, though. A screen that sends you on because it
 *   has nothing to show (a test's address with no test, an old address
 *   that redirects), or one that was just closed onto its parent, is not
 *   somewhere to go back to: a class reached that way had a "Library" link
 *   that led back into the redirect, and round again.
 * - The same screen with a different query (a tab, a filter, "take another"):
 *   still the same visit, so it keeps the origin it had.
 * - Back or forward through history: the entry already has its note.
 */
export function noteMove(
  origins: Origins,
  prev: Place | null,
  next: Place,
  how: "PUSH" | "REPLACE" | "POP"
): Origins {
  if (!prev || prev.key === next.key || how === "POP") return origins;
  const samePage = prev.pathname === next.pathname;
  if (samePage) {
    const kept = origins[prev.key];
    return kept ? { ...origins, [next.key]: kept } : origins;
  }
  if (how === "REPLACE" && placeName(prev.address) === null) return origins;
  return {
    ...origins,
    [next.key]: { from: prev.address, pushed: how === "PUSH" },
  };
}

/** The place on screen before the current one. Module state, not a ref: it
 *  has to be read and written while rendering (see below). */
let lastSeen: Place | null = null;

/**
 * Called once, inside the router and before the routes: keeps the notes as
 * the person moves.
 *
 * The note is made while rendering, not afterwards in an effect. The screen
 * being opened is drawn in this same pass and asks where it was opened from
 * straight away (a class names the place in its back link); an effect would
 * answer one frame too late, and the link would say the wrong place first.
 * Making the same note twice changes nothing, so rendering twice is safe.
 */
export function useOriginTracker(): void {
  const location = useLocation();
  const how = useNavigationType();
  const next: Place = {
    key: location.key,
    pathname: location.pathname,
    address: location.pathname + location.search,
  };
  if (lastSeen?.key !== next.key) {
    const before = read();
    const after = noteMove(before, lastSeen, next, how);
    if (after !== before) write(after);
  }
  lastSeen = next;
}

/** The name of a place, for a link that leads back to it. */
export function placeName(address: string): string | null {
  const path = address.split("?")[0] ?? "";
  if (path === "/today") return "Today";
  if (path === "/library") return "Library";
  if (path === "/progress") return "Progress";
  if (path === "/ask") return "Ask";
  if (path === "/settings") return "Settings";
  if (path === "/support") return "Help";
  if (path === "/admin") return "Admin";
  return null;
}

/**
 * Going back from a screen: to where it was opened from, or to `fallback`
 * when it was opened directly. `label` names the place for a link ("Today"),
 * and is `fallbackLabel` when the place has no short name.
 */
export function useBack(fallback: string, fallbackLabel = "Back") {
  const navigate = useNavigate();
  const { key } = useLocation();
  const origin = read()[key];
  const go = useCallback(() => {
    const from = read()[key];
    const steps = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    // Opened by moving forward from there: that place is one step back, and
    // stepping back leaves no trace of this screen in the history.
    if (from?.pushed && steps > 0) navigate(-1);
    else navigate(from?.from ?? fallback, { replace: true });
  }, [navigate, key, fallback]);
  return {
    go,
    /** Where it leads, for a real link's address. */
    to: origin?.from ?? fallback,
    label: (origin && placeName(origin.from)) || fallbackLabel,
  };
}
