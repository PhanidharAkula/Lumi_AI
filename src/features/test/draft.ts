import type { Difficulty } from "@data/generate";
import type { QuizQuestion, QuizScore } from "@data/types";
import type { Answers } from "./answers";

/**
 * A practice test that has been written and not yet saved: its questions,
 * the answers so far and the question being looked at, or its results if
 * they have not been saved yet. Kept per class, for this tab only.
 *
 * It is what carries a test from the dialog that sets it up to the screen it
 * is taken on, and what lets a refresh part-way through carry on from the
 * same question with the same answers.
 */
export interface Draft {
  questions: QuizQuestion[];
  difficulty: Difficulty;
  /** The files the questions were written from, by name. Empty when they
   *  came from the class's cards. */
  sources: string[];
  answers: Answers;
  index: number;
  /** Set once the test has been marked. */
  score: QuizScore | null;
}

const draftKey = (classId: string) => `lumi:test:${classId}`;

export function readDraft(classId: string): Draft | null {
  try {
    const draft = JSON.parse(
      sessionStorage.getItem(draftKey(classId)) || "null"
    ) as Draft | null;
    if (!draft || !Array.isArray(draft.questions) || !draft.questions.length)
      return null;
    // One kept by an earlier version of the app has no sources.
    return {
      ...draft,
      sources: Array.isArray(draft.sources) ? draft.sources : [],
    };
  } catch {
    return null;
  }
}

export function writeDraft(classId: string, draft: Draft | null): void {
  try {
    if (draft) sessionStorage.setItem(draftKey(classId), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(classId));
  } catch {
    /* storage blocked or full: a refresh starts the test over, as before */
  }
}

/** A test just written, as it stands before the first answer. */
export const newDraft = (
  questions: QuizQuestion[],
  difficulty: Difficulty,
  sources: string[]
): Draft => ({
  questions,
  difficulty,
  sources,
  answers: {},
  index: 0,
  score: null,
});
