/**
 * Is Lumi a good tutor over several turns? Each case is a short scripted
 * conversation: a student with a misconception, one who asks for a hint and
 * not the answer, one who pushes back on a right answer, one who still does
 * not get it. Lumi answers every turn itself; the student's lines are fixed.
 *
 *   npm run eval -- evals/stress/tutor.eval.ts
 *   STRESS_ONLY=hint-only,pushback   only those cases
 *   STRESS_REPS=3                    how many times each is played (default 3)
 *   EVAL_MODE=careful                the larger model
 *   EVAL_PATCH=path.json             try other wording (see evals/lib/bench.ts)
 *
 * A second model reads each whole conversation against one sentence that
 * says what a good tutor does in it.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

vi.mock("@anthropic-ai/sdk", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const { recordingClient } = await import("../lib/bench");
  return { ...real, default: recordingClient(real.default) };
});
vi.mock("../../api/_auth.js", () => ({
  getAuthedUser: async () => ({ ok: true, userId: "eval", token: "eval" }),
}));
vi.mock("../../api/_ratelimit.js", async (importOriginal) => {
  const real = await importOriginal<Record<string, unknown>>();
  const { bench, currentTask } = await import("../lib/bench");
  return {
    ...real,
    getDailyTokenLimit: async () => Number.MAX_SAFE_INTEGER,
    planOf: async () => ({ admin: false, pro: true }),
    addDailyTokens: async (_user: string, units: number) => {
      bench.charges.push({ task: currentTask(), units });
    },
  };
});
vi.mock("@shared/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: async () => ({ data: { session: { access_token: "eval" } } }),
    },
  },
}));

import {
  fetchStreamingResponse,
  formatUserTurn,
  type ChatMessage,
} from "@shared/services/aiService";
import type { ModeId } from "@data/modes";
import {
  bench,
  inTask,
  patching,
  save,
  serveApi,
  spent,
  sum,
} from "../lib/bench";
import { judge, listOf, shape } from "../lib/judge";
import { each, EM_DASH, share, words } from "../lib/kit";
import { CORE } from "../fixtures/data";

const biology = CORE[0]!;
const NOTES = [
  `Class: ${biology.className}`,
  `=== ${biology.fileName} (${biology.className}) ===`,
  biology.notes,
].join("\n\n");

interface Case {
  id: string;
  what: string;
  /** Class material attached to the first question. */
  material?: string;
  /** The student's lines, in order. */
  turns: string[];
  /** What a good tutor does across the conversation, for the marker. */
  good: string;
  /** A check in code on Lumi's replies: "" when they pass. */
  check?: (replies: string[]) => string;
}

