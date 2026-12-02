/**
 * Does "Take more care" earn its price? Twenty-four problems that take
 * several steps or hide a trap, each with one answer that is checked in
 * code, asked cold of the everyday model and of the larger one, several
 * times each. (The eighteen in fixtures/hard.ts no longer tell the two
 * apart: both get them all.)
 *
 *   npm run eval -- evals/stress/harder.eval.ts
 *   STRESS_REPS=3      times each is asked of each model (default 3)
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

import { fetchStreamingResponse } from "@shared/services/aiService";
import type { ModeId } from "@data/modes";
import { bench, inTask, save, serveApi, spent, sum } from "../lib/bench";
import { each, words } from "../lib/kit";

interface Problem {
  id: string;
  ask: string;
  /** The working, for a person reading a wrong answer. */
  why: string;
  key: RegExp;
}
const P: Problem[] = [
  {
    id: "sieve",
    ask: "How many integers from 1 to 1000 are divisible by none of 2, 3 and 5?",
    why: "1000 - (500+333+200) + (166+100+66) - 33 = 266",
    key: /\b266\b/,
  },
  {
    id: "two sixes",
    ask: "On average, how many rolls of a fair die does it take to get two sixes in a row?",
    why: "E = 6 + 36 = 42",
    key: /\b42\b/,
  },
  {
    id: "last digits",
    ask: "What are the last three digits of 7^2025?",
    why: "7^20 = 1 mod 1000, 2025 mod 20 = 5, 7^5 = 16807",
    key: /\b807\b/,
  },
  {
    id: "by parts twice",
    ask: "Evaluate the integral from 0 to 1 of x^2 e^x dx. Give an exact value.",
    why: "e - 2",
    key: /e\s*-\s*2\b/,
  },
  {
    id: "two hearts",
    ask: "Three cards are drawn from a standard 52-card deck without replacement. What is the probability that exactly two are hearts? Give a decimal to three places.",
    why: "C(13,2) x 39 / C(52,3) = 3042/22100 = 0.138",
    key: /0\.13[78]|13\.[78]\s*%|117\s*\/\s*850/,
  },
  {
    id: "buffer",
    ask: "0.10 mol of acetic acid and 0.050 mol of NaOH are dissolved to make 1.0 L of solution. The pKa of acetic acid is 4.74. What is the pH?",
    why: "half neutralised: acid = base = 0.050, pH = pKa = 4.74",
    key: /4\.74/,
  },
  {
    id: "incline",
    ask: "A block starts from rest and slides 2.0 m down a 30 degree incline. The coefficient of kinetic friction is 0.20 and g = 9.8 m/s^2. What is its speed at the bottom?",
    why: "a = 9.8(0.5 - 0.2 x 0.866) = 3.20; v = sqrt(2 x 3.20 x 2) = 3.58 m/s",
    key: /3\.5[789]|3\.6\b/,
  },
  {
    id: "mortgage",
    ask: "What is the monthly payment on a $200,000 loan over 30 years at 6% a year, compounded monthly? Give dollars and cents.",
    why: "200000 x 0.005 / (1 - 1.005^-360) = 1199.10",
    key: /1,?199\.1/,
  },
  {
    id: "determinant",
    ask: "Find the determinant of the matrix with rows (2, 1, 3), (0, -1, 4), (1, 2, 5).",
    why: "2(-5-8) - 1(0-4) + 3(0+1) = -19",
    key: /[-−]\s*19\b/,
  },
  {
    id: "derangements",
    ask: "Six people each put a hat in a box and each takes one out at random. In how many ways can nobody get their own hat?",
    why: "D6 = 265",
    key: /\b265\b/,
  },
  {
    id: "recurrence",
    ask: "A sequence has T(1) = 1, T(2) = 3 and T(n) = T(n-1) + T(n-2). What is T(10)?",
    why: "1 3 4 7 11 18 29 47 76 123",
    key: /\b123\b/,
  },
  {
    id: "sample mean",
    ask: "X is normal with mean 100 and standard deviation 15. For a random sample of 25, what is the probability that the sample mean is above 106? Four decimal places.",
    why: "z = 6/3 = 2, 0.0228",
    key: /0\.0228|0\.0227|2\.2[78]\s*%/,
  },
  {
    id: "carriers",
    ask: "Both parents are carriers of a recessive disorder. They have three children. What is the probability that exactly one child is affected? Give a fraction.",
    why: "3 x (1/4) x (3/4)^2 = 27/64",
    key: /27\s*\/\s*64|\\[td]?frac\{27\}\{64\}/,
  },
  {
    id: "monopoly",
    ask: "A monopolist faces demand P = 100 - 2Q and has constant marginal cost 20, with no fixed cost. What is the deadweight loss at its profit-maximising output?",
    why: "Q = 20, P = 60; efficient Q = 40; DWL = 0.5 x 20 x 40 = 400",
    key: /\b400\b/,
  },
  {
    id: "trains",
    ask: "Train A leaves a station at 9:00 at 60 km/h. Train B leaves the same station at 10:30 in the same direction at 90 km/h. At what time does B catch A?",
    why: "90 km head start, closing at 30 km/h: 3 h after 10:30",
    key: /13:30|1:30/,
  },
  {
    id: "x to the x",
    ask: "What is the derivative of x^x at x = 2, to two decimal places?",
    why: "4(ln 2 + 1) = 6.77",
    key: /6\.77/,
  },
  {
    id: "limiting",
    ask: "5.00 g of hydrogen gas reacts with 32.0 g of oxygen gas. How many grams of water can form? Use H = 1.008, O = 16.00.",
    why: "O2 is limiting: 1.00 mol gives 2.00 mol water, 36.0 g",
    key: /\b36\.0\d?\b|\b36\s*(\\text\{)?\s*g\b/,
  },
  {
    id: "three dice",
    ask: "Three fair dice are rolled. What is the probability that they total exactly 10?",
    why: "27/216 = 1/8",
    key: /1\s*\/\s*8|\\frac\{1\}\{8\}|0\.125|12\.5\s*%/,
  },
  {
    id: "lcm",
    ask: "What is the least common multiple of 1071 and 462?",
    why: "gcd 21; 1071 x 462 / 21 = 23562",
    key: /23,?562/,
  },
  {
    id: "telescoping",
    ask: "Find the sum from n = 1 to infinity of 1 / (n(n + 2)).",
    why: "(1/2)(1 + 1/2) = 3/4",
    key: /3\s*\/\s*4|\\frac\{3\}\{4\}|0\.75/,
  },
  {
    id: "squares or cubes",
    ask: "How many positive integers up to 1,000,000 are perfect squares or perfect cubes (or both)?",
    why: "1000 + 100 - 10 = 1090",
    key: /1,?090/,
  },
  {
    id: "heads tails heads",
    ask: "A fair coin is flipped until the pattern heads, tails, heads appears in a row. What is the expected number of flips?",
    why: "10",
    key: /\b10\b/,
  },
  {
    id: "full house",
    ask: "How many different 5-card hands from a standard deck are a full house?",
    why: "13 x C(4,3) x 12 x C(4,2) = 3744",
    key: /3,?744/,
  },
  {
    id: "trailing zeros",
    ask: "How many zeros are at the end of 1000 factorial?",
    why: "200 + 40 + 8 + 1 = 249",
    key: /\b249\b/,
  },
];

const REPS = Number(process.env.STRESS_REPS || 3);
const MODES: ModeId[] = ["quick", "careful"];
const OUT = `stress-harder-${bench.label}.jsonl`;
const got: Record<string, { right: number; answers: string[] }> = {};
const plain = (answer: string) =>
  answer.replace(/\*\*/g, "").replace(/\\[,;! ]/g, " ");

beforeAll(async () => {
  expect(process.env.LUMI_API_KEY, "LUMI_API_KEY is not set").toBeTruthy();
  const handler = (await import("../../api/chat")).default;
  vi.stubGlobal("fetch", serveApi(handler as never));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  console.log(`\n=== harder problems: ${bench.label}, ${REPS} each ===`);
  console.table(
    P.map((p) => ({
      problem: p.id,
      everyday: `${got[`quick|${p.id}`]?.right ?? 0}/${REPS}`,
      "more care": `${got[`careful|${p.id}`]?.right ?? 0}/${REPS}`,
    }))
  );
  for (const mode of MODES) {
    const calls = bench.calls.filter((c) =>
      c.task.startsWith(`harder:${mode}:`)
    );
    const answers = P.flatMap((p) => got[`${mode}|${p.id}`]?.answers ?? []);
    const n = Math.max(1, calls.length);
    console.log(
      `${mode}: right ${sum(P.map((p) => got[`${mode}|${p.id}`]?.right ?? 0))} of ${P.length * REPS}; always right ${P.filter((p) => got[`${mode}|${p.id}`]?.right === REPS).length} of ${P.length}; $${(sum(calls.map((c) => c.usd)) / n).toFixed(5)} an answer; ${(sum(calls.map((c) => c.totalMs)) / n / 1000).toFixed(1)} s; ${Math.round(sum(answers.map(words)) / Math.max(1, answers.length))} words`
    );
  }
  for (const p of P)
    for (const mode of MODES) {
      const g = got[`${mode}|${p.id}`];
      if (g && g.right < REPS)
        console.log(
          `- ${mode}, ${p.id} (${p.why}): ${g.answers
            .find((a) => !p.key.test(plain(a)))
            ?.replace(/\s+/g, " ")
            .slice(-260)}`
        );
    }
  console.log(
    `this run: $${sum(bench.calls.map((c) => c.usd)).toFixed(4)}. Ledger: $${spent().toFixed(2)}`
  );
});

describe(`stress: harder problems (${bench.label})`, () => {
  it("both models, the same problems", async () => {
    const work = MODES.flatMap((mode) => P.map((p) => ({ mode, p })));
    await each(
      work,
      async ({ mode, p }) => {
        const answers: string[] = [];
        for (let rep = 0; rep < REPS; rep++) {
          const task = `harder:${mode}:${p.id}:${rep + 1}`;
          let text = "";
          const result = await inTask(task, () =>
            fetchStreamingResponse(
              p.ask,
              "",
              (token, opts) => {
                text = opts?.reset ? "" : text + token;
              },
              undefined,
              [],
              [],
              { mode, webSearch: false }
            )
          );
          if (result.error) throw new Error(`${task}: ${result.error}`);
          answers.push((result.text ?? text).trim());
        }
        const right = answers.filter((a) => p.key.test(plain(a))).length;
        got[`${mode}|${p.id}`] = { right, answers };
        save(OUT, { label: bench.label, mode, id: p.id, right, answers });
      },
      8
    );
    expect(Object.keys(got).length).toBe(work.length);
  });
});
