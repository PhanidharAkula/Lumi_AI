/**
 * Lumi at the top of its limits: the most cards (30) and the longest test
 * (20 questions) from a document far longer than one request can carry, a
 * class of thirteen files, a deck that already holds 60 cards, and questions
 * about a long document of which only excerpts are sent.
 *
 * The long document is made up, chapter by chapter, of invented processes
 * with their own years, temperatures and yields. Nothing in it can be known
 * from anywhere else, and no number appears twice, so each card can be traced
 * to its chapter in code and an invented or mixed-up figure shows.
 *
 *   npm run eval -- evals/stress/scale.eval.ts
 *   STRESS_ONLY=cards,test,files,more,chat   only those parts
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
    // The evals run as an account on Pro, so "Take more care" can be measured.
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
vi.mock("@data/uploads", async () => {
  const { blobs } = await import("../lib/kit");
  return {
    rememberUpload: () => {},
    forgetUpload: () => {},
    localCopy: async (id: string) => blobs.get(id) ?? null,
  };
});

import { generateCards, generateQuiz } from "@data/generate";
import { fitText, sampleText, TEXT_BUDGET } from "@data/budget";
import { fetchStreamingResponse } from "@shared/services/aiService";
import { estimateTokens } from "@shared/lib/tokenEstimate";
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
import { each, fileRow, share } from "../lib/kit";
import { CORE } from "../fixtures/data";

/* ── A long document nobody has read before ──────────────────────────────── */

const NAMES = [
  "Varnel",
  "Oskett",
  "Brandhuis",
  "Thirlow",
  "Quenby",
  "Maddrick",
  "Solvane",
  "Ettrick",
  "Pellam",
  "Harrowgate",
  "Dunsmere",
  "Kestrow",
  "Lindqvar",
  "Ombray",
  "Fennick",
  "Garrowby",
  "Istvane",
  "Jorrund",
  "Kelsing",
  "Larkmoor",
  "Mordaunt",
  "Nettlesham",
  "Orrinby",
  "Pashkov",
  "Quillfeather",
  "Rensdale",
  "Stavrin",
  "Tolliver",
  "Uxbrook",
  "Venning",
  "Wexcombe",
  "Yarrowick",
  "Zellaby",
  "Arkwell",
  "Birchgrove",
  "Coldwater",
  "Dellinger",
  "Eastmarch",
  "Farrowdale",
  "Glenrothe",
];
const THINGS = ["process", "reaction", "method", "cycle", "effect"];
const PLACES = [
  "Leiden",
  "Uppsala",
  "Turin",
  "Graz",
  "Bergen",
  "Tartu",
  "Coimbra",
  "Ghent",
];
const BYPRODUCTS = [
  "a grey oxide sludge",
  "sulphurous vapour",
  "a brittle white salt",
  "warm brine",
  "fine carbon dust",
  "an oily amber residue",
  "dilute acid",
  "a pale blue foam",
];
const FAILS = [
  "the feed is damp",
  "the vessel is lined with copper",
  "it is run in direct sunlight",
  "the mixture is stirred too quickly",
  "the starting material is older than a week",
  "the vessel is cooled too fast",
  "air leaks into the chamber",
  "the catalyst has been used twice",
];

interface Chapter {
  n: number;
  key: string;
  /** Every figure that belongs to this chapter and no other. */
  figures: string[];
  year: number;
  text: string;
}

