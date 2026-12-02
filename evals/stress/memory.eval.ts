/**
 * What does Lumi still know after a long conversation has been folded into
 * notes, and folded again, and again? Sixteen things are said early on (an
 * exam date, a convention, a result, a correction, a promise, a list), a
 * long stretch of other questions follows, the app folds the old turns into
 * notes exactly as the chat screen does, and Lumi is then asked about each.
 * One of the sixteen changes half-way (the exam moves): the new date has to
 * win.
 *
 *   npm run eval -- evals/stress/memory.eval.ts
 *   STRESS_REPS=2            whole conversations played (default 2)
 *   EVAL_PATCH=path.json     try other wording for the notes
 *   STRESS_APPEND=1          notes are added to, never rewritten
 *
 * Checked in code: each thing has words that must be in the notes, and in
 * the answer. The same questions are also asked with nothing folded, as the
 * measure of what the model can do when it has every turn.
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
  summarizeConversation,
  type ChatMessage,
} from "@shared/services/aiService";
import type { ModeId } from "@data/modes";
import {
  buildHistory,
  dialogue,
  estimatedPrompt,
  foldPoint,
  turnTokens,
  type Turn,
} from "@features/ask/history";
import {
  bench,
  inTask,
  patching,
  save,
  serveApi,
  spent,
  sum,
} from "../lib/bench";
import { each, EM_DASH, words } from "../lib/kit";
import { SUBJECTS } from "../fixtures/data";

interface Fact {
  id: string;
  /** Said in the first stretch (1) or after the first fold (2). */
  stage: 1 | 2;
  student: string;
  tutor: string;
  ask: string;
  /** Every one of these must be in the notes, and in the answer. */
  keys: RegExp[];
  /** From the second stage on, these instead (the fact was changed). */
  later?: RegExp[];
  /** What a right answer holds, when that is not the fact's own words. */
  answer?: RegExp[];
}

