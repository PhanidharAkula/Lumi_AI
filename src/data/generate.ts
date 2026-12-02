/**
 * Turning study material into cards and practice tests.
 *
 * Material is read in the browser (text extraction plus page images for
 * scans and figures) and fitted to a per-request budget (see budget.ts). The
 * request then carries the facts only: which class, how many cards, the
 * material. What Lumi is told to do with them, and the shape of the reply, is
 * fixed on the server (api/_jobs.ts), which returns a JSON object.
 */
import {
  imageParts,
  streamJob,
  type ContentPart,
} from "@shared/services/aiService";
import { resolveStudyFiles } from "./materials";
import { LIMIT_USED } from "@shared/lib/budget";
import { isSupportedForAI } from "@shared/lib/fileExtract";
import { isDemo } from "./demo/mode";
import {
  demoAnswerCards,
  demoCards,
  demoGrades,
  demoQuiz,
} from "./demo/generate";
import {
  MAX_ANSWER_CARDS,
  answerForCards,
  questionForCards,
  type AnswerCardsInput,
} from "./cardPrompt";
import { GenerationError } from "./errors";
import { cardsFromReply, parseModelJson } from "./json";
import type { Card, FileRow, QuizQuestion } from "./types";

export { GenerationError } from "./errors";

export type Stage = "reading" | "writing";

/* Cards and tests are written from something: material, cards, or a topic
   the student has named. The server refuses a request with none of them
   (api/_jobs.ts, where the reason is told); these say so without the trip. */
const NOTHING_FOR_CARDS =
  "Add material to this class, or name a topic, and Lumi can write the cards.";
const NOTHING_FOR_TEST =
  "Add material or cards to this class first. A practice test is written from them.";

interface Common {
  className: string;
  /** Material to work from. Cards can also be written on a named topic (see
   *  `focus`); a class name alone is never enough. */
  files: FileRow[];
  signal?: AbortSignal;
  onStage?: (stage: Stage) => void;
  /** Called when the material was too long to send whole and was sampled. */
  onSampled?: () => void;
  /** Called once the files are read, with the ones that were used and the
   *  ones left out because nothing could be read from them. */
  onRead?: (read: FilesRead) => void;
}

export interface FilesRead {
  used: string[];
  leftOut: string[];
}

/** Said when some of the chosen files gave nothing and the rest were used. */
export const leftOutLine = (names: string[]) =>
  names.length === 1
    ? `Lumi couldn't read ${names[0]}, so it was left out.`
    : `Lumi couldn't read ${names.length} of the files, so they were left out.`;

/** Files Lumi can actually read (text, documents, images). */
export const readable = (files: FileRow[]) =>
  files.filter((f) => isSupportedForAI(f.name));

interface Gathered {
  material: string;
  images: ContentPart[];
  sampled: boolean;
}

async function gather({
  files,
  signal,
  onStage,
  onSampled,
  onRead,
}: Common): Promise<Gathered> {
  onStage?.("reading");
  if (files.length === 0) return { material: "", images: [], sampled: false };
  const {
    context,
    imageFiles,
    usableCount,
    sampled,
    used,
    unreadable,
    unfetched,
  } = await resolveStudyFiles(files);
  if (signal?.aborted) throw new GenerationError("cancelled", "Cancelled.");
  if (usableCount === 0 && unfetched.length > 0 && unreadable.length === 0) {
    // Not fetched is not the same as empty: this passes, and the files are
    // fine. It used to be told as "they may be empty".
    throw new GenerationError(
      "unreadable",
      "Couldn't fetch your files. Check your connection and try again."
    );
  }
  onRead?.({ used, leftOut: [...unreadable, ...unfetched] });
  if (usableCount === 0) {
    throw new GenerationError(
      "unreadable",
      "Lumi couldn't read anything in those files. They may be empty or in a format it can't open."
    );
  }
  if (sampled) onSampled?.();
  return { material: context, images: imageParts(imageFiles), sampled };
}

/**
 * Said when the material cannot give the whole number asked for. One step
 * down is offered when there is one (the screens offer 10, 20 and 30).
 */
