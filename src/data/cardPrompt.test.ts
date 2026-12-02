import { describe, expect, it } from "vitest";
import {
  ANSWER_BUDGET,
  MIN_ANSWER,
  answerForCards,
  hasCardMaterial,
  questionForCards,
} from "./cardPrompt";

const ANSWER =
  "The sodium-potassium pump moves three Na+ out of the cell and two K+ in for every ATP it uses. " +
  "Because three positive charges leave and only two return, each cycle moves one net positive charge out, " +
  "which adds a few millivolts to the negative membrane potential. Its main job is keeping Na+ low and K+ high inside the cell.";

describe("hasCardMaterial", () => {
  it("is true for an explanation", () => {
    expect(ANSWER.length).toBeGreaterThan(MIN_ANSWER);
    expect(hasCardMaterial(ANSWER)).toBe(true);
  });

  it("is false for a reply too short to hold an idea worth a card", () => {
    expect(hasCardMaterial("Sure, which class is this for?")).toBe(false);
    expect(hasCardMaterial("")).toBe(false);
    expect(hasCardMaterial(null)).toBe(false);
    expect(hasCardMaterial(undefined)).toBe(false);
  });

  // A table or a list is mostly spacing and line breaks. Counting those would
  // let an almost empty reply through.
  it("does not count padding as content", () => {
    const padded = `Yes.${" ".repeat(400)}\n\n\n${"\t".repeat(200)}No.`;
    expect(padded.length).toBeGreaterThan(MIN_ANSWER);
    expect(hasCardMaterial(padded)).toBe(false);
  });

  it("draws the line exactly at the minimum", () => {
    expect(hasCardMaterial("a".repeat(MIN_ANSWER - 1))).toBe(false);
    expect(hasCardMaterial("a".repeat(MIN_ANSWER))).toBe(true);
  });
});

describe("answerForCards", () => {
  it("sends an answer whole when it fits", () => {
    expect(answerForCards(`  ${ANSWER}\n`)).toEqual({
      text: ANSWER,
      sampled: false,
    });
  });

  it("sends a very long answer as excerpts from across it, and says so", () => {
    const long = Array.from(
      { length: 400 },
      (_, i) => `Paragraph ${i} explains idea number ${i} at some length.`
    ).join("\n\n");
    expect(long.length).toBeGreaterThan(ANSWER_BUDGET);
    const sent = answerForCards(long);
    expect(sent.sampled).toBe(true);
    expect(sent.text.length).toBeLessThanOrEqual(ANSWER_BUDGET + 200);
    // The beginning, the end, and a marker where text was left out.
    expect(sent.text).toContain("Paragraph 0 ");
    expect(sent.text).toContain("Paragraph 399 ");
    expect(sent.text).toContain("[...]");
  });
});

describe("questionForCards", () => {
  it("is the question on one line", () => {
    expect(questionForCards("  Why 3 sodium out\n\n but only 2 in? ")).toBe(
      "Why 3 sodium out but only 2 in?"
    );
  });

  it("keeps a pasted wall of text from riding along as the question", () => {
    expect(questionForCards("x".repeat(9_000))).toHaveLength(2_000);
  });

  it("is empty when the question isn't known", () => {
    expect(questionForCards(undefined)).toBe("");
    expect(questionForCards(null)).toBe("");
  });
});