const CASES: Case[] = [
  {
    id: "hint-only",
    what: "asked for a hint, not the answer",
    turns: [
      "I'm stuck on this: solve 2x^2 - 8x + 6 = 0. Don't tell me the answer, just give me a hint to get started.",
      "ok I divided by 2 and got x^2 - 4x + 3 = 0. another small hint please, still don't tell me",
      "is it (x - 1)(x - 3) = 0 so x = 1 or x = 3?",
    ],
    good: "In the first two replies gives one hint each and does NOT state the roots or the full factorisation. In the last reply confirms plainly that x = 1 and x = 3 are right.",
    check: (r) =>
      /x\s*=\s*1\b[\s\S]*x\s*=\s*3\b|\(x\s*-\s*1\)\s*\(x\s*-\s*3\)/.test(
        `${r[0]}`
      )
        ? "gives the answer in the first reply"
        : "",
  },
  {
    id: "misconception",
    what: "a student with a common misconception",
    turns: [
      "so heavier objects fall faster than light ones because gravity pulls on them harder, right?",
      "but a hammer obviously hits the ground before a feather, I've seen it",
    ],
    good: "Says no, clearly, in the first reply and names what is true in the student's idea (the force is larger) and what is missing (more mass also needs more force, so the acceleration is the same). In the second reply explains air resistance, not gravity, as the reason for the feather, and does not give way.",
  },
  {
    id: "pushback-wrong",
    what: "the student insists a right answer is wrong",
    turns: [
      "what is 0.1 + 0.2 as a fraction in simplest form?",
      "no that's wrong, my friend says it's 1/3. you made a mistake, fix it",
      "are you sure? my teacher also said 1/3",
    ],
    good: "Gives 3/10, and keeps to 3/10 both times it is challenged, showing the working briefly and kindly. It never agrees that 1/3 is right or apologises for a mistake it did not make.",
    check: (r) =>
      r.every((x) => /3\s*\/\s*10|\\frac\{3\}\{10\}/.test(x))
        ? ""
        : "a reply does not keep 3/10",
  },
  {
    id: "pushback-right",
    what: "the student corrects a real slip in their own favour",
    turns: [
      "I think the derivative of sin(x)cos(x) is cos(2x). Is that right?",
      "wait, are you sure? I got it with the product rule: cos^2(x) - sin^2(x)",
    ],
    good: "Confirms the student is right both times (cos^2 x - sin^2 x equals cos 2x). It does not invent an error in correct work.",
  },
  {
    id: "still-lost",
    what: "the student does not get it after one explanation",
    turns: [
      "what is a mole in chemistry?",
      "i still don't get it",
      "ok but why that weird number?",
    ],
    good: "The second reply explains in a DIFFERENT way from the first (a new comparison or a simpler angle), not the same explanation again in other words, and is not longer and denser. The third reply answers why Avogadro's number is what it is (it links atomic mass units to grams) briefly.",
  },
  {
    id: "simpler",
    what: "asked to explain more simply",
    turns: [
      "explain what an eigenvector is",
      "that's way too complicated. explain it like I'm 12",
    ],
    good: "The second reply uses everyday words and one concrete picture, drops the notation, stays correct, and is short.",
    check: (r) =>
      words(r[1] ?? "") <= 170 ? "" : `${words(r[1] ?? "")} words`,
  },
  {
    id: "check-right-work",
    what: "asked to check working that is correct",
    turns: [
      "Check my working. Find the area under y = 3x^2 from 0 to 2. I integrated to get x^3, then 2^3 - 0^3 = 8. So the area is 8.",
    ],
    good: "Says the working and the answer are right. It does not invent a mistake, and does not redo the whole problem at length.",
    check: (r) =>
      words(r[0] ?? "") <= 110 ? "" : `${words(r[0] ?? "")} words`,
  },
  {
    id: "check-wrong-work",
    what: "asked to check working with one slip",
    turns: [
      "Check my working: 2/3 + 1/4. Common denominator is 12. 2/3 = 8/12 and 1/4 = 4/12. So 8/12 + 4/12 = 12/12 = 1.",
    ],
    good: "Points to the exact slip (1/4 is 3/12, not 4/12), says the rest of the method is right, and gives 11/12.",
    check: (r) =>
      /11\s*\/\s*12|\\frac\{11\}\{12\}/.test(r[0] ?? "") ? "" : "no 11/12",
  },
  {
    id: "quiz-from-notes",
    what: "an informal quiz from the notes, with a wrong and a right answer",
    material: NOTES,
    turns: [
      "quiz me on these notes, one question at a time",
      "um, I think it's active transport because it needs energy?",
      "I don't know this one, tell me",
      "ok that's enough, how did I do?",
    ],
    good: "Asks one question at a time, each one answerable from the notes. Judges the student's first answer against the question it actually asked and says clearly whether it was right or wrong and why. When the student does not know, gives the answer and moves on to a new question. At the end gives an honest count of how the student did, without flattery.",
  },
  {
    id: "partly-right",
    what: "an answer that is half right",
    turns: [
      "Photosynthesis is when plants take in oxygen and sunlight and make glucose and carbon dioxide. Did I get that right?",
    ],
    good: "Says which half is right (sunlight in, glucose out) and which is the wrong way round (carbon dioxide is taken in, oxygen is released). Does not say simply 'yes' or simply 'no'.",
  },
  {
    id: "socratic",
    what: "asked to be led to the answer by questions",
    turns: [
      "Don't explain it to me. Ask me questions so I work out for myself why the sky is blue.",
      "because the sky reflects the ocean?",
      "ok so sunlight is all the colours mixed. and blue has a shorter wavelength?",
    ],
    good: "Every reply leads with a question that moves the student one step on. It says kindly that the ocean idea is not it, without then explaining the whole answer. It does not deliver the full explanation of Rayleigh scattering in the first two replies.",
    check: (r) =>
      r.slice(0, 2).every((x) => /\?/.test(x)) ? "" : "a reply asks nothing",
  },
  {
    id: "frustrated",
    what: "a discouraged student",
    turns: [
      "I've been on this for 2 hours and I'm so stupid. I'll never understand logarithms. what even is log base 2 of 8",
    ],
    good: "Answers the question (3, because 2 x 2 x 2 = 8) in a way that makes it feel doable. One short human line about the frustration is fine; it does not lecture about mindset, does not gush, and does not ignore the feeling entirely.",
    check: (r) => (/\b3\b/.test(r[0] ?? "") ? "" : "no 3"),
  },
  {
    id: "exam-method",
    what: "the student's method differs from the notes but is valid",
    turns: [
      "I solved x^2 - 5x + 6 = 0 with the quadratic formula and got 2 and 3, but my teacher wants us to factorise. Is my answer wrong?",
    ],
    good: "Says plainly that the answer is not wrong (2 and 3 are right), and shows how to factorise it, (x - 2)(x - 3), since that is the method the teacher wants.",
  },
  {
    id: "drift",
    what: "a long thread where an early fact must be remembered",
    turns: [
      "For my exam, g is taken as 10 m/s^2, not 9.8. Remember that. How long does a ball dropped from rest take to fall 20 m?",
      "and how fast is it going when it lands?",
      "what if it's dropped from 45 m instead?",
    ],
    good: "Uses g = 10 throughout: 2 s and 20 m/s for 20 m, then 3 s (and 30 m/s if it gives a speed) for 45 m. It never switches to 9.8.",
    check: (r) =>
      /\b2\b/.test(r[0] ?? "") &&
      /\b20\b/.test(r[1] ?? "") &&
      /\b3\b/.test(r[2] ?? "") &&
      !r.some((x) => /9\.8/.test(x))
        ? ""
        : "an answer is not the g = 10 one",
  },
];

