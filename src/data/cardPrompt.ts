/**
 * Turning one answer from a conversation into cards: what counts as enough of
 * an answer, and how much of a long one is sent.
 *
 * Most people who use Lumi only ever talk to it, and an explanation that made
 * sense on Tuesday is gone by the weekend. Cards made from the answer are the
 * step from "that made sense" to "I still know it": they join the class's
 * deck and come back in reviews like any other card.
 *
 * What Lumi is told about writing a card lives on the server (api/_jobs.ts).
 */
import { sampleText } from "./budget";

/** An answer shorter than this holds nothing worth a card: a greeting, a
 *  one-line reply, a "which class do you mean?". */
export const MIN_ANSWER = 240;

/** The most one answer may add to a request. A longer one is sampled. */
export const ANSWER_BUDGET = 16_000;

/** One answer is worth a handful of cards, not a deck. The server holds the
 *  same number and tells Lumi; this trims a reply that ignored it. */
export const MAX_ANSWER_CARDS = 8;

const squeeze = (text: string | null | undefined) =>
  (text ?? "").replace(/\s+/g, " ").trim();

/** Is there enough in this answer to make cards from? */
export function hasCardMaterial(answer: string | null | undefined): boolean {
  return squeeze(answer).length >= MIN_ANSWER;
}

export interface AnswerCardsInput {
  className: string;
  /** What the student asked, if it is known. */
  question?: string;
  /** Lumi's answer, as it was written (Markdown and all). */
  answer: string;
  /** Fronts of the cards the class already has. */
  existing?: string[];
}

/** The answer as it is sent: whole, or excerpts from across it when long. */
export function answerForCards(answer: string): {
  text: string;
  sampled: boolean;
} {
  const text = answer.trim();
  return {
    text: sampleText(text, ANSWER_BUDGET),
    sampled: text.length > ANSWER_BUDGET,
  };
}

/** The question as it is sent: one line, and not a whole essay. */
export const questionForCards = (question: string | null | undefined) =>
  squeeze(question).slice(0, 2_000);
