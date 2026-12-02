import { describe, expect, it } from "vitest";
import type { QuizQuestion } from "@data/types";
import { answered, correctText, givenText, isWritten } from "./answers";

const choice: QuizQuestion = {
  id: 1,
  type: "multiple-choice",
  question: "Which organelle makes most of a cell's ATP?",
  options: ["Ribosome", "Mitochondrion", "Golgi body", "Lysosome"],
  correctAnswer: 1,
  explanation: "",
  points: 2,
};

const trueFalse: QuizQuestion = {
  id: 2,
  type: "true-false",
  question: "Osmosis needs energy from the cell.",
  options: ["True", "False"],
  correctAnswer: 1,
  explanation: "",
  points: 1,
};

const written: QuizQuestion = {
  id: 3,
  type: "short-answer",
  question: "What does a ribosome do?",
  correctAnswer: "It builds proteins from amino acids.",
  explanation: "",
  points: 3,
};

describe("givenText", () => {
  it("reads a choice saved as a position", () => {
    expect(givenText(choice, 2)).toBe("Golgi body");
    expect(givenText(trueFalse, 0)).toBe("True");
  });

  it("reads a choice saved as text, the way older tests stored it", () => {
    expect(givenText(choice, "2")).toBe("Golgi body");
    expect(givenText(choice, "0")).toBe("Ribosome");
    expect(givenText(trueFalse, "1")).toBe("False");
  });

  // Number(null) and Number("") are both 0. Reading a blank that way showed
  // the first option as the person's answer to a question they skipped.
  it("is empty for a skipped choice, never the first option", () => {
    expect(givenText(choice, null)).toBe("");
    expect(givenText(choice, undefined)).toBe("");
    expect(givenText(choice, "")).toBe("");
    expect(givenText(choice, "   ")).toBe("");
    expect(givenText(trueFalse, null)).toBe("");
  });

  it("is empty for a position that isn't an option", () => {
    expect(givenText(choice, 9)).toBe("");
    expect(givenText(choice, -1)).toBe("");
    expect(givenText(choice, 1.5)).toBe("");
    expect(givenText(choice, "second")).toBe("");
    expect(givenText({ type: "multiple-choice" }, 0)).toBe("");
  });

  it("returns a written answer as typed, trimmed", () => {
    expect(givenText(written, "  It makes proteins. ")).toBe(
      "It makes proteins."
    );
    expect(givenText(written, "")).toBe("");
    expect(givenText(written, null)).toBe("");
    // A written answer that happens to be a number stays what was typed.
    expect(givenText(written, "0")).toBe("0");
    expect(givenText(written, 42)).toBe("42");
  });
});

describe("correctText", () => {
  it("is the option for a choice, by position or by position as text", () => {
    expect(correctText(choice)).toBe("Mitochondrion");
    expect(correctText({ ...choice, correctAnswer: "3" })).toBe("Lysosome");
    expect(correctText(trueFalse)).toBe("False");
  });

  it("is the model answer for a written question", () => {
    expect(correctText(written)).toBe("It builds proteins from amino acids.");
  });

  it("is empty when the saved position points nowhere", () => {
    expect(correctText({ ...choice, correctAnswer: 7 })).toBe("");
    expect(correctText({ ...choice, options: undefined })).toBe("");
  });
});

describe("answered", () => {
  it("counts the first option as an answer", () => {
    expect(answered(choice, { 1: 0 })).toBe(true);
    expect(answered(trueFalse, { 2: 0 })).toBe(true);
  });

  it("does not count a question nobody touched", () => {
    expect(answered(choice, {})).toBe(false);
    expect(answered(written, {})).toBe(false);
  });

  it("does not count a written answer that is only spaces", () => {
    expect(answered(written, { 3: "   " })).toBe(false);
    expect(answered(written, { 3: "Proteins." })).toBe(true);
  });
});

describe("isWritten", () => {
  it("is true only for short answers", () => {
    expect(isWritten(written)).toBe(true);
    expect(isWritten(choice)).toBe(false);
    expect(isWritten(trueFalse)).toBe(false);
  });
});
