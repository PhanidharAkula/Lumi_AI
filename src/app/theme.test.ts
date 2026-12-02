import { describe, expect, it } from "vitest";
import {
  THEMES,
  isProTheme,
  themeFor,
  themeForAccount,
  themeToKeep,
} from "./theme";

describe("the theme a choice comes to", () => {
  it("is the one chosen, whatever the device is set to", () => {
    expect(themeFor("light", true)).toBe("light");
    expect(themeFor("light", false)).toBe("light");
    expect(themeFor("dark", false)).toBe("dark");
    expect(themeFor("dark", true)).toBe("dark");
  });

  it("follows the device when that is what was chosen", () => {
    expect(themeFor("system", true)).toBe("dark");
    expect(themeFor("system", false)).toBe("light");
  });

  it("is light or dark under each palette", () => {
    expect(themeFor("sunset", true)).toBe("light");
    expect(themeFor("sage", true)).toBe("light");
    expect(themeFor("blossom", true)).toBe("light");
    expect(themeFor("midnight", false)).toBe("dark");
  });

  it("keeps Light and Dark for everyone, and the rest for Pro", () => {
    expect(THEMES.filter((t) => !t.pro).map((t) => t.id)).toEqual([
      "light",
      "dark",
    ]);
    expect(THEMES.filter((t) => t.pro).map((t) => t.id)).toEqual([
      "sunset",
      "sage",
      "blossom",
      "midnight",
    ]);
    expect(isProTheme("midnight")).toBe(true);
    expect(isProTheme("dark")).toBe(false);
    expect(isProTheme("system")).toBe(false);
  });
});

describe("the theme an account keeps", () => {
  it("is its Pro theme, while it is on Pro", () => {
    expect(themeForAccount({ lumi_theme: "sage" }, true)).toBe("sage");
    expect(themeForAccount({ lumi_theme: "midnight" }, true)).toBe("midnight");
  });

  it("is never light or dark: those are the browser's", () => {
    for (const pro of [true, false]) {
      expect(themeForAccount({ lumi_theme: "dark" }, pro)).toBeNull();
      expect(themeForAccount({ lumi_theme: "light" }, pro)).toBeNull();
      // What accounts kept before the two were told apart is not read.
      expect(themeForAccount({ lumi_theme_free: "dark" }, pro)).toBeNull();
    }
  });

  it("is nothing off Pro, and the Pro theme is left where it is", () => {
    expect(themeForAccount({ lumi_theme: "sage" }, false)).toBeNull();
    // It is still there the day the account is on Pro again.
    expect(themeForAccount({ lumi_theme: "sage" }, true)).toBe("sage");
  });

  it("is nothing when the account keeps nothing, or something that is not a theme", () => {
    for (const kept of [
      null,
      undefined,
      {},
      { lumi_theme: "neon" },
      { lumi_theme: 7 },
      { lumi_theme: "system" },
    ]) {
      expect(themeForAccount(kept as never, true)).toBeNull();
      expect(themeForAccount(kept as never, false)).toBeNull();
    }
  });

  it("writes to the account only for a Pro theme, or to take one off", () => {
    // Off Pro nothing about the account changes, whatever is chosen.
    expect(themeToKeep("dark", { lumi_theme: "sage" }, false)).toBeNull();
    expect(themeToKeep("dark", {}, false)).toBeNull();
    // On Pro a Pro theme is kept.
    expect(themeToKeep("sage", {}, true)).toEqual({
      lumi_theme: "sage",
      lumi_theme_free: null,
    });
    // Light or dark chosen on Pro takes the Pro theme off the account.
    expect(themeToKeep("light", { lumi_theme: "sage" }, true)).toEqual({
      lumi_theme: null,
      lumi_theme_free: null,
    });
    // And writes nothing when there was none to take off.
    expect(themeToKeep("dark", {}, true)).toBeNull();
  });
});