export function notEnough(count: number, what: "cards" | "questions"): string {
  const fewer = count > 20 ? 20 : count > 10 ? 10 : 0;
  return fewer
    ? `That material doesn't hold enough for ${count} ${what}. Try ${fewer}, or add more material.`
    : `That material doesn't hold enough for ${count} ${what}. Add more material, or choose other files.`;
}

/** Send one job and collect its reply. */
async function run(
  body: Record<string, unknown>,
  signal: AbortSignal | undefined,
  onText?: (soFar: string) => void
): Promise<string> {
  let text = "";
  const result = await streamJob(
    body,
    (chunk) => {
      text += chunk;
      onText?.(text);
    },
    signal
  );
  if (signal?.aborted || result.errorType === "aborted") {
    throw new GenerationError("cancelled", "Cancelled.");
  }
  if (result.error) throw new GenerationError("failed", result.error);
  return text;
}

/* ── Cards ───────────────────────────────────────────────────────────────── */

/** How many cards have arrived so far in a reply that is still streaming. */
const frontsIn = (soFar: string) => (soFar.match(/"front"\s*:/g) ?? []).length;

export interface CardRequest extends Common {
  count: number;
  /** What the student wants covered, in their words. With no material this
   *  is the topic the cards are written on, and it has to be given. */
  focus?: string;
  /** Fronts of cards that already exist, so new ones cover new ground. */
  existing?: string[];
  /** Called as cards arrive, with the number written so far. */
  onCount?: (written: number) => void;
}

export async function generateCards(req: CardRequest): Promise<Card[]> {
  if (isDemo()) return demoCards(req);

  const { material, images, sampled } = await gather(req);
  const topic = req.focus?.trim() ?? "";
  const fromMaterial = !!material || images.length > 0;
  if (!fromMaterial && !topic) {
    throw new GenerationError("failed", NOTHING_FOR_CARDS);
  }
  req.onStage?.("writing");

  const ask = (count: number, existing: string[] | undefined, before = 0) =>
    run(
      {
        job: "cards",
        className: req.className,
        count,
        focus: topic || undefined,
        existing,
        material,
        sampled,
        images,
      },
      req.signal,
      (soFar) => req.onCount?.(Math.min(before + frontsIn(soFar), req.count))
    );
  let cards = cardsFromReply(await ask(req.count, req.existing), req.count);

  // All of the number or none of it. Asked for 20 from a full chapter, the
  // model now and then stops at 17 or 18: the rest are asked for once, as
  // cards that must not repeat these. A reply that ran over is trimmed; one
  // still short is refused, and nothing is saved.
  if (fromMaterial && cards.length > 0 && cards.length < req.count) {
    const missing = req.count - cards.length;
    const more = await ask(
      missing,
      [...(req.existing ?? []), ...cards.map((c) => c.front)],
      cards.length
    );
    cards = [...cards, ...cardsFromReply(more, missing)];
  }
  if (cards.length < req.count && fromMaterial) {
    throw new GenerationError("failed", notEnough(req.count, "cards"));
  }
  if (cards.length === 0) {
    throw new GenerationError(
      "failed",
      fromMaterial
        ? "Lumi found nothing to make cards from in that material. It may hold too little, or nothing to study. Try different material."
        : // Asked not to guess at a topic it cannot make out (see the server).
          `Lumi couldn't tell what "${topic}" covers well enough to write cards. Name the topic more exactly, or add material to the class.`
    );
  }
  return cards;
}

/* ── Cards from an answer in a chat ──────────────────────────────────────── */

export interface AnswerCardRequest extends AnswerCardsInput {
  signal?: AbortSignal;
  /** Called as cards arrive, with the number written so far. */
  onCount?: (written: number) => void;
}

/**
 * Turn one answer from a conversation into a few cards. The answer is the
 * only material, so nothing is read from storage, and Lumi decides how many
 * cards it is worth.
 */
export async function generateCardsFromAnswer(
  req: AnswerCardRequest
): Promise<Card[]> {
  if (isDemo()) return demoAnswerCards(req);

  const answer = answerForCards(req.answer);
  const text = await run(
    {
      job: "answer_cards",
      className: req.className,
      question: questionForCards(req.question) || undefined,
      answer: answer.text,
      sampled: answer.sampled,
      existing: req.existing,
    },
    req.signal,
    (soFar) => req.onCount?.(Math.min(frontsIn(soFar), MAX_ANSWER_CARDS))
  );

  const cards = cardsFromReply(text, MAX_ANSWER_CARDS);
  if (cards.length === 0) {
    throw new GenerationError(
      "failed",
      "Lumi found nothing to add from that answer. It may be too short, or your cards already cover it."
    );
  }
  return cards;
}