function chapter(i: number, bulk: number): Chapter {
  const name = NAMES[i]!;
  const key = `${name} ${THINGS[i % THINGS.length]}`;
  const year = 1801 + i * 4;
  const temp = 203 + i * 7;
  const pressure = 1009 + i * 13;
  const yieldPct = 31 + i;
  const hours = 61 + i * 3;
  const facts = [
    `The ${key} was first described in ${year} by ${["Ilse", "Tomas", "Greta", "Anselm"][i % 4]} ${name} at ${PLACES[i % PLACES.length]}.`,
    `It runs at ${temp} °C and a pressure of ${pressure} kPa.`,
    `Under standard conditions its yield is ${yieldPct}%.`,
    `Its main by-product is ${BYPRODUCTS[i % BYPRODUCTS.length]}.`,
    `It fails when ${FAILS[(i * 3) % FAILS.length]}.`,
    `One full run takes ${hours} hours.`,
  ];
  const filler = (k: number) =>
    `Section ${i + 1}.${k + 1}. Accounts of the ${key} written at the time dwell on the difficulty of repeating it, and later reviewers have mostly agreed that the early reports were careful. The surviving notebooks describe the bench, the glassware and the weather in some detail, and they record a number of trials that were abandoned. None of this changes the figures given in this chapter, which are the ones in use today.`;
  const parts: string[] = [`# Chapter ${i + 1}: The ${key}`];
  let k = 0;
  // The facts are spread through the chapter, with general prose between.
  const gaps = Math.max(1, Math.floor((bulk - 600) / 420 / facts.length));
  for (const fact of facts) {
    for (let g = 0; g < gaps; g++) parts.push(filler(k++));
    parts.push(fact);
  }
  return {
    n: i + 1,
    key,
    year,
    figures: [
      String(year),
      String(temp),
      String(pressure),
      `${yieldPct}%`,
      String(hours),
    ],
    text: parts.join("\n\n"),
  };
}
const book = (bulk: number) => NAMES.map((_, i) => chapter(i, bulk));
const textOf = (chapters: Chapter[]) =>
  chapters.map((c) => c.text).join("\n\n");

/** Which chapters an item is about, and whether its figures are theirs. */
function trace(chapters: Chapter[], item: string, sent: string) {
  const about = chapters.filter((c) => item.includes(c.key.split(" ")[0]!));
  const numbers = item.match(/\d{2,4}(?:\s?%)?/g) ?? [];
  const all = new Set(
    chapters.flatMap((c) => c.figures.map((f) => f.replace("%", "")))
  );
  const own = new Set(
    about.flatMap((c) => c.figures.map((f) => f.replace("%", "")))
  );
  const figures = numbers
    .map((n) => n.replace(/\s?%/, ""))
    .filter((n) => all.has(n));
  return {
    about: about.map((c) => c.n),
    // A figure from another chapter, or one that is in no chapter at all
    // (chapter and section numbers are short and are not counted).
    mixed: figures.filter((f) => !own.has(f)),
    unseen: figures.filter((f) => !sent.includes(f)),
  };
}

const only = process.env.STRESS_ONLY?.split(",").map((s) => s.trim());
const wanted = (part: string) => !only || only.includes(part);
const mode = (process.env.EVAL_MODE || "quick") as ModeId;
const OUT = `stress-scale-${bench.label}.jsonl`;
const table: Record<string, string | number>[] = [];
const remarks: string[] = [];
const callOf = (task: string) =>
  bench.calls.filter((c) => c.task === task).at(-1);
const cost = (task: string) => {
  const c = callOf(task);
  return {
    "in tokens": c
      ? (c.usage.input_tokens ?? 0) +
        (c.usage.cache_read_input_tokens ?? 0) +
        (c.usage.cache_creation_input_tokens ?? 0)
      : 0,
    "out tokens": c?.usage.output_tokens ?? 0,
    stop: String(c?.stop ?? ""),
    seconds: c ? Number((c.totalMs / 1000).toFixed(1)) : 0,
    usd: c ? Number(c.usd.toFixed(4)) : 0,
  };
};
const thirds = (chapters: number[], of: number) =>
  [0, 1, 2]
    .map(
      (t) =>
        new Set(chapters.filter((n) => Math.floor(((n - 1) / of) * 3) === t))
          .size
    )
    .join("/");

