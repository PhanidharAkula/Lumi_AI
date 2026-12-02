/** Row shapes as the app uses them. Mirrors the tables in src/scripts/*.sql. */

export interface ClassRow {
  id: string;
  user_id: string;
  name: string;
  description: string | null;
  created_at: string | null;
}

export interface FileRow {
  id: string;
  class_id: string;
  user_id: string;
  name: string;
  path: string;
  size: number;
  type: string;
  created_at: string | null;
}

/** One flashcard inside a deck's `cards` JSON array. */
export interface Card {
  id?: number;
  front: string;
  back: string;
  category?: string | null;
  /** Soft delete: the card keeps its array index so its review history and
   *  every other card's index stay valid. */
  deleted?: boolean;
}

/** A set of cards made in one go (a `flashcard_history` row). A class's deck
 *  is all of its sets together. */
export interface DeckRow {
  id: string;
  class_id: string;
  user_id: string;
  cards: Card[];
  num_cards: number;
  card_style: string;
  source_files: string[];
  created_at: string | null;
}

/** Spaced-repetition state for one card (a `flashcard_srs` row). */
export interface SrsRow {
  deck_id: string;
  card_index: number;
  ease: number;
  interval_days: number;
  repetitions: number;
  due_at: string;
  last_reviewed_at: string | null;
}

export interface QuizQuestion {
  id: number;
  type: "multiple-choice" | "true-false" | "short-answer" | string;
  question: string;
  options?: string[];
  correctAnswer: number | string;
  explanation: string;
  points: number;
}

export interface QuizResult {
  userAnswer: unknown;
  isCorrect: boolean;
  correctAnswer: number | string;
  explanation: string;
  question: string;
  type: string;
  options?: string[];
  points: number;
  /** Written feedback on an open answer, when it was graded by Lumi. */
  feedback?: string;
}

export interface QuizScore {
  totalPoints: number;
  earnedPoints: number;
  percentage: number;
  correctCount: number;
  totalQuestions: number;
  results: Record<string, QuizResult>;
}

export interface QuizData {
  questions: QuizQuestion[];
  difficulty?: string;
  numQuestions?: number;
  className?: string;
  createdAt?: string;
  [key: string]: unknown;
}

export interface QuizRow {
  id: string;
  class_id: string;
  user_id: string;
  quiz_data: QuizData;
  user_answers: Record<string, unknown>;
  score: QuizScore;
  created_at: string | null;
}

export interface ConversationRow {
  id: string;
  class_id: string | null;
  title: string | null;
  question: string;
  created_at: string | null;
  updated_at: string | null;
}