/* ── Practice tests ──────────────────────────────────────────────────────── */

export type Difficulty = "easy" | "medium" | "hard";

export interface QuizRequest extends Common {
  count: number;
  difficulty: Difficulty;
  /** Existing cards, used when there are no files to read. */
  cards?: { front: string; back: string }[];
}

const normalize = (s: unknown): string =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s]/gu, "")
    .replace(/\s+/g, " ")
    .trim();

const TYPES = ["multiple-choice", "true-false", "short-answer"];

/**
 * Which option a piece of text names, or -1. The text has to be the option
 * itself: in a maths or science test the options often differ by one symbol
 * ("V = I R" and "V = I / R", "+ C" and "- C"), so punctuation is only
 * ignored when doing so still points at exactly one option.
 */
export function optionNamed(options: string[], given: string): number {
  const exact = options.indexOf(given.trim());
  if (exact >= 0) return exact;
  const fold = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const folded = options.map(fold).indexOf(fold(given));
  if (folded >= 0) return folded;
  const want = normalize(given);
  const loose = options.flatMap((o, i) => (normalize(o) === want ? [i] : []));
  return loose.length === 1 ? loose[0]! : -1;
}

/**
 * The questions in a reply, checked one by one. The reply's shape is fixed by
 * the server, but a question can still be unusable (a key pointing past its
 * options, a reply cut off mid-question), and one bad question should not
 * cost the student the other nineteen.
 */
export function questionsFromReply(raw: string, limit = Infinity) {
  const parsed = parseModelJson<{ questions?: unknown }>(raw);
  const list = Array.isArray(parsed?.questions)
    ? (parsed!.questions as Record<string, unknown>[])
    : [];

  const questions: QuizQuestion[] = [];
  for (const q of list) {
    if (questions.length >= limit) break;
    const question = String(q?.question ?? "").trim();
    if (!question) continue;
    const type = TYPES.includes(String(q?.type))
      ? String(q.type)
      : "multiple-choice";
    const explanation = String(q?.explanation ?? "").trim();
    const points = Math.min(3, Math.max(1, Number(q?.points) || 1));

    if (type === "short-answer") {
      const model = String(
        q?.answer ?? q?.model_answer ?? q?.correctAnswer ?? ""
      ).trim();
      if (!model) continue;
      questions.push({
        id: questions.length + 1,
        type,
        question,
        options: [],
        correctAnswer: model,
        explanation,
        points,
      });
      continue;
    }

    const listed = Array.isArray(q?.options)
      ? (q.options as unknown[]).map((o) => String(o).trim())
      : [];
    // The two words come from Lumi, in the language of the material: a test
    // from Hindi notes used to show a Hindi question over "True" and "False".
    // Anything other than two words is replaced by the English pair.
    const options =
      type === "true-false"
        ? listed.length === 2 && listed.every(Boolean)
          ? listed
          : ["True", "False"]
        : listed;
    // Lumi gives the right option's text, which it copies more reliably than
    // it counts positions. A bare number is still read as a position.
    const given = (q?.answer ??
      q?.correct_option ??
      q?.correctAnswer) as unknown;
    const byText = typeof given === "string" ? optionNamed(options, given) : -1;
    const index =
      byText >= 0
        ? byText
        : typeof given === "number" ||
            (typeof given === "string" && /^\d+$/.test(given.trim()))
          ? Number(given)
          : -1;
    if (
      !Number.isInteger(index) ||
      index < 0 ||
      index >= options.length ||
      options.length < 2 ||
      options.some((o) => !o)
    ) {
      continue;
    }
    questions.push({
      id: questions.length + 1,
      type,
      question,
      options,
      correctAnswer: index,
      explanation,
      points,
    });
  }
  return questions;
}