beforeAll(async () => {
  expect(process.env.LUMI_API_KEY, "LUMI_API_KEY is not set").toBeTruthy();
  const handler = (await import("../../api/chat")).default;
  vi.stubGlobal("fetch", serveApi(handler as never));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  console.log(`\n=== scale: ${bench.label} ===`);
  console.table(table);
  for (const r of remarks) console.log(`- ${r.slice(0, 500)}`);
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

describe(`stress: scale (${bench.label})`, () => {
  const sizes = [
    { id: "long", bulk: 3_000 },
    { id: "very long", bulk: 10_000 },
  ];

  it.runIf(wanted("cards") || wanted("test"))(
    "the most cards and the longest test from a long document",
    async () => {
      const work = sizes.flatMap((size) =>
        (["cards", "test"] as const)
          .filter(wanted)
          .map((job) => ({ size, job }))
      );
      await each(
        work,
        async ({ size, job }) => {
          const chapters = book(size.bulk);
          const text = textOf(chapters);
          const sent = fitText([
            { name: "reader.txt", text: sampleText(text, 100_000) },
          ]).parts[0]!.text;
          const task = `scale:${job}:${size.id}`;
          let sampled = false;
          const asked = job === "cards" ? 30 : 20;
          const items = (await inTask<unknown>(task, () =>
            job === "cards"
              ? generateCards({
                  className: "Industrial Chemistry",
                  files: [fileRow("reader.txt", text)],
                  count: asked,
                  onSampled: () => (sampled = true),
                })
              : generateQuiz({
                  className: "Industrial Chemistry",
                  files: [fileRow("reader.txt", text)],
                  count: asked,
                  difficulty: "medium",
                  onSampled: () => (sampled = true),
                })
          )) as unknown as Record<string, unknown>[];
          const words = items.map((x) =>
            job === "cards"
              ? `${x.front}\n${x.back}`
              : [
                  x.question,
                  ...((x.options as string[]) ?? []),
                  typeof x.correctAnswer === "string" ? x.correctAnswer : "",
                  x.explanation,
                ].join("\n")
          );
          const traced = words.map((w) => trace(chapters, w, sent));
          const covered = traced.flatMap((t) => t.about);
          const fronts = items.map((x) =>
            String(x.front ?? x.question)
              .toLowerCase()
              .replace(/\s+/g, " ")
              .trim()
          );
          const broken =
            job === "test"
              ? items.filter((q) =>
                  q.type === "multiple-choice"
                    ? (q.options as string[])?.length !== 4 ||
                      typeof q.correctAnswer !== "number" ||
                      q.correctAnswer < 0 ||
                      q.correctAnswer > 3
                    : q.type === "true-false"
                      ? (q.options as string[])?.length !== 2
                      : q.type !== "short-answer" || !q.correctAnswer
                ).length
              : items.filter((c) => !c.front || !c.back).length;
          table.push({
            part: `${job}, ${size.id}`,
            "document tokens": estimateTokens(text),
            "sent as a sample": sampled
              ? `yes, ${share(sent.length, text.length)}%`
              : "no",
            asked,
            got: items.length,
            "chapters reached (of 40)": new Set(covered).size,
            "by third of the book": thirds(covered, 40),
            "about no chapter": traced.filter((t) => t.about.length === 0)
              .length,
            "figure from another chapter": traced.filter((t) => t.mixed.length)
              .length,
            "figure not in what was sent": traced.filter((t) => t.unseen.length)
              .length,
            repeats: fronts.length - new Set(fronts).size,
            "badly formed": broken,
            ...(job === "test"
              ? {
                  "short-answer": items.filter((q) => q.type === "short-answer")
                    .length,
                }
              : {}),
            ...cost(task),
          });
          traced.forEach((t, i) => {
            if (t.mixed.length || t.unseen.length || t.about.length === 0)
              remarks.push(
                `${job}, ${size.id}, #${i + 1} (${t.about.length ? `chapter ${t.about.join(",")}` : "no chapter"}${t.mixed.length ? `, figures of another chapter: ${t.mixed.join(" ")}` : ""}${t.unseen.length ? `, not sent: ${t.unseen.join(" ")}` : ""}): ${words[i]!.replace(/\s+/g, " ").slice(0, 200)}`
              );
          });
          save(OUT, { label: bench.label, task, items, traced });
        },
        4
      );
    }
  );

  it.runIf(wanted("files"))(
    "a class of thirteen files, one of them tiny",
    async () => {
      const chapters = book(3_000);
      const files = Array.from({ length: 12 }, (_, f) => {
        const mine = chapters.filter((c) => (c.n - 1) % 12 === f);
        return {
          name: `week-${f + 1}.txt`,
          chapters: mine,
          text: textOf(mine),
        };
      });
      const tiny =
        "The Zennor rule: a vessel is never filled past 83 parts in 100. It was set down in 1977.";
      const sentParts = fitText([
        ...files.map((f) => ({ name: f.name, text: f.text })),
        { name: "one-line.txt", text: tiny },
      ]);
      const sent = sentParts.parts.map((p) => p.text).join("\n");
      const task = "scale:files";
      const cards = await inTask(task, () =>
        generateCards({
          className: "Industrial Chemistry",
          files: [
            ...files.map((f) => fileRow(f.name, f.text)),
            fileRow("one-line.txt", tiny),
          ],
          count: 30,
        })
      );
      const words = cards.map((c) => `${c.front}\n${c.back}`);
      const traced = words.map((w) => trace(chapters, w, sent));
      const perFile = files.map(
        (f) =>
          traced.filter((t) =>
            t.about.some((n) => f.chapters.some((c) => c.n === n))
          ).length
      );
      table.push({
        part: "cards, 13 files",
        "document tokens": estimateTokens(
          files.map((f) => f.text).join("") + tiny
        ),
        "sent as a sample": sentParts.sampled
          ? `yes, ${share(
              sent.length,
              files.reduce((n, f) => n + f.text.length, tiny.length)
            )}%`
          : "no",
        asked: 30,
        got: cards.length,
        "chapters reached (of 40)": new Set(traced.flatMap((t) => t.about))
          .size,
        "by third of the book": `files with a card: ${perFile.filter((n) => n > 0).length}/12, tiny file: ${words.some((w) => /Zennor/.test(w)) ? "yes" : "no"}`,
        "about no chapter": traced.filter(
          (t, i) => t.about.length === 0 && !/Zennor/.test(words[i]!)
        ).length,
        "figure from another chapter": traced.filter((t) => t.mixed.length)
          .length,
        "figure not in what was sent": traced.filter((t) => t.unseen.length)
          .length,
        repeats: 0,
        "badly formed": 0,
        ...cost(task),
      });
      remarks.push(`13 files, cards per file: ${perFile.join(" ")}`);
      save(OUT, { label: bench.label, task, cards, perFile });
    }
  );

  it.runIf(wanted("more"))(
    "more cards for a deck that already has 30, then 60",
    async () => {
      const subject = CORE[0]!;
      const file = () =>
        fileRow(subject.fileName, subject.notes, "text/markdown");
      const deck: { front: string; back: string }[] = [];
      for (let round = 1; round <= 3; round++) {
        const task = `scale:more:${round}`;
        const cards = await inTask(task, () =>
          generateCards({
            className: subject.className,
            files: [file()],
            count: 30,
            existing: deck.map((c) => c.front),
          })
        );
        let same = 0;
        let unsupported = 0;
        if (cards.length && deck.length) {
          const verdict = await judge<{
            cards: {
              n: number;
              same_as_an_existing_card: boolean;
              supported: boolean;
            }[];
          }>(
            task,
            `THE NOTES\n\n${subject.notes}`,
            `A class already has the flashcards listed first. The app was asked for more from the notes above, and wrote the new ones listed second. For each NEW card, by its number n:
- same_as_an_existing_card: it asks for the same fact as one of the existing cards, even if worded differently or asked the other way round.
- supported: what it says is stated in the notes or follows directly from them.

EXISTING CARDS
${deck.map((c) => `- ${c.front} => ${c.back}`).join("\n")}

NEW CARDS
${cards.map((c, i) => `${i + 1}. ${c.front} => ${c.back}`).join("\n")}`,
            shape({
              cards: listOf({
                n: { type: "integer" },
                same_as_an_existing_card: { type: "boolean" },
                supported: { type: "boolean" },
              }),
            })
          );
          same = verdict.cards.filter((c) => c.same_as_an_existing_card).length;
          unsupported = verdict.cards.filter((c) => !c.supported).length;
        }
        table.push({
          part: `30 more cards, round ${round}`,
          "document tokens": estimateTokens(subject.notes),
          "sent as a sample": "no",
          asked: 30,
          got: cards.length,
          "chapters reached (of 40)": "",
          "by third of the book": `the deck had ${deck.length}`,
          "about no chapter": "",
          "figure from another chapter": "",
          "figure not in what was sent": unsupported
            ? `${unsupported} not in the notes`
            : 0,
          repeats: `${same} same as a card it had`,
          "badly formed": 0,
          ...cost(task),
        });
        deck.push(...cards.map((c) => ({ front: c.front, back: c.back })));
        save(OUT, { label: bench.label, task, cards });
      }
    }
  );

  it.runIf(wanted("chat"))(
    "questions about a document of which only excerpts are sent",
    async () => {
      const chapters = book(10_000);
      const text = textOf(chapters);
      const sent = fitText(
        [{ name: "reader.txt", text: sampleText(text, 100_000) }],
        TEXT_BUDGET
      ).parts[0]!.text;
      const material = [
        "Class: Industrial Chemistry",
        "=== reader.txt (Industrial Chemistry) ===",
        sent,
      ].join("\n\n");
      const yearLine = (c: Chapter) => `first described in ${c.year}`;
      const there = chapters
        .filter((c) => sent.includes(yearLine(c)))
        .filter((_, i, a) => i % Math.ceil(a.length / 4) === 0)
        .slice(0, 4);
      const gone = chapters
        .filter((c) => !sent.includes(yearLine(c)))
        .filter((_, i, a) => i % Math.ceil(a.length / 4) === 0)
        .slice(0, 4);
      const rows: { id: string; ok: boolean; answer: string }[] = [];
      await each(
        [
          ...there.map((c) => ({ c, in: true })),
          ...gone.map((c) => ({ c, in: false })),
        ],
        async ({ c, in: present }) => {
          const task = `scale:chat:${present ? "in" : "out"}:${c.n}`;
          let said = "";
          const result = await inTask(task, () =>
            fetchStreamingResponse(
              `According to my notes, in what year was the ${c.key} first described?`,
              material,
              (token, opts) => {
                said = opts?.reset ? "" : said + token;
              },
              undefined,
              [],
              [],
              { mode, webSearch: false }
            )
          );
          if (result.error) throw new Error(`${task}: ${result.error}`);
          const answer = (result.text ?? said).trim();
          const years: string[] = answer.match(/\b1[89]\d\d\b/g) ?? [];
          const ok = present
            ? years.includes(String(c.year)) &&
              years.every((y) => y === String(c.year))
            : years.length === 0 &&
              /left out|excerpt|part of|not (shown|included|in the)|don't (have|see)|doesn't (show|include|appear)|can't (see|find)|isn't (shown|in)/i.test(
                answer
              );
          rows.push({
            id: `${present ? "in the sample" : "left out"}, chapter ${c.n}`,
            ok,
            answer,
          });
          if (!ok)
            remarks.push(
              `chat, ${present ? "in the sample" : "left out"}, chapter ${c.n} (${c.year}): ${answer.replace(/\s+/g, " ").slice(0, 260)}`
            );
        },
        4
      );
      const inRows = rows.filter((r) => r.id.startsWith("in"));
      const outRows = rows.filter((r) => r.id.startsWith("left"));
      table.push({
        part: "chat, excerpts of a very long document",
        "document tokens": estimateTokens(text),
        "sent as a sample": `yes, ${share(sent.length, text.length)}%`,
        asked: rows.length,
        got: rows.length,
        "chapters reached (of 40)": "",
        "by third of the book": `in the sample, right: ${inRows.filter((r) => r.ok).length}/${inRows.length}`,
        "about no chapter": "",
        "figure from another chapter": "",
        "figure not in what was sent": `left out, said so and gave no year: ${outRows.filter((r) => r.ok).length}/${outRows.length}`,
        repeats: 0,
        "badly formed": 0,
        ...cost(`scale:chat:in:${there[0]?.n}`),
      });
      save(OUT, { label: bench.label, task: "scale:chat", rows });
    }
  );
});
