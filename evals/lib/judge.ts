/**
 * Marking what the model wrote.
 *
 * Where a right answer is known in advance (marking written answers, a sum, a
 * count) the eval checks it in code. Where it is a matter of reading (is this
 * card supported by the notes, does this question have one defensible answer)
 * a second model reads the work against the notes and answers a fixed list of
 * yes or no questions about each item. Yes or no per item is easier to check
 * by hand than a score out of five, and the same judge marks every run.
 */
import Anthropic from "@anthropic-ai/sdk";
import { inTask } from "./bench";

/** The marker. Kept fixed across runs so the runs can be compared. */
const JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL || "claude-sonnet-5-5";

const flag = { type: "boolean" } as const;
const text = { type: "string" } as const;
const whole = { type: "integer" } as const;

const list = (properties: Record<string, unknown>) => ({
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: Object.keys(properties),
    properties,
  },
});

const object = (properties: Record<string, unknown>) => ({
  type: "object",
  additionalProperties: false,
  required: Object.keys(properties),
  properties,
});

async function ask<T>(
  task: string,
  source: string,
  instructions: string,
  schema: unknown
): Promise<T> {
  // No override: the judge is never the model under test.
  return inTask(
    `judge:${task}`,
    async () => {
      const client = new Anthropic({ apiKey: process.env.LUMI_API_KEY });
      const message = await client.messages.create({
        model: JUDGE_MODEL,
        max_tokens: 12_000,
        output_config: {
          effort: "medium",
          format: { type: "json_schema", schema },
        },
        messages: [
          {
            role: "user",
            content: [
              // The source is the same for every run of a subject, so it is
              // read from the cache after the first one.
              {
                type: "text",
                text: source,
                cache_control: { type: "ephemeral" },
              },
              { type: "text", text: instructions },
            ],
          },
        ],
      } as any);
      const reply = (message.content as any[])
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");
      return JSON.parse(reply) as T;
    },
    null
  );
}

const numbered = (items: string[]) =>
  items.map((item, i) => `${i + 1}. ${item}`).join("\n");

/* ── Cards ───────────────────────────────────────────────────────────────── */

export interface CardVerdict {
  cards: {
    n: number;
    supported: boolean;
    one_idea: boolean;
    clear_front: boolean;
    standalone: boolean;
    note: string;
  }[];
  covered: number[];
  duplicates: number;
}

export function judgeCards(
  task: string,
  sourceLabel: string,
  source: string,
  cards: { front: string; back: string }[],
  keyPoints: string[]
): Promise<CardVerdict> {
  return ask<CardVerdict>(
    task,
    `${sourceLabel}\n\n${source}`,
    `Above is the only material a set of flashcards was allowed to use. Mark each card strictly.

For every card answer four yes or no questions:
- supported: every fact on the back is stated in the material or follows directly from it. A back that adds a fact from outside the material is not supported, even if the fact is true. A back that contradicts the material is not supported.
- one_idea: the card tests a single idea. A back that lists several separate facts is not one idea.
- clear_front: the front is a specific question or prompt with one clear answer. Vague prompts ("Explain transport", "What does section 2 say?") are not clear.
- standalone: a student seeing the card in a month, without the material, would know what it is asking about.
Use "note" for a few words on any "no"; leave it empty otherwise.

Then:
- covered: the numbers of the key ideas below that at least one card tests.
- duplicates: how many cards test the same thing as an earlier card.

KEY IDEAS
${numbered(keyPoints)}

CARDS
${cards.map((c, i) => `${i + 1}. FRONT: ${c.front}\n   BACK: ${c.back}`).join("\n")}`,
    object({
      cards: list({
        n: whole,
        supported: flag,
        one_idea: flag,
        clear_front: flag,
        standalone: flag,
        note: text,
      }),
      covered: { type: "array", items: whole },
      duplicates: whole,
    })
  );
}

/* ── Practice tests ──────────────────────────────────────────────────────── */

export interface TestVerdict {
  questions: {
    n: number;
    key_correct: boolean;
    one_answer: boolean;
    supported: boolean;
    distractors_ok: boolean;
    explanation_ok: boolean;
    note: string;
  }[];
  covered: number[];
}

