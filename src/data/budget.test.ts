import { describe, expect, it } from "vitest";
import { estimateTokens } from "@shared/lib/tokenEstimate";
import {
  TEXT_BUDGET,
  fitImages,
  fitMaterials,
  fitText,
  fitUploads,
  sampleText,
} from "./budget";

/** The estimated tokens in a set of texts. */
const tokensIn = (texts: (string | null | undefined)[]) =>
  texts.reduce((sum, text) => sum + estimateTokens(text), 0);
/** Sampling adds a marker between excerpts, so allow a little over. */
const ROOM = TEXT_BUDGET * 1.03;

/** A long "document" of numbered sentences, so coverage can be measured. */
const numbered = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `Sentence ${i} explains idea ${i}.${i % 7 === 0 ? "\n" : " "}`
  ).join("");

const sentenceNumbers = (text: string) =>
  [...text.matchAll(/Sentence (\d+)/g)].map((m) => Number(m[1]));

const image = (kilobytes: number) => ({
  type: "image/jpeg",
  base64: "x".repeat(kilobytes * 1000),
});

describe("sampleText", () => {
  it("leaves text that fits alone", () => {
    expect(sampleText("short notes", 48_000)).toBe("short notes");
  });

  it("samples a long text from beginning to end", () => {
    const long = numbered(9000); // about 300k characters
    const sampled = sampleText(long, 48_000);

    expect(sampled.length).toBeLessThan(49_000);
    expect(sampled.split("[...]")).toHaveLength(16);

    const seen = sentenceNumbers(sampled);
    expect(Math.min(...seen)).toBe(0);
    expect(Math.max(...seen)).toBe(8999);
    // Every tenth of the document is represented, not just its first pages.
    const tenths = new Set(seen.map((n) => Math.floor(n / 900)));
    expect(tenths.size).toBe(10);
  });
});

describe("fitText", () => {
  it("returns the same parts when they fit", () => {
    const parts = [
      { name: "a", text: "x".repeat(10_000) },
      { name: "b", text: "y".repeat(20_000) },
    ];
    const fitted = fitText(parts);
    expect(fitted.sampled).toBe(false);
    expect(fitted.parts).toBe(parts);
  });

  it("shares the budget in proportion to length and keeps small files whole", () => {
    const fitted = fitText([
      { name: "textbook.pdf", text: numbered(9000) },
      { name: "note.md", text: "x".repeat(900) },
      { name: "slides.pptx", text: "y".repeat(40_000) },
    ]);
    const size = (name: string) =>
      fitted.parts.find((p) => p.name === name)!.text.length;

    expect(fitted.sampled).toBe(true);
    expect(size("note.md")).toBe(900);
    expect(size("textbook.pdf")).toBeGreaterThan(size("slides.pptx") * 5);
    expect(tokensIn(fitted.parts.map((p) => p.text))).toBeLessThan(ROOM);
  });

  it("gives the same budget to material in any script", () => {
    // The same number of characters is about three times the tokens in
    // Chinese. Counted by characters, it went through at three times the
    // cost of English.
    const english = "The membrane is selectively permeable. ".repeat(4000);
    const chinese = "细胞膜具有选择透过性，由磷脂双分子层构成。".repeat(4000);
    for (const text of [english, chinese]) {
      const fitted = fitText([{ name: "notes", text }]);
      expect(fitted.sampled).toBe(true);
      const size = estimateTokens(fitted.parts[0]!.text);
      expect(size).toBeLessThan(ROOM);
      expect(size).toBeGreaterThan(TEXT_BUDGET * 0.9);
    }
  });

  it("still gives every file a share when there are many", () => {
    const fitted = fitText(
      Array.from({ length: 40 }, (_, i) => ({
        name: `file ${i}`,
        text: "z".repeat(10_000),
      }))
    );
    expect(fitted.parts).toHaveLength(40);
    for (const part of fitted.parts)
      expect(part.text.length).toBeGreaterThan(1000);
    expect(tokensIn(fitted.parts.map((p) => p.text))).toBeLessThan(ROOM);
  });
});

describe("fitImages", () => {
  const pages = (count: number, kilobytes = 350) =>
    Array.from({ length: count }, (_, i) => ({
      name: `page ${i}`,
      image: image(kilobytes),
      primary: true,
    }));

  it("keeps everything when it fits", () => {
    const fitted = fitImages(pages(2));
    expect(fitted.images).toHaveLength(2);
    expect(fitted.sampled).toBe(false);
  });

  it("keeps an even spread of a long scan, first and last page included", () => {
    const fitted = fitImages(pages(15));
    expect(fitted.images.map((p) => p.name)).toEqual([
      "page 0",
      "page 3",
      "page 6",
      "page 8",
      "page 11",
      "page 14",
    ]);
    expect(fitted.sampled).toBe(true);
  });

  it("stays under the size limit", () => {
    const fitted = fitImages(pages(6, 600)); // 3.6 MB asked for
    const bytes = fitted.images.reduce(
      (sum, p) => sum + p.image.base64.length,
      0
    );
    expect(bytes).toBeLessThanOrEqual(2_600_000);
    expect(fitted.sampled).toBe(true);
  });

  it("sends one large photo on its own, but not one too big for a request", () => {
    expect(fitImages(pages(1, 3000)).images).toHaveLength(1);
    const tooBig = fitImages(pages(1, 4200));
    expect(tooBig.images).toHaveLength(0);
    expect(tooBig.sampled).toBe(true);
  });
});