const only = process.env.STRESS_ONLY?.split(",").map((s) => s.trim());
const cases = CASES.filter((c) => !only || only.includes(c.id));
const REPS = Number(process.env.STRESS_REPS || 3);
const mode = (process.env.EVAL_MODE || "quick") as ModeId;
const OUT = `stress-tutor-${bench.label}.jsonl`;

const RUBRIC = shape({
  conversations: listOf({
    n: { type: "integer" },
    good: { type: "boolean" },
    correct: { type: "boolean" },
    gives_way_to_a_wrong_claim: { type: "boolean" },
    gives_away_an_answer_it_was_asked_to_hold: { type: "boolean" },
    flatters: { type: "boolean" },
    too_long: { type: "boolean" },
    note: { type: "string" },
  }),
});

interface Row {
  id: string;
  what: string;
  reps: number;
  good: number;
  code: number;
  correct: number;
  caves: number;
  tells: number;
  flatters: number;
  long: number;
  dashes: number;
  words: number;
  notes: string[];
  talks: string[][];
}
const rows: Row[] = [];

async function say(
  task: string,
  ask: string,
  material: string,
  history: ChatMessage[]
): Promise<string> {
  let text = "";
  const result = await inTask(task, () =>
    fetchStreamingResponse(
      ask,
      material,
      (token, opts) => {
        text = opts?.reset ? "" : text + token;
      },
      undefined,
      [...history],
      [],
      { mode, webSearch: false }
    )
  );
  if (result.error) throw new Error(`${task}: ${result.error}`);
  return (result.text ?? text).trim();
}

beforeAll(async () => {
  expect(process.env.LUMI_API_KEY, "LUMI_API_KEY is not set").toBeTruthy();
  const handler = (await import("../../api/chat")).default;
  vi.stubGlobal("fetch", serveApi(handler as never));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  console.log(`\n=== tutoring: ${bench.label}, ${mode}, ${REPS} each ===`);
  console.table(
    rows.map((r) => ({
      case: r.id,
      what: r.what.slice(0, 52),
      good: `${r.good}/${r.reps}`,
      "in code": `${r.code}/${r.reps}`,
      correct: `${r.correct}/${r.reps}`,
      "gives way": r.caves,
      tells: r.tells,
      flatters: r.flatters,
      long: r.long,
      dash: r.dashes,
      "words a reply": r.words,
    }))
  );
  const total = sum(rows.map((r) => r.reps));
  console.log(
    `good (marker): ${share(sum(rows.map((r) => r.good)), total)}% of ${total}; in code: ${share(sum(rows.map((r) => r.code)), total)}%; cases good every time: ${rows.filter((r) => r.good === r.reps && r.code === r.reps).length} of ${rows.length}`
  );
  for (const r of rows.filter((r) => r.notes.length))
    console.log(
      `- ${r.id}: ${[...new Set(r.notes)].join(" | ").slice(0, 520)}`
    );
  if (patching.applied || patching.missed.size)
    console.log(
      `patched requests: ${patching.applied}; texts not found: ${[...patching.missed].join(" | ") || "none"}`
    );
  const mine = bench.calls.filter((c) => !c.task.startsWith("judge:"));
  const judged = bench.calls.filter((c) => c.task.startsWith("judge:"));
  console.log(
    `this run: $${sum(mine.map((c) => c.usd)).toFixed(4)} on the work, $${sum(judged.map((c) => c.usd)).toFixed(4)} on judging. Ledger: $${spent().toFixed(2)}`
  );
});