export async function generateQuiz(req: QuizRequest): Promise<QuizQuestion[]> {
  if (isDemo()) return demoQuiz(req);

  const { material, images, sampled } = await gather(req);
  if (!material && images.length === 0 && !req.cards?.length) {
    throw new GenerationError("failed", NOTHING_FOR_TEST);
  }
  req.onStage?.("writing");

  const ask = (count: number, existing?: string[]) =>
    run(
      {
        job: "test",
        className: req.className,
        count,
        difficulty: req.difficulty,
        material,
        sampled,
        images,
        existing,
        // Only when there is nothing to read: the test is drawn from the cards.
        cards: material || images.length ? undefined : req.cards?.slice(0, 200),
      },
      req.signal
    );
  let questions = questionsFromReply(await ask(req.count), req.count);

  // As for cards: the missing questions are asked for once, then all of the
  // number or none of it.
  if (questions.length > 0 && questions.length < req.count) {
    const missing = req.count - questions.length;
    const more = questionsFromReply(
      await ask(
        missing,
        questions.map((q) => q.question)
      ),
      missing
    );
    questions = [...questions, ...more].map((q, i) => ({ ...q, id: i + 1 }));
  }
  if (questions.length < req.count) {
    throw new GenerationError("failed", notEnough(req.count, "questions"));
  }
  if (questions.length === 0) {
    throw new GenerationError(
      "failed",
      "Lumi found too little in that material to write a test from. Try different material, or add more to the class."
    );
  }
  return questions;
}

/* ── Marking written answers ─────────────────────────────────────────────── */

export interface WrittenAnswer {
  id: number;
  question: string;
  expected: string;
  answer: string;
}

export interface Grade {
  correct: boolean;
  feedback: string;
}

/** Shown under a written answer that Lumi did not mark and that did not
 *  match word for word. Without it a right answer in different words would
 *  just be marked wrong, with nothing to say why. */
export const UNMARKED =
  "Lumi couldn't mark this one just now, so it was checked word for word against the answer above.";

/**
 * The same, when the reason is that the day's limit is used up. "Couldn't
 * mark this one just now" reads as a passing fault, and someone would sit
 * the test again and get the same. `refusal` is the sentence the refusal
 * came with ("You've used today's limit for Lumi. It starts again at
 * midnight."), so the note says when marking will work again.
 */
export const unmarkedForLimit = (refusal: string) =>
  `You've used this week's limit for Lumi, so this one was checked word for word against the answer above.${refusal.slice(
    LIMIT_USED.length
  )}`;

/**
 * Mark written answers on meaning rather than wording. If marking is
 * unavailable (offline, limit reached) it falls back to a strict text
 * comparison, so a test can always be finished, and says so on each answer
 * that comparison did not pass.
 */
export async function gradeWritten(
  items: WrittenAnswer[],
  signal?: AbortSignal
): Promise<Record<number, Grade>> {
  const out: Record<number, Grade> = {};
  const answered = items.filter((i) => i.answer.trim());
  for (const i of items) {
    if (!i.answer.trim()) out[i.id] = { correct: false, feedback: "" };
  }
  if (answered.length === 0) return out;

  // Why Lumi did not mark them, when that is the day's limit.
  let refusal = "";
  const strict = (i: WrittenAnswer): Grade => {
    const correct = normalize(i.answer) === normalize(i.expected);
    return {
      correct,
      feedback: correct ? "" : refusal ? unmarkedForLimit(refusal) : UNMARKED,
    };
  };

  if (isDemo()) return { ...out, ...demoGrades(answered) };

  try {
    const text = await run({ job: "mark", items: answered }, signal);
    const parsed = parseModelJson<{ grades?: unknown }>(text);
    const grades = Array.isArray(parsed?.grades)
      ? (parsed!.grades as Record<string, unknown>[])
      : [];
    for (const g of grades) {
      const id = Number(g?.id);
      if (!answered.some((i) => i.id === id)) continue;
      out[id] = {
        correct: g?.correct === true,
        feedback: String(g?.feedback ?? "").trim(),
      };
    }
  } catch (e) {
    if (e instanceof GenerationError && e.kind === "cancelled") throw e;
    if (e instanceof GenerationError && e.message.startsWith(LIMIT_USED)) {
      refusal = e.message;
    }
  }
  // Anything Lumi did not mark (it was unreachable, or skipped one) is
  // compared strictly instead.
  for (const i of answered) out[i.id] ??= strict(i);
  return out;
}