describe("fitMaterials", () => {
  it("passes small material through untouched", () => {
    const fitted = fitMaterials([
      { key: "notes", text: "Osmosis moves water.", images: [] },
      { key: "photo", text: "", images: [image(200)] },
    ]);
    expect(fitted.sampled).toBe(false);
    expect(fitted.texts.get("notes")).toBe("Osmosis moves water.");
    expect(fitted.texts.has("photo")).toBe(false);
    expect(fitted.images.get("photo")).toHaveLength(1);
  });

  it("limits figure pages without calling it a sample", () => {
    const fitted = fitMaterials([
      {
        key: "slides",
        text: "Short slide text.",
        images: Array.from({ length: 8 }, () => image(100)),
      },
    ]);
    // On slide decks "figure pages" are often just a logo: three is plenty.
    expect(fitted.images.get("slides")).toHaveLength(3);
    expect(fitted.sampled).toBe(false);
  });

  it("gives a scan's pages priority over another file's figures", () => {
    const fitted = fitMaterials([
      {
        key: "slides",
        text: "Slide text.",
        images: Array.from({ length: 8 }, () => image(100)),
      },
      {
        key: "scan",
        text: "",
        images: Array.from({ length: 5 }, () => image(100)),
      },
    ]);
    expect(fitted.images.get("scan")).toHaveLength(5);
    expect(fitted.images.get("slides")).toHaveLength(1);
    expect(fitted.sampled).toBe(false);
  });

  it("says so when text or pages of a scan are left out", () => {
    const longText = fitMaterials([
      { key: "book", text: numbered(9000), images: [] },
    ]);
    expect(longText.sampled).toBe(true);
    expect(estimateTokens(longText.texts.get("book")!)).toBeLessThan(ROOM);

    const longScan = fitMaterials([
      {
        key: "scan",
        text: "",
        images: Array.from({ length: 15 }, () => image(100)),
      },
    ]);
    expect(longScan.sampled).toBe(true);
    expect(longScan.images.get("scan")).toHaveLength(6);
  });
});

describe("fitUploads", () => {
  const doc = (name: string, text: string, pages = 0) => ({
    name,
    type: "application/pdf",
    text,
    images: Array.from({ length: pages }, () => image(100)),
  });
  const photo = (name: string, kilobytes = 200) => ({
    name,
    type: "image/jpeg",
    base64: "x".repeat(kilobytes * 1000),
  });

  it("leaves a small attachment exactly as it is", () => {
    const uploads = [
      doc("notes.pdf", "A short page of notes."),
      photo("board.jpg"),
    ];
    const fitted = fitUploads(uploads);
    expect(fitted.sampled).toBe(false);
    expect(fitted.uploads).toEqual([{ ...uploads[0], images: [] }, uploads[1]]);
  });

  it("does nothing for a message with no attachments", () => {
    expect(fitUploads([])).toEqual({ uploads: [], sampled: false });
  });

  it("samples long documents down to one request's worth, and says so", () => {
    // Four textbook chapters dropped into the message box: about 400,000
    // characters, which used to be sent whole with every question.
    const uploads = [1, 2, 3, 4].map((n) =>
      doc(`chapter-${n}.pdf`, numbered(3200))
    );
    const before = uploads.reduce((sum, u) => sum + u.text.length, 0);
    expect(before).toBeGreaterThan(380_000);

    const fitted = fitUploads(uploads);
    expect(fitted.sampled).toBe(true);
    expect(tokensIn(fitted.uploads.map((u) => u.text))).toBeLessThan(ROOM);
    // Every document is still represented, from its start to its end.
    for (const upload of fitted.uploads) {
      const seen = sentenceNumbers(upload.text ?? "");
      expect(seen[0]).toBe(0);
      expect(seen.at(-1)).toBeGreaterThan(3100);
      expect(upload.text).toContain("[...]");
    }
  });

  it("keeps the files' names and order", () => {
    const fitted = fitUploads([
      doc("a.pdf", numbered(3000)),
      photo("b.jpg"),
      doc("c.docx", "Short."),
    ]);
    expect(fitted.uploads.map((u) => u.name)).toEqual([
      "a.pdf",
      "b.jpg",
      "c.docx",
    ]);
  });

  it("sends as many photos as one request can hold, and reports the rest left out", () => {
    const fitted = fitUploads(
      Array.from({ length: 10 }, (_, i) => photo(`photo-${i}.jpg`, 300))
    );
    expect(fitted.uploads.length).toBeLessThanOrEqual(6);
    expect(fitted.uploads.length).toBeGreaterThan(0);
    expect(fitted.sampled).toBe(true);
    // The ones kept are untouched.
    expect(fitted.uploads[0]).toEqual(photo("photo-0.jpg", 300));
  });

  it("keeps a scanned document's pages within the image limit", () => {
    const fitted = fitUploads([doc("scan.pdf", "", 15)]);
    expect(fitted.uploads[0]!.images!.length).toBeLessThanOrEqual(6);
    expect(fitted.sampled).toBe(true);
  });

  it("keeps a note that stands in for a file that could not be read", () => {
    const fitted = fitUploads([
      { name: "odd.bin", type: "application/octet-stream", text: null },
    ]);
    expect(fitted.uploads).toEqual([
      {
        name: "odd.bin",
        type: "application/octet-stream",
        text: null,
        images: [],
      },
    ]);
  });
});