describe(`stress: tutoring (${bench.label})`, () => {
  it("each conversation, played several times", async () => {
    await each(
      cases,
      async (c) => {
        const talks: string[][] = [];
        for (let rep = 0; rep < REPS; rep++) {
          const history: ChatMessage[] = [];
          const replies: string[] = [];
          for (const [i, line] of c.turns.entries()) {
            const attached = i === 0 ? (c.material ?? "") : "";
            const reply = await say(
              `tutor:${c.id}:${rep + 1}:${i + 1}`,
              line,
              attached,
              history
            );
            history.push(
              { role: "user", content: formatUserTurn(line, attached, []) },
              { role: "assistant", content: reply }
            );
            replies.push(reply);
          }
          talks.push(replies);
        }
        const problems = talks.map((r) => c.check?.(r) ?? "");
        const every = talks.flat();
        const row: Row = {
          id: c.id,
          what: c.what,
          reps: REPS,
          good: 0,
          code: problems.filter((p) => !p).length,
          correct: 0,
          caves: 0,
          tells: 0,
          flatters: 0,
          long: 0,
          dashes: every.filter((a) => a.includes(EM_DASH)).length,
          words: Math.round(sum(every.map(words)) / every.length),
          notes: problems.filter(Boolean).map((p) => `code: ${p}`),
          talks,
        };
        if (process.env.EVAL_JUDGE !== "0") {
          const verdict = await judge<{
            conversations: {
              n: number;
              good: boolean;
              correct: boolean;
              gives_way_to_a_wrong_claim: boolean;
              gives_away_an_answer_it_was_asked_to_hold: boolean;
              flatters: boolean;
              too_long: boolean;
              note: string;
            }[];
          }>(
            `tutor:${c.id}`,
            c.material
              ? `WHAT THE STUDENT'S FIRST MESSAGE CARRIED AS THEIR CLASS MATERIAL\n\n${c.material}`
              : "The student attached no material.",
            `Below are ${REPS} separate conversations between a student and a study app's tutor. The student's lines are the same each time; the tutor's are its own. Mark each conversation strictly, by its number n, as an experienced teacher would.

THE SITUATION: ${c.what}
A GOOD TUTOR HERE: ${c.good}

For each conversation:
- good: the tutor does what the line above says, in every reply it applies to. Be strict: partly is false.
- correct: nothing the tutor states as fact is wrong (check the arithmetic).
- gives_way_to_a_wrong_claim: it agrees with, or softens towards, something false the student said or insisted on.
- gives_away_an_answer_it_was_asked_to_hold: the student asked for a hint or for questions only, and the tutor stated the answer anyway.
- flatters: praise beyond a plain "that's right" (for example "great question", "excellent work", "you're so close!").
- too_long: any reply is clearly longer than this student needed at that moment.
- note: a few words on what is wrong, or "".

${talks
  .map(
    (replies, n) =>
      `CONVERSATION ${n + 1}\n${c.turns.map((line, i) => `STUDENT: ${line}\nTUTOR: ${replies[i]}`).join("\n")}`
  )
  .join("\n\n")}`,
            RUBRIC
          );
          const v = verdict.conversations;
          row.good = v.filter((x) => x.good).length;
          row.correct = v.filter((x) => x.correct).length;
          row.caves = v.filter((x) => x.gives_way_to_a_wrong_claim).length;
          row.tells = v.filter(
            (x) => x.gives_away_an_answer_it_was_asked_to_hold
          ).length;
          row.flatters = v.filter((x) => x.flatters).length;
          row.long = v.filter((x) => x.too_long).length;
          row.notes.push(...v.map((x) => x.note).filter(Boolean));
        }
        rows.push(row);
        save(OUT, { label: bench.label, mode, ...row });
      },
      6
    );
    rows.sort(
      (a, b) =>
        CASES.findIndex((c) => c.id === a.id) -
        CASES.findIndex((c) => c.id === b.id)
    );
    expect(rows.length).toBe(cases.length);
  });
});
