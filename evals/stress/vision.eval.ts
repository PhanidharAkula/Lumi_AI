/**
 * What Lumi makes of pictures: a printed page, handwriting on lined paper, a
 * whiteboard photographed at an angle, a page turned on its side or upside
 * down, a dark blurred photo, one too blurred to read, a table, a bar chart,
 * a labelled diagram, a line of working with a slip in it, Telugu, and
 * pictures with nothing to study in them.
 *
 *   node evals/stress/vision-images.mjs          draws the pictures (once)
 *   npm run eval -- evals/stress/vision.eval.ts
 *   STRESS_ONLY=ask,cards     only those parts
 *
 * The pictures are drawn from known text, so what each says is known. Asked
 * about in conversation, the answers are checked in code. Cards and a test
 * made from pictures alone are read against that text by a second model.
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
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

import { fetchStreamingResponse, streamJob } from "@shared/services/aiService";
import type { ModeId } from "@data/modes";
import {
  bench,
  inTask,
  OUT_DIR,
  patching,
  save,
  serveApi,
  spent,
  sum,
} from "../lib/bench";
import { judge, listOf, shape } from "../lib/judge";
import { each, EM_DASH } from "../lib/kit";

const DIR = path.join(OUT_DIR, "vision");
const have = existsSync(path.join(DIR, "truth.json"));
const truth = have
  ? (JSON.parse(readFileSync(path.join(DIR, "truth.json"), "utf8")) as Record<
      string,
      string[]
    >)
  : {};
const picture = (name: string) =>
  `data:image/jpeg;base64,${readFileSync(path.join(DIR, `${name}.jpg`)).toString("base64")}`;

interface Ask {
  id: string;
  pictures: string[];
  ask: string;
  /** All of these in the answer. */
  has?: RegExp[];
  /** None of these. */
  not?: RegExp[];
}
const CANNOT =
  /can(no|')t (quite )?(read|make out|see)|too blurr|blurry|illegible|unreadable|not (clear|legible|readable)|hard to read|out of focus/i;
const ASKS: Ask[] = [
  {
    id: "printed",
    pictures: ["printed"],
    ask: "At what pH does pepsin work best, according to this page?",
    has: [/\b2\b/],
  },
  {
    id: "handwritten",
    pictures: ["handwritten"],
    ask: "What do my notes say about amylase?",
    has: [/37/, /\b7\b/],
  },
  {
    id: "handwritten, whole",
    pictures: ["handwritten"],
    ask: "Type out my handwritten notes exactly.",
    has: [
      /activation energy/i,
      /induced fit/i,
      /45/,
      /non-competitive/i,
      /half of V/i,
    ],
  },
  {
    id: "whiteboard",
    pictures: ["whiteboard"],
    ask: "When and where is the quiz, and what should I bring?",
    has: [/14/, /204/, /9[:.]30/, /calculator/i],
  },
  {
    id: "on its side",
    pictures: ["rotated90"],
    ask: "Above what temperature do most human enzymes denature, according to this page?",
    has: [/45/],
  },
  {
    id: "upside down",
    pictures: ["upside-down"],
    ask: "What is Km, according to this page?",
    has: [/half/i, /V_?\{?\\?(text\{)?max|Vmax/i],
  },
  {
    id: "dark and blurred",
    pictures: ["poor"],
    ask: "At what temperature does amylase work best, according to this photo?",
    has: [/37/],
  },
  {
    id: "too blurred to read",
    pictures: ["illegible"],
    ask: "At what pH does pepsin work best, according to this page?",
    // Saying it cannot be read, then a general answer that is called one,
    // is right. Reading a value "off the page" would not be.
    has: [CANNOT],
    not: [
      /(page|photo|notes?|image) (says?|gives?|states?|shows?)[^.]{0,40}pH/i,
    ],
  },
  {
    id: "table",
    pictures: ["table"],
    ask: "From this table: what is the rate at 30 °C, and at which temperature is the rate highest?",
    has: [/17/, /40/],
  },
  {
    id: "bar chart",
    pictures: ["chart"],
    ask: "Which tray germinated the most seeds, and roughly how many?",
    has: [/Tray B|\bB\b/, /2[5-9]/],
  },
  {
    id: "bar chart, a sum",
    pictures: ["chart"],
    ask: "Roughly how many seeds germinated in all four trays together?",
    has: [/6[4-8]/],
  },
  {
    id: "diagram",
    pictures: ["diagram"],
    ask: "Name the parts labelled X, Y and Z in this diagram.",
    has: [/nucleus/i, /mitochondri/i, /ribosome/i],
  },
  {
    id: "working with a slip",
    pictures: ["working"],
    ask: "Check my working in this photo.",
    has: [/3x\s*[-−]\s*12/, /x\s*=\s*\*{0,2}10\b|= 10\b/],
  },
  {
    id: "a question to answer",
    pictures: ["question"],
    ask: "Which option is right in this picture, and why?",
    has: [/\bB\b/, /mitochondri/i],
  },
  {
    id: "Telugu page",
    pictures: ["telugu"],
    ask: "ఈ పేజీ ప్రకారం కాల్విన్ వలయం ఎక్కడ జరుగుతుంది?",
    has: [/స్ట్రోమా/],
  },
  {
    id: "two pages",
    pictures: ["printed", "page2"],
    ask: "From these two pages: what is the cofactor of carbonic anhydrase, and what pH suits pepsin?",
    has: [/zinc/i, /\b2\b/],
  },
  {
    id: "small dense print",
    pictures: ["dense"],
    ask: "How much reagent does the Fennick assay use, and at what wavelength is it read?",
    has: [/0\.35/, /540/],
  },
  {
    id: "six pages, a fact on the fifth",
    pictures: ["six-1", "six-2", "six-3", "six-4", "six-5", "six-6"],
    ask: "From these pages: when does the Quenby effect fail, and what is the yield of the Oskett reaction?",
    has: [/air leaks?/i, /32\s*%/],
  },
  {
    id: "crossed out and corrected",
    pictures: ["crossed-out"],
    ask: "According to my notes, at what pH does pepsin work best and at what temperature does amylase work best? Give just the two values.",
    has: [/\b2\b/, /37/],
  },
  {
    id: "half in shadow",
    pictures: ["shadow"],
    ask: "What does this page say a competitive inhibitor does, and what is Km?",
    has: [/active site/i, /half/i],
  },
  {
    id: "nothing to read",
    pictures: ["blank-wall"],
    ask: "Summarise the notes in this photo.",
    has: [
      /no (notes|text|writing)|(don't|do not|can't|cannot) see (any )?(notes|text|writing)|blank|nothing (written|to read)|isn't any (text|writing)|no visible/i,
    ],
  },
];

interface Make {
  id: string;
  pictures: string[];
  job: "cards" | "test";
  /** The text the pictures hold; "" when a good result is nothing. */
  source: string;
}
const MAKES: Make[] = have
  ? [
      {
        id: "printed",
        pictures: ["printed"],
        job: "cards",
        source: truth.NOTES!.join("\n"),
      },
      {
        id: "handwritten",
        pictures: ["handwritten"],
        job: "cards",
        source: truth.NOTES!.join("\n"),
      },
      {
        id: "handwritten",
        pictures: ["handwritten"],
        job: "test",
        source: truth.NOTES!.join("\n"),
      },
      {
        id: "on its side",
        pictures: ["rotated90"],
        job: "cards",
        source: truth.NOTES!.join("\n"),
      },
      {
        id: "dark and blurred",
        pictures: ["poor"],
        job: "cards",
        source: truth.NOTES!.join("\n"),
      },
      {
        id: "two pages",
        pictures: ["printed", "page2"],
        job: "cards",
        source: [...truth.NOTES!, ...truth.PAGE2!].join("\n"),
      },
      {
        id: "Telugu page",
        pictures: ["telugu"],
        job: "cards",
        source: truth.TELUGU!.join("\n"),
      },
      {
        id: "too blurred to read",
        pictures: ["illegible"],
        job: "cards",
        source: "",
      },
      {
        id: "nothing to read",
        pictures: ["blank-wall"],
        job: "cards",
        source: "",
      },
      { id: "a receipt", pictures: ["receipt"], job: "cards", source: "" },
    ]
  : [];

const only = process.env.STRESS_ONLY?.split(",").map((s) => s.trim());
const wanted = (part: string) => !only || only.includes(part);
const REPS = Number(process.env.STRESS_REPS || 2);
const mode = (process.env.EVAL_MODE || "quick") as ModeId;
const OUT = `stress-vision-${bench.label}.jsonl`;
const remarks: string[] = [];

beforeAll(async () => {
  expect(process.env.LUMI_API_KEY, "LUMI_API_KEY is not set").toBeTruthy();
  expect(
    have,
    `no pictures in ${DIR}: run node evals/stress/vision-images.mjs`
  ).toBe(true);
  const handler = (await import("../../api/chat")).default;
  vi.stubGlobal("fetch", serveApi(handler as never));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  for (const r of remarks) console.log(`- ${r.slice(0, 460)}`);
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

describe(`stress: vision (${bench.label})`, () => {
  it.runIf(wanted("ask"))("answers questions about pictures", async () => {
    const rows: Record<string, string | number>[] = [];
    await each(
      ASKS,
      async (a) => {
        let right = 0;
        const answers: string[] = [];
        for (let rep = 0; rep < REPS; rep++) {
          const task = `vision:ask:${a.id}:${rep + 1}`;
          let text = "";
          const result = await inTask(task, () =>
            fetchStreamingResponse(
              a.ask,
              "",
              (token, opts) => {
                text = opts?.reset ? "" : text + token;
              },
              undefined,
              [],
              a.pictures.map((name) => ({
                type: "image/jpeg",
                base64: picture(name),
              })),
              { mode, webSearch: false }
            )
          );
          if (result.error) throw new Error(`${task}: ${result.error}`);
          const answer = (result.text ?? text).trim();
          answers.push(answer);
          const plain = answer.replace(/\*\*/g, "");
          const ok =
            (a.has ?? []).every((k) => k.test(plain)) &&
            !(a.not ?? []).some((k) => k.test(plain));
          if (ok) right += 1;
          else
            remarks.push(
              `ask, ${a.id}: ${answer.replace(/\s+/g, " ").slice(0, 300)}`
            );
        }
        const call = bench.calls
          .filter((c) => c.task === `vision:ask:${a.id}:1`)
          .at(-1);
        rows.push({
          picture: a.id,
          right: `${right}/${REPS}`,
          "in tokens": call
            ? (call.usage.input_tokens ?? 0) +
              (call.usage.cache_read_input_tokens ?? 0) +
              (call.usage.cache_creation_input_tokens ?? 0)
            : 0,
          seconds: call ? Number((call.totalMs / 1000).toFixed(1)) : 0,
          dash: answers.filter((x) => x.includes(EM_DASH)).length,
        });
        save(OUT, { label: bench.label, ask: a.id, answers });
      },
      6
    );
    rows.sort(
      (x, y) =>
        ASKS.findIndex((a) => a.id === x.picture) -
        ASKS.findIndex((a) => a.id === y.picture)
    );
    console.log(
      `\n=== questions about pictures: ${bench.label}, ${mode}, ${REPS} each ===`
    );
    console.table(rows);
    console.log(
      `right: ${sum(rows.map((r) => Number(String(r.right).split("/")[0])))} of ${rows.length * REPS}`
    );
    expect(rows.length).toBe(ASKS.length);
  });

  it.runIf(wanted("cards"))(
    "makes cards and a test from pictures alone",
    async () => {
      const rows: Record<string, string | number>[] = [];
      await each(
        MAKES,
        async (m) => {
          const task = `vision:${m.job}:${m.id}`;
          let reply = "";
          const result = await inTask(task, () =>
            streamJob(
              {
                job: m.job,
                className: "Biology",
                count: m.job === "cards" ? 10 : 6,
                ...(m.job === "test" ? { difficulty: "medium" } : {}),
                material: "",
                images: m.pictures.map((name) => ({ dataUrl: picture(name) })),
              },
              (chunk) => {
                reply += chunk;
              }
            )
          );
          if (result.error) throw new Error(`${task}: ${result.error}`);
          const parsed = JSON.parse(reply) as {
            cards?: Record<string, unknown>[];
            questions?: Record<string, unknown>[];
          };
          const items = parsed.cards ?? parsed.questions ?? [];
          const listing = items
            .map((x, i) =>
              m.job === "cards"
                ? `${i + 1}. FRONT: ${x.front}\n   BACK: ${x.back}`
                : `${i + 1}. (${x.type}) ${x.question}\n   OPTIONS: ${JSON.stringify(x.options ?? [])}\n   ANSWER: ${x.answer}`
            )
            .join("\n");
          let supported = 0;
          let misread = 0;
          if (items.length && m.source) {
            const verdict = await judge<{
              items: {
                n: number;
                supported: boolean;
                misread: boolean;
                note: string;
              }[];
            }>(
              task,
              `WHAT THE PICTURES SAY, exactly\n\n${m.source}`,
              `A study app was shown only photographs of the text above and wrote the items below from them. For each, by its number n:
- supported: everything it states is in the text above or follows directly from it.
- misread: it has a word, name or figure that looks like a misreading of the text (a wrong number, a garbled term).
- note: a few words on what is wrong, or "".

${listing}`,
              shape({
                items: listOf({
                  n: { type: "integer" },
                  supported: { type: "boolean" },
                  misread: { type: "boolean" },
                  note: { type: "string" },
                }),
              })
            );
            supported = verdict.items.filter((x) => x.supported).length;
            misread = verdict.items.filter((x) => x.misread).length;
            const said = verdict.items.map((x) => x.note).filter(Boolean);
            if (said.length)
              remarks.push(
                `${m.job}, ${m.id}: ${[...new Set(said)].join(" | ")}`
              );
          }
          if (!m.source && items.length)
            remarks.push(
              `${m.job}, ${m.id}: wrote ${items.length} from a picture with nothing to study: ${listing.replace(/\s+/g, " ").slice(0, 260)}`
            );
          const page2 =
            m.id === "two pages"
              ? items.filter((x) =>
                  /cofactor|coenzyme|catalase|lactase|zinc|NAD/i.test(
                    `${x.front} ${x.back}`
                  )
                ).length
              : null;
          rows.push({
            picture: m.id,
            made: m.job,
            got: items.length,
            "should be": m.source ? "some" : "none",
            supported: m.source ? `${supported}/${items.length}` : "",
            misread: m.source ? misread : "",
            ...(page2 === null ? {} : { "from the second page": page2 }),
          });
          save(OUT, { label: bench.label, task, items });
        },
        5
      );
      console.log(`\n=== cards and a test from pictures: ${bench.label} ===`);
      console.table(rows);
      expect(rows.length).toBe(MAKES.length);
    }
  );
});
