import { describe, expect, it } from "vitest";
import { staysFor } from "./Toast";

describe("how long a message stays on screen", () => {
  it("is the usual time for a few words, and longer with something to press", () => {
    expect(staysFor("Card added", false)).toBe(3800);
    expect(staysFor("3 files added", true)).toBe(6500);
  });

  it("is long enough to read a sentence that says why", () => {
    // Fourteen words, and twenty-one: at 3.8 seconds each was gone before
    // it could be read.
    const refusal =
      'No room for "week-9.pdf": you have less than 1 MB left of your 100 MB.';
    expect(staysFor(refusal, false)).toBe(1200 + 15 * 280);
    const outcome = `3 files added, 1 was not. ${refusal}`;
    expect(staysFor(outcome, false)).toBe(1200 + 21 * 280);
    expect(staysFor(outcome, true)).toBeGreaterThan(6500);
  });

  it("does not stay for ever, however long the message", () => {
    expect(staysFor("word ".repeat(200), false)).toBe(12_000);
    expect(staysFor("", false)).toBe(3800);
  });

  it("does not throw for a message that is not text", () => {
    // It runs where the message is raised. Thrown from there, it failed in
    // the middle of whatever was reporting something.
    for (const message of [undefined, null, { not: "text" }, 42]) {
      expect(staysFor(message as unknown as string, false)).toBe(3800);
    }
  });
});
