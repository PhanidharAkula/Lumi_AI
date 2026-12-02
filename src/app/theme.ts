/**
 * Light, dark, or whatever the device is set to.
 *
 * The choice is kept in this browser (it is about this screen, not the
 * account). `public/theme.js` reads it before the page is drawn, so a dark
 * page never opens white; this module keeps it from then on, and must agree
 * with that file on the key and the values.
 *
 * What a theme changes is one attribute on the page, `data-theme`, and every
 * color follows from it (src/app/index.css). A change is shown as a single
 * cross-fade of the whole page where the browser can do one, and at once
 * where it cannot.
 */
import { useSyncExternalStore } from "react";

export type ThemeChoice =
  | "light"
  | "dark"
  | "sunset"
  | "sage"
  | "blossom"
  | "midnight"
  // No longer offered: read as light (see themeChoice).
  | "system";
export type Theme = "light" | "dark";

/**
 * The themes there are. Light and dark are everyone's. The others are
 * palettes laid over one of those two (see index.css), and are for accounts
 * on Pro. `bar` is the page colour, for the browser's own bars on a phone;
 * `paper`, `ink` and `marker` are for the small picture of the theme in
 * Settings.
 */
export const THEMES: {
  id: Exclude<ThemeChoice, "system">;
  label: string;
  base: Theme;
  pro: boolean;
  bar: string;
  paper: string;
  ink: string;
  marker: string;
}[] = [
  {
    id: "light",
    label: "Light",
    base: "light",
    pro: false,
    bar: "#ffffff",
    paper: "#ffffff",
    ink: "#17233f",
    marker: "#ffe83d",
  },
  {
    id: "dark",
    label: "Dark",
    base: "dark",
    pro: false,
    bar: "#141b2b",
    paper: "#141b2b",
    ink: "#eceef4",
    marker: "#ffe83d",
  },
  {
    id: "sunset",
    label: "Sunset",
    base: "light",
    pro: true,
    bar: "#f3ede4",
    paper: "#f3ede4",
    ink: "#17283d",
    marker: "#f58a2e",
  },
  {
    id: "sage",
    label: "Sage",
    base: "light",
    pro: true,
    bar: "#f3faf4",
    paper: "#f3faf4",
    ink: "#12332a",
    marker: "#b9f25c",
  },
  {
    id: "blossom",
    label: "Blossom",
    base: "light",
    pro: true,
    bar: "#fcf2f6",
    paper: "#fcf2f6",
    ink: "#3a1a37",
    marker: "#f7a8c4",
  },
  {
    id: "midnight",
    label: "Midnight",
    base: "dark",
    pro: true,
    bar: "#1b1429",
    paper: "#1b1429",
    ink: "#f0ecf6",
    marker: "#7fe0e6",
  },
];
const themeOf = (choice: ThemeChoice) =>
  THEMES.find((t) => t.id === choice) ?? THEMES[0]!;
/** Whether a choice is one of the themes for accounts on Pro. */
export const isProTheme = (choice: ThemeChoice) => themeOf(choice).pro;

/** The theme this browser is showing now: what the page opens in, before
 *  anything is known about who is signed in. */
const KEY = "lumiTheme";
/**
 * Light or dark, as chosen in this browser. It belongs to the browser and
 * never to an account: it is what the home page, the sign-in page and the
 * demo use, what an account without Pro is shown, and what the page goes
 * back to when a Pro theme is no longer the account's to show (signed out,
 * Pro ended, another account signed in).
 */
const BASE_KEY = "lumiBase";

const isChoice = (value: unknown): value is ThemeChoice =>
  value === "system" || THEMES.some((t) => t.id === value);

/** What was chosen in this browser. Light until someone chooses. */
export function themeChoice(): ThemeChoice {
  try {
    const kept = localStorage.getItem(KEY);
    // "Follow the device" is no longer offered. A browser that had chosen
    // it is on the light theme, like one that never chose.
    return isChoice(kept) && kept !== "system" ? kept : "light";
  } catch {
    return "light";
  }
}

/** Light or dark, as this browser keeps it. Light until someone chooses. */
export function baseChoice(): Theme {
  try {
    const kept = localStorage.getItem(BASE_KEY);
    if (kept === "light" || kept === "dark") return kept;
    // A browser from before the two were kept apart: what it shows, if that
    // is light or dark.
    const shown = localStorage.getItem(KEY);
    return shown === "dark" ? "dark" : "light";
  } catch {
    return "light";
  }
}

/** The theme a choice comes to on this device, now. */
export const themeFor = (choice: ThemeChoice, deviceDark: boolean): Theme =>
  choice === "system" ? (deviceDark ? "dark" : "light") : themeOf(choice).base;

/** Put a choice on the page: light or dark, and the palette over it. */
function show(choice: ThemeChoice): void {
  const theme = themeOf(choice);
  const page = document.documentElement;
  if (theme.base === "dark") page.setAttribute("data-theme", "dark");
  else page.removeAttribute("data-theme");
  if (theme.pro) page.setAttribute("data-palette", theme.id);
  else page.removeAttribute("data-palette");
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute("content", theme.bar);
}