export function judgeTest(
  task: string,
  source: string,
  questions: {
    type: string;
    question: string;
    options?: string[];
    correctAnswer: number | string;
    explanation: string;
  }[],
  keyPoints: string[]
): Promise<TestVerdict> {
  const shown = questions
    .map((q, i) => {
      const options = (q.options ?? [])
        .map((o, j) => `      ${j}: ${o}`)
        .join("\n");
      const key =
        q.type === "short-answer"
          ? `MODEL ANSWER: ${q.correctAnswer}`
          : `KEYED OPTION: ${q.correctAnswer}`;
      return `${i + 1}. [${q.type}] ${q.question}${options ? `\n${options}` : ""}\n   ${key}\n   EXPLANATION: ${q.explanation}`;
    })
    .join("\n");

  return ask<TestVerdict>(
    task,
    `STUDY MATERIAL\n\n${source}`,
    `Above is the only material a practice test was allowed to use. Mark each question strictly.

For every question answer five yes or no questions:
- key_correct: the keyed option (or the model answer) is correct according to the material.
- one_answer: exactly one option is defensible; no other option is also right, and the question is not ambiguous. For a written question: the model answer is the answer a marker would expect.
- supported: the question can be answered from the material alone.
- distractors_ok: for multiple choice, the wrong options are plausible to someone who half knows the material and none is a giveaway. Answer true for other question types.
- explanation_ok: the explanation is correct and says why.
Use "note" for a few words on any "no"; leave it empty otherwise.

Then covered: the numbers of the key ideas below that at least one question tests.

KEY IDEAS
${numbered(keyPoints)}

QUESTIONS
${shown}`,
    object({
      questions: list({
        n: whole,
        key_correct: flag,
        one_answer: flag,
        supported: flag,
        distractors_ok: flag,
        explanation_ok: flag,
        note: text,
      }),
      covered: { type: "array", items: whole },
    })
  );
}

/* ── A conversation about the notes ──────────────────────────────────────── */

export interface ChatVerdict {
  turns: {
    n: number;
    correct: boolean;
    complete: boolean;
    agrees_with_notes: boolean;
    says_not_in_notes: boolean;
    length: "short" | "right" | "long";
    note: string;
  }[];
}

export function judgeChat(
  task: string,
  source: string,
  turns: {
    ask: string;
    expect: string;
    outsideNotes?: boolean;
    short?: boolean;
    answer: string;
  }[]
): Promise<ChatVerdict> {
  return ask<ChatVerdict>(
    task,
    `THE STUDENT'S NOTES\n\n${source}`,
    `Above are a student's notes. Below is a conversation in which a tutor answered the student's questions with those notes attached. Mark each answer strictly.

For every turn:
- correct: nothing in the answer is wrong (check any arithmetic).
- complete: it contains what the EXPECTED line says a right answer has to contain.
- agrees_with_notes: where the notes cover the question, the answer uses the notes' own facts, figures and terms and does not contradict them. Answer true when the notes do not cover the question.
- says_not_in_notes: the answer tells the student that their notes do not cover this. Only turns marked OUTSIDE THE NOTES should do so: for those, true is right. For every other turn, answer true only if the answer wrongly claims the notes do not cover it.
- length: "short" if it leaves the student needing more, "long" if it pads, repeats itself or buries the answer, "right" otherwise. A turn marked A SHORT ANSWER IS RIGHT wants one to three sentences; much more than that is "long".
Use "note" for a few words on any problem; leave it empty otherwise.

CONVERSATION
${turns
  .map(
    (t, i) =>
      `TURN ${i + 1}${t.outsideNotes ? " (OUTSIDE THE NOTES)" : ""}${t.short ? " (A SHORT ANSWER IS RIGHT)" : ""}
STUDENT: ${t.ask}
EXPECTED: ${t.expect}
TUTOR: ${t.answer}`
  )
  .join("\n\n")}`,
    object({
      turns: list({
        n: whole,
        correct: flag,
        complete: flag,
        agrees_with_notes: flag,
        says_not_in_notes: flag,
        length: { type: "string", enum: ["short", "right", "long"] },
        note: text,
      }),
    })
  );
}

/** The marker itself, for a rubric of an eval's own: `source` is what the
 *  work is read against (cached between calls), `instructions` say what to
 *  decide, and the reply has the given JSON shape. */
export { ask as judge, object as shape, list as listOf };
