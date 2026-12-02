/**
 * Reading answers on a practice test: what counts as answered, and how an
 * answer is shown as text. Kept apart from the screen so it can be tested.
 */
import type { QuizQuestion } from "@data/types";

/** Answers while a test is being taken, by question id. A choice is the
 *  option's position; a written answer is its text. */
export type Answers = Record<number, number | string>;

export const isWritten = (q: Pick<QuizQuestion, "type">) =>
  q.type === "short-answer";

export const answered = (q: QuizQuestion, a: Answers) => {
  const v = a[q.id];
  return isWritten(q)
    ? typeof v === "string" && v.trim() !== ""
    : v !== undefined;
};

/** The right answer as text, whatever the question type. */
export const correctText = (
  q: Pick<QuizQuestion, "type" | "options" | "correctAnswer">
) =>
  isWritten(q)
    ? String(q.correctAnswer)
    : (q.options?.[Number(q.correctAnswer)] ?? "");

/**
 * What the person answered, as text. Empty when they left the question blank.
 *
 * A saved choice is the option's position, but not always as a number: tests
 * taken before the redesign stored it as text ("2"), and a skipped question
 * is null, missing or "". Number() reads null and "" as 0, which would show
 * the first option as an answer nobody gave, so blanks are ruled out first.
 */
export const givenText = (
  q: Pick<QuizQuestion, "type" | "options">,
  given: unknown
): string => {
  if (given === null || given === undefined) return "";
  if (isWritten(q)) return String(given).trim();
  if (typeof given === "string" && given.trim() === "") return "";
  const position = Number(given);
  return Number.isInteger(position) ? (q.options?.[position] ?? "") : "";
};