const shown = (): ThemeChoice => {
  const page = document.documentElement;
  const palette = page.getAttribute("data-palette");
  if (palette && isChoice(palette)) return palette;
  return page.getAttribute("data-theme") === "dark" ? "dark" : "light";
};

let easing = 0;
/**
 * Make a change of theme, with the page's colours running from the old to
 * the new over a moment (see `.theme-change` in index.css). With reduced
 * motion the change is made at once.
 *
 * The browser's own cross-fade of two pictures of the page was used before.
 * A picture is flat: a card that is turned over, whose back is hidden by
 * being turned away, showed its back through its front for that moment, as
 * mirror writing.
 */
function ease(change: () => void): void {
  const still =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still) return change();
  const page = document.documentElement;
  page.classList.add("theme-change");
  change();
  window.clearTimeout(easing);
  easing = window.setTimeout(() => page.classList.remove("theme-change"), 220);
}

/**
 * Bring the page to the theme the choice calls for. `eased` is for a change
 * the person has just made: the page cross-fades. Anything else (another
 * tab changing the setting) is shown at once.
 */
function settle(eased = false): void {
  const choice = themeChoice();
  if (choice === shown()) return;
  if (eased) ease(() => show(choice));
  else show(choice);
}

const watchers = new Set<() => void>();
const tell = () => watchers.forEach((watcher) => watcher());

/**
 * Choose a theme. Shown straight away. Light or dark is also kept as this
 * browser's own; a Pro theme is shown without changing that, so the page
 * has something of its own to go back to.
 */
export function chooseTheme(choice: ThemeChoice): void {
  try {
    if (choice === "light" || choice === "dark") {
      localStorage.setItem(BASE_KEY, choice);
    } else if (!localStorage.getItem(BASE_KEY)) {
      // Pin down what the browser had before a Pro theme goes over it.
      localStorage.setItem(BASE_KEY, baseChoice());
    }
    localStorage.setItem(KEY, choice);
  } catch {
    /* It still applies to this page; it is only not kept. */
  }
  settle(true);
  tell();
}

/**
 * Show a theme without choosing it: a short look at one that is not open to
 * the account (Settings). `null` ends the look and puts back what is chosen.
 */
export function previewTheme(choice: ThemeChoice | null): void {
  const next = choice ?? themeChoice();
  ease(() => show(next));
}

/**
 * Go back to this browser's own light or dark: a Pro theme is not this
 * visit's to show (nobody is signed in, or the account is not on Pro).
 */
export function showBrowserTheme(): void {
  const base = baseChoice();
  if (themeChoice() === base) return;
  try {
    localStorage.setItem(KEY, base);
  } catch {
    /* Shown all the same. */
  }
  settle(true);
  tell();
}

/** What an account keeps about its theme (in the sign-in's own details, so
 *  it is the same on every device): a Pro theme, or nothing. Light and dark
 *  are never kept here. They are the browser's. */
export interface KeptTheme {
  lumi_theme?: unknown;
  /** From before light and dark were the browser's alone. Not read. */
  lumi_theme_free?: unknown;
}

/**
 * The Pro theme an account is to be shown, or null for this browser's own
 * light or dark. Only an account on Pro has one. A Pro theme chosen before
 * Pro ended is left where it is, and comes back by itself the day the
 * account is on Pro again.
 */
export function themeForAccount(
  kept: KeptTheme | null | undefined,
  pro: boolean
): Exclude<ThemeChoice, "system"> | null {
  const chosen = kept?.lumi_theme;
  return pro && isChoice(chosen) && chosen !== "system" && isProTheme(chosen)
    ? chosen
    : null;
}

/**
 * What to keep with the account when a theme is chosen in Settings, or null
 * when there is nothing to write: a Pro theme is kept; light or dark chosen
 * on Pro takes the Pro theme off the account (the choice itself stays in
 * the browser); off Pro nothing about the account changes.
 */
export function themeToKeep(
  choice: ThemeChoice,
  kept: KeptTheme | null | undefined,
  pro: boolean
): KeptTheme | null {
  if (!pro) return null;
  if (isProTheme(choice)) return { lumi_theme: choice, lumi_theme_free: null };
  return kept?.lumi_theme == null && kept?.lumi_theme_free == null
    ? null
    : { lumi_theme: null, lumi_theme_free: null };
}

let started = false;
/** Keep the page in step with the device and with other tabs. Once. */
function start(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  // Another tab of the app changed the choice.
  window.addEventListener("storage", (event) => {
    if (event.key !== KEY && event.key !== BASE_KEY && event.key !== null)
      return;
    settle();
    tell();
  });
  // In case the page was drawn without the file in its head having run.
  settle();
}

const watch = (watcher: () => void) => {
  start();
  watchers.add(watcher);
  return () => {
    watchers.delete(watcher);
  };
};

/** The choice, and a way to change it, for the Settings screen. */
export function useThemeChoice(): [ThemeChoice, (choice: ThemeChoice) => void] {
  const choice = useSyncExternalStore(
    watch,
    themeChoice,
    (): ThemeChoice => "light"
  );
  return [choice, chooseTheme];
}

/** Called once as the app starts, so the device and other tabs are heard
 *  from even when Settings is never opened. */
export const startTheme = start;
