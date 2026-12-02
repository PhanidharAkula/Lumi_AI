import { describe, expect, it } from "vitest";
import { resolveFileForAI } from "./fileExtract";

describe("a file longer than one request can carry", () => {
  const chapter = (n: number) =>
    `Chapter ${n}. MARK-${n} is defined here. ` +
    "The rest of the chapter is ordinary prose about the subject. ".repeat(160);
  const long = Array.from({ length: 40 }, (_, i) => chapter(i + 1)).join(
    "\n\n"
  );

  it("is read from beginning to end, not cut off after its first part", async () => {
    expect(long.length).toBeGreaterThan(350_000);
    const read = await resolveFileForAI(
      new Blob([long], { type: "text/plain" }),
      "reader.txt"
    );
    // Within the cap (and the marks between excerpts).
    expect(read.text.length).toBeLessThan(105_000);
    expect(read.text).toContain("[...]");
    // The first chapter, the last, and chapters from each third in between.
    const seen = Array.from({ length: 40 }, (_, i) => i + 1).filter((n) =>
      read.text.includes(`Chapter ${n}.`)
    );
    expect(seen[0]).toBe(1);
    expect(seen.some((n) => n > 13 && n <= 26)).toBe(true);
    expect(seen.some((n) => n > 26)).toBe(true);
    expect(read.text.endsWith(long.trim().slice(-40))).toBe(true);
  });

  it("leaves a file that fits exactly as it is", async () => {
    const short = chapter(1);
    const read = await resolveFileForAI(
      new Blob([short], { type: "text/plain" }),
      "notes.txt"
    );
    expect(read.text).toBe(short);
  });
});