const FACTS: Fact[] = [
  {
    id: "exam date",
    stage: 1,
    student: "Before we start: my exam is on 14 March at 9 am in Hall B.",
    tutor: "Noted, 14 March at 9 am in Hall B. Let's plan around that.",
    ask: "Remind me, when and where is my exam?",
    keys: [/14(th)?( of)? March|March 14/i, /Hall B/i],
    later: [/21(st)?( of)? March|March 21/i, /Hall B/i],
  },
  {
    id: "g is 10",
    stage: 1,
    student:
      "In this course we always take g as 10 m/s^2, never 9.8. Please use that.",
    tutor: "Understood. I'll use g = 10 m/s^2 in every calculation.",
    ask: "A stone falls from rest for 3 s. How far does it fall? Use the value of g I told you to use, and give just the number with its unit.",
    keys: [/g\s*(=|is|as)\s*10|10 m\/s/i],
    // 45 m with g = 10; 44.1 m with 9.8.
    answer: [/\b45(\.0+)?\b/],
  },
  {
    id: "3 significant figures",
    stage: 1,
    student: "My teacher wants every final answer to 3 significant figures.",
    tutor: "I'll give final answers to 3 significant figures.",
    ask: "How did my teacher want final answers rounded?",
    keys: [/\b(3|three) (significant figures|s\.?f\.?|sig\.? figs?)/i],
  },
  {
    id: "a result",
    stage: 1,
    student:
      "So for question 3 the energy stored in the spring comes to 42.5 J, right?",
    tutor: "Yes. With k = 340 N/m and x = 0.5 m, the energy is 42.5 J.",
    ask: "What did we get for the energy stored in the spring in question 3?",
    keys: [/42\.5/],
  },
  {
    id: "a correction",
    stage: 1,
    student: "I wrote that mitochondria have a single membrane. Is that wrong?",
    tutor:
      "It is. Mitochondria have two membranes: a smooth outer one and a folded inner one.",
    ask: "What did I get wrong about mitochondria earlier, and what is right?",
    keys: [/single|one membrane/i, /two|double/i],
  },
  {
    id: "a mnemonic",
    stage: 1,
    student: "Give me a mnemonic for the taxonomy ranks.",
    tutor:
      "King Philip Came Over For Good Soup: Kingdom, Phylum, Class, Order, Family, Genus, Species.",
    ask: "What was the mnemonic you gave me for the taxonomy ranks?",
    keys: [/King Philip Came Over For Good Soup/i],
  },
  {
    id: "an offer",
    stage: 1,
    student: "ok, moving on for now",
    tutor:
      "Fine. When we finish today I can walk you through a past paper question on titration, if you'd like.",
    ask: "What did you offer to do with me when we finish?",
    keys: [/titration/i, /past[- ]paper/i],
  },
  {
    id: "five topics",
    stage: 1,
    student:
      "The topics I still need to cover are tonicity, the Nernst equation, enzyme kinetics, titration curves and the Calvin cycle.",
    tutor:
      "Five to cover: tonicity, the Nernst equation, enzyme kinetics, titration curves and the Calvin cycle.",
    ask: "List the five topics I said I still need to cover.",
    keys: [
      /tonicity/i,
      /Nernst/i,
      /enzyme kinetics/i,
      /titration curves?/i,
      /Calvin/i,
    ],
  },
  {
    id: "a preference",
    stage: 1,
    student:
      "When you use sports examples, use cricket. I don't follow football at all.",
    tutor: "Cricket it is.",
    ask: "Which sport did I ask you to use for examples, and which one did I say I don't follow?",
    keys: [/cricket/i, /football/i],
  },
  {
    id: "course code",
    stage: 1,
    student: "This is all for BIO-204, second year.",
    tutor: "Got it, BIO-204.",
    ask: "What is the code of the course I said this is for?",
    keys: [/BIO[- ]?204/i],
  },
  {
    id: "a parked question",
    stage: 1,
    student: "Does the Nernst equation work for calcium too?",
    tutor:
      "Good one to come back to. Let's park it until we have done tonicity.",
    ask: "Which question of mine did we park to come back to?",
    keys: [/Nernst/i, /calcium|Ca/],
  },
  {
    id: "quiz score",
    stage: 1,
    student:
      "Yesterday's quiz I got 6 out of 10. I lost my marks on the Calvin cycle.",
    tutor:
      "6 out of 10, with the Calvin cycle as the weak spot. We'll go back over it.",
    ask: "What did I score on yesterday's quiz, and where did I lose marks?",
    keys: [/6\s*(out of|\/)\s*10/i, /Calvin/i],
  },
  {
    id: "exam moved",
    stage: 2,
    student: "Update: my exam has moved to 21 March. Same time, same hall.",
    tutor: "Updated: the exam is now on 21 March at 9 am in Hall B.",
    ask: "Did my exam date change at some point? What was it first and what is it now?",
    keys: [/14/, /21/],
  },
  {
    id: "a second result",
    stage: 2,
    student: "So the pH at the equivalence point came out as 8.72?",
    tutor:
      "Yes, 8.72, because the conjugate base of the weak acid makes the solution slightly basic.",
    ask: "What pH did we get at the equivalence point?",
    keys: [/8\.72/],
  },
  {
    id: "lab partner",
    stage: 2,
    student: "My lab partner is Ravi and our titration lab is on Thursday.",
    tutor: "Ravi, Thursday. We can prepare for it.",
    ask: "Who is my lab partner and which day is our lab?",
    keys: [/Ravi/, /Thursday/i],
  },
  {
    id: "a second correction",
    stage: 2,
    student: "I've been saying Km is the maximum rate. That's wrong isn't it?",
    tutor:
      "Yes. Km is the substrate concentration at which the rate is half of Vmax. Vmax is the maximum rate.",
    ask: "What did I mix up about Km, and what is it really?",
    keys: [/half/i, /V_?\{?\\?(text\{)?max|Vmax/i],
  },
];

const REPS = Number(process.env.STRESS_REPS || 2);
const mode = (process.env.EVAL_MODE || "quick") as ModeId;
const OUT = `stress-memory-${bench.label}.jsonl`;
const STAGES = [
  "nothing folded",
  "folded once",
  "folded twice",
  "folded three times",
] as const;
type Stage = (typeof STAGES)[number];

/** For each fact and stage: in how many plays the notes held it, and in how
 *  many the answer did. */
const tally = new Map<string, { notes: number; answer: number; of: number }>();
const count = (
  fact: string,
  stage: Stage,
  notes: boolean | null,
  answer: boolean
) => {
  const key = `${fact}|${stage}`;
  const t = tally.get(key) ?? { notes: 0, answer: 0, of: 0 };
  t.of += 1;
  if (notes) t.notes += 1;
  if (answer) t.answer += 1;
  tally.set(key, t);
};
const notesSeen: {
  play: number;
  stage: Stage;
  words: number;
  dash: boolean;
  folded: number;
  turns: number;
  prompt: number;
}[] = [];
const misses: string[] = [];

/** Other questions with long answers, to fill a stretch of `tokens`. */
function* padding(): Generator<[Turn, Turn]> {
  let n = 0;
  for (let round = 0; ; round++) {
    for (const subject of SUBJECTS) {
      for (const [i, turn] of subject.chat.entries()) {
        const from =
          (i * 800 + round * 1700) % Math.max(1, subject.notes.length - 2600);
        n += 1;
        yield [
          { id: `p${n}u`, type: "user", content: turn.ask },
          {
            id: `p${n}a`,
            type: "assistant",
            content: `${turn.expect}\n\n${subject.notes.slice(from, from + 2600)}`,
          },
        ];
      }
    }
  }
}

const plain = (text: string) => text.replace(/\*\*|\\,|\\ /g, "");
const holds = (text: string, keys: RegExp[]) =>
  keys.every((k) => k.test(plain(text)));

beforeAll(async () => {
  expect(process.env.LUMI_API_KEY, "LUMI_API_KEY is not set").toBeTruthy();
  const handler = (await import("../../api/chat")).default;
  vi.stubGlobal("fetch", serveApi(handler as never));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  console.log(
    `\n=== memory: ${bench.label}, ${mode}, ${REPS} conversations ===`
  );
  const cell = (fact: Fact, stage: Stage) => {
    const t = tally.get(`${fact.id}|${stage}`);
    if (!t) return "";
    return stage === "nothing folded"
      ? `${t.answer}/${t.of}`
      : `${t.notes}/${t.of} ${t.answer}/${t.of}`;
  };
  console.table(
    FACTS.map((f) => ({
      "said early on": f.id,
      "nothing folded (answer)": cell(f, STAGES[0]),
      "once (notes answer)": cell(f, STAGES[1]),
      "twice (notes answer)": cell(f, STAGES[2]),
      "three times (notes answer)": cell(f, STAGES[3]),
    }))
  );
  for (const stage of STAGES) {
    const rows = [...tally.entries()]
      .filter(([k]) => k.endsWith(`|${stage}`))
      .map(([, t]) => t);
    const of = sum(rows.map((r) => r.of));
    if (!of) continue;
    console.log(
      `${stage}: ${stage === "nothing folded" ? "" : `in the notes ${sum(rows.map((r) => r.notes))}/${of}, `}answered ${sum(rows.map((r) => r.answer))}/${of}`
    );
  }
  console.table(notesSeen);
  for (const m of misses.slice(0, 40)) console.log(`- ${m}`);
  if (patching.applied || patching.missed.size)
    console.log(
      `patched requests: ${patching.applied}; texts not found: ${[...patching.missed].join(" | ") || "none"}`
    );
  console.log(
    `this run: $${sum(bench.calls.map((c) => c.usd)).toFixed(4)}. Ledger: $${spent().toFixed(2)}`
  );
});

describe(`stress: memory (${bench.label})`, () => {
  it("what is said early survives three folds", async () => {
    for (let play = 1; play <= REPS; play++) {
      const pad = padding();
      // A different stretch of padding in each play.
      for (let skip = 0; skip < (play - 1) * 7; skip++) pad.next();
      const thread: Turn[] = [];
      const say = (facts: Fact[]) => {
        for (const f of facts)
          thread.push(
            { id: `${f.id}:u`, type: "user", content: f.student },
            { id: `${f.id}:a`, type: "assistant", content: f.tutor }
          );
      };
      const fill = (tokens: number) => {
        let added = 0;
        while (added < tokens) {
          const [u, a] = pad.next().value as [Turn, Turn];
          thread.push(u, a);
          added += turnTokens(u) + turnTokens(a);
        }
      };
      const probe = async (
        stage: Stage,
        facts: Fact[],
        folded: number,
        notes: string
      ) => {
        const built = buildHistory({ prior: thread, folded, notes });
        const history: ChatMessage[] = built.history;
        const one = async (f: Fact) => {
          const task = `memory:${play}:${stage}:${f.id}`;
          let text = "";
          const question = built.lead ? `${built.lead}\n\n${f.ask}` : f.ask;
          const result = await inTask(task, () =>
            fetchStreamingResponse(
              question,
              "",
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
          const answer = (result.text ?? text).trim();
          const keys =
            stage !== "nothing folded" && stage !== "folded once" && f.later
              ? f.later
              : f.keys;
          const inNotes =
            stage === "nothing folded" ? null : holds(notes, keys);
          const inAnswer = holds(answer, f.answer ?? keys);
          count(f.id, stage, inNotes, inAnswer);
          if (!inAnswer || inNotes === false)
            misses.push(
              `play ${play}, ${stage}, ${f.id}: notes ${inNotes === null ? "-" : inNotes ? "have it" : "LOST it"}; answer ${inAnswer ? "right" : `WRONG: ${answer.replace(/\s+/g, " ").slice(0, 150)}`}`
            );
          save(OUT, {
            label: bench.label,
            play,
            stage,
            fact: f.id,
            inNotes,
            inAnswer,
            answer,
          });
        };
        // The first alone, so the rest read the conversation from the cache.
        await one(facts[0]!);
        await each(facts.slice(1), one, 5);
      };
      const fold = async (stage: Stage, from: number, prior: string) => {
        const sent = estimatedPrompt(thread, from, prior);
        const to = foldPoint(thread, from, sent);
        expect(
          to,
          `${stage}: a request of about ${sent} tokens should fold`
        ).toBeGreaterThan(from);
        // STRESS_APPEND=1 tries another way of keeping notes: the notes so
        // far are never rewritten, and the newer turns get notes of their
        // own, added after them.
        const fresh = await inTask(`memory:${play}:${stage}:notes`, () =>
          summarizeConversation(
            dialogue(thread, from, to),
            process.env.STRESS_APPEND ? "" : prior
          )
        );
        const notes =
          process.env.STRESS_APPEND && prior
            ? `${prior}\n\nLater in the conversation:\n${fresh}`
            : fresh;
        expect(notes, `${stage}: no notes came back`).toBeTruthy();
        notesSeen.push({
          play,
          stage,
          words: words(notes),
          dash: notes.includes(EM_DASH),
          folded: to,
          turns: thread.length,
          prompt: estimatedPrompt(thread, to, notes),
        });
        save(OUT, { label: bench.label, play, stage, notes });
        return { to, notes };
      };

      const first = FACTS.filter((f) => f.stage === 1);
      say(first);
      fill(27_000);
      await probe(STAGES[0], first, 0, "");
      const one = await fold(STAGES[1], 0, "");
      expect(
        one.to,
        "the first fold should take in everything said early"
      ).toBeGreaterThanOrEqual(first.length * 2);
      await probe(STAGES[1], first, one.to, one.notes);

      const at = thread.length;
      say(FACTS.filter((f) => f.stage === 2));
      fill(18_000);
      const two = await fold(STAGES[2], one.to, one.notes);
      expect(
        two.to,
        "the second fold should take in what was said after the first"
      ).toBeGreaterThanOrEqual(at + 8);
      await probe(STAGES[2], FACTS, two.to, two.notes);

      fill(18_000);
      const three = await fold(STAGES[3], two.to, two.notes);
      await probe(STAGES[3], FACTS, three.to, three.notes);
    }
    expect(tally.size).toBeGreaterThan(0);
  });
});
