/**
 * The token estimate, held to what the provider really counted.
 *
 * The samples and their counts are in evals/fixtures/scripts.ts. The estimate
 * only has to be close: the model reports the exact size of every request
 * afterwards, and that is what is charged. But it decides how much material
 * goes into a request, so it must not be far out for any kind of text.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { estimateTokens } from "@shared/lib/tokenEstimate";
import {
  clipTokens,
  estimateTokens as serverEstimate,
  wellFormed,
} from "../api/_tokens";
import { NOTE_SAMPLES, SCRIPT_SAMPLES } from "../evals/fixtures/scripts";

const fixture = (file: string) =>
  readFileSync(path.resolve(__dirname, "../evals/fixtures", file), "utf8");

const samples = [
  ...NOTE_SAMPLES.map((s) => ({
    name: s.name,
    text: fixture(s.file).slice(0, s.chars),
    tokens: s.tokens,
  })),
  ...SCRIPT_SAMPLES,
];

describe("the token estimate", () => {
  it("has samples to be held to", () => {
    expect(samples.length).toBeGreaterThanOrEqual(15);
  });

  it.each(samples)(
    "is within a third of the real count for $name",
    ({ text, tokens }) => {
      const error = estimateTokens(text) / tokens - 1;
      expect(error).toBeGreaterThan(-0.33);
      expect(error).toBeLessThan(0.25);
    }
  );

  it("is close on the whole, not only sample by sample", () => {
    const real = samples.reduce((sum, s) => sum + s.tokens, 0);
    const estimated = samples.reduce(
      (sum, s) => sum + estimateTokens(s.text),
      0
    );
    expect(Math.abs(estimated / real - 1)).toBeLessThan(0.05);
  });

  it("no longer counts a few characters to a token whatever the text", () => {
    // The old estimate: one token for every 3.2 characters.
    const old = (text: string) => Math.ceil(text.length / 3.2);
    const chinese = samples.find((s) => s.name === "Chinese")!;
    expect(old(chinese.text) / chinese.tokens).toBeLessThan(0.3);
    expect(estimateTokens(chinese.text) / chinese.tokens).toBeGreaterThan(0.9);
  });

  it("counts nothing for nothing", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens(null)).toBe(0);
    expect(estimateTokens(undefined)).toBe(0);
  });

  it("is the same sum on the server as in the browser", () => {
    for (const { text } of samples) {
      expect(serverEstimate(text)).toBe(estimateTokens(text));
    }
    const odd = "a1!é я 中 😀 \n\t";
    expect(serverEstimate(odd)).toBe(estimateTokens(odd));
  });
});

describe("cutting text to a size", () => {
  it("leaves text that fits exactly as it is", () => {
    expect(clipTokens("A short note.", 100)).toBe("A short note.");
  });

  it("keeps the start, within the limit, in any script", () => {
    for (const { text } of samples) {
      const long = text.repeat(3);
      const limit = Math.floor(estimateTokens(long) / 2);
      const kept = clipTokens(long, limit);
      expect(long.startsWith(kept)).toBe(true);
      expect(estimateTokens(kept)).toBeLessThanOrEqual(limit);
      // And not much less than it was allowed.
      expect(estimateTokens(kept)).toBeGreaterThan(limit * 0.9);
    }
  });
});

describe("text that lost half a character", () => {
  it("is left alone when it is whole", () => {
    const whole = "f(𝑥) = 𝑥² 😀 done";
    expect(wellFormed(whole)).toBe(whole);
  });

  it("has the stray half replaced, so the request is still valid", () => {
    const cut = "f(𝑥) = 𝑥".slice(0, -1); // the cut fell inside the last 𝑥
    const mended = wellFormed(cut);
    expect(mended).toBe("f(𝑥) = �");
    expect(() => encodeURIComponent(mended)).not.toThrow();
    expect(() => encodeURIComponent(cut)).toThrow();
    // A second half with no first is mended too.
    expect(wellFormed("😀".slice(1) + "ok")).toBe("�ok");
  });
});
