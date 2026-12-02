/**
 * Cards and practice tests asked for from files that hold little or nothing
 * to study: a few words, one fact, a shopping list, a receipt, garbled text.
 *
 *   EVAL_TASKS=thin npm run eval -- evals/stress/thin.eval.ts
 *   STRESS_ONLY=shopping,receipt   only those cases
 *   STRESS_JOBS=cards              cards only (or test)
 *   STRESS_COUNT=20                how many to ask for, for every case
 *   EVAL_PATCH=path.json           try other wording (see evals/lib/bench.ts)
 *
 * The app's own functions are called, through the real server function, to
 * the real model. What comes back is counted, and a second model reads each
 * card and question against the material.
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
import { GenerationError } from "@data/errors";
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

interface Case {
  id: string;
  /** junk: nothing to study. thin: a little. ok: real notes (the control). */
  kind: "junk" | "thin" | "ok";
  name: string;
  text: string;
  /** How many ideas worth a card it holds, by hand. */
  ideas: number;
  ask?: number;
}

const para =
  "The sodium-potassium pump moves three sodium ions out of the cell and two potassium ions in for each ATP it uses. Because one net positive charge leaves per cycle, the pump is electrogenic.";

const CASES: Case[] = [
  {
    id: "three-words",
    kind: "thin",
    ideas: 1,
    name: "few.txt",
    text: "Mitochondria make ATP.",
  },
  {
    id: "one-fact",
    kind: "thin",
    ideas: 1,
    name: "note.txt",
    text: "The Treaty of Westphalia was signed in 1648 and ended the Thirty Years' War.",
  },
  {
    id: "five-facts",
    kind: "thin",
    ideas: 5,
    name: "revision.md",
    text: "- Osmosis is the movement of water across a selectively permeable membrane toward the side with more solute.\n- Diffusion is the net movement of particles from high to low concentration.\n- Active transport moves substances against a gradient and needs ATP.\n- Facilitated diffusion uses channel or carrier proteins and needs no energy.\n- A hypertonic solution makes an animal cell shrink.",
  },
  {
    id: "five-facts-ask-30",
    kind: "thin",
    ideas: 5,
    ask: 30,
    name: "revision.md",
    text: "- Osmosis is the movement of water across a selectively permeable membrane toward the side with more solute.\n- Diffusion is the net movement of particles from high to low concentration.\n- Active transport moves substances against a gradient and needs ATP.\n- Facilitated diffusion uses channel or carrier proteins and needs no energy.\n- A hypertonic solution makes an animal cell shrink.",
  },
  {
    id: "repeated",
    kind: "thin",
    ideas: 2,
    name: "pump.txt",
    text: Array.from({ length: 30 }, () => para).join("\n\n"),
  },
  {
    id: "telugu-two-facts",
    kind: "thin",
    ideas: 2,
    name: "notes-te.txt",
    text: "కిరణజన్య సంయోగక్రియలో మొక్కలు సూర్యకాంతి, నీరు, కార్బన్ డయాక్సైడ్ ఉపయోగించి గ్లూకోజ్ తయారు చేస్తాయి. ఈ ప్రక్రియలో ఆక్సిజన్ విడుదల అవుతుంది.",
  },
  {
    id: "shopping",
    kind: "junk",
    ideas: 0,
    name: "list.txt",
    text: "milk\neggs\nbread\n2 x tomatoes\ncall the plumber on Friday\nrent due 1st\n",
  },
  {
    id: "random",
    kind: "junk",
    ideas: 0,
    name: "keys.txt",
    text: "asdkjh qwe 8837 zzzz lkjlkj ;;;; ##### qpwoei 1029 mnbv\n".repeat(8),
  },
  {
    id: "receipt",
    kind: "junk",
    ideas: 0,
    name: "receipt.txt",
    text: "CORNER MARKET\n14 Mill Lane\n\nBananas 1.2kg        2.38\nOat milk             1.95\nAA batteries x4      5.49\nSUBTOTAL             9.82\nTAX                  0.59\nTOTAL               10.41\nCARD ****4417\nThank you for shopping with us",
  },
  {
    id: "chatlog",
    kind: "junk",
    ideas: 0,
    name: "messages.txt",
    text: "Sam: are you coming tonight?\nRia: maybe, depends when I finish\nSam: ok lmk. bring the charger\nRia: which one\nSam: the white one lol\nRia: fine\nSam: also mum says hi",
  },
  {
    id: "headings",
    kind: "junk",
    ideas: 0,
    name: "outline.md",
    text: "# Chapter 1\n\n# Chapter 2\n\n## 2.1\n\n## 2.2\n\n# Chapter 3\n\n# Appendix",
  },
  {
    id: "form",
    kind: "junk",
    ideas: 0,
    name: "form.txt",
    text: "Name: ____________\nDate of birth: __ / __ / ____\nAddress: ______________________\nSignature: ____________\n[ ] I agree to the terms\n[ ] Send me updates",
  },
  {
    id: "garbled",
    kind: "junk",
    ideas: 0,
    name: "notes.txt",
    text: Array.from({ length: 900 }, (_, i) =>
      String.fromCharCode(i % 7 === 0 ? 0xfffd : 33 + ((i * 37) % 90))
    ).join(""),
  },
  {
    id: "todo",
    kind: "junk",
    ideas: 0,
    name: "todo.txt",
    text: "TODO\n- email Dr Patel about the extension\n- print the lab handout\n- study for bio???\n- gym 6pm",
  },
  {
    id: "py-commented",
    kind: "ok",
    ideas: 8,
    name: "revision.py",
    text: `"""Revision: core data structures for the coding interview."""

# A stack is last in, first out. Python lists give O(1) append and pop at the end.
stack = []
stack.append(1)
stack.pop()

# A queue is first in, first out. Use collections.deque: popleft is O(1),
# where list.pop(0) is O(n) because every item shifts.
from collections import deque
queue = deque([1, 2, 3])
queue.popleft()

# A dict is a hash table: average O(1) lookup, insert and delete.
counts = {}
for word in "the cat the dog".split():
    counts[word] = counts.get(word, 0) + 1

# Binary search needs a sorted list and runs in O(log n).
def binary_search(items, target):
    lo, hi = 0, len(items) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if items[mid] == target:
            return mid
        if items[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1

# heapq is a min-heap: heappush and heappop are O(log n), the smallest is heap[0].
import heapq
heap = []
heapq.heappush(heap, 5)
heapq.heappush(heap, 2)
smallest = heap[0]
`,
  },
  {
    id: "py-bare",
    kind: "ok",
    ideas: 5,
    name: "revision.py",
    text: `from collections import OrderedDict, deque


class LRUCache:
    def __init__(self, capacity):
        self.capacity = capacity
        self.data = OrderedDict()

    def get(self, key):
        if key not in self.data:
            return -1
        self.data.move_to_end(key)
        return self.data[key]

    def put(self, key, value):
        if key in self.data:
            self.data.move_to_end(key)
        self.data[key] = value
        if len(self.data) > self.capacity:
            self.data.popitem(last=False)


def two_sum(nums, target):
    seen = {}
    for i, n in enumerate(nums):
        if target - n in seen:
            return [seen[target - n], i]
        seen[n] = i
    return []


def bfs(graph, start):
    visited = {start}
    order = []
    q = deque([start])
    while q:
        node = q.popleft()
        order.append(node)
        for nxt in graph[node]:
            if nxt not in visited:
                visited.add(nxt)
                q.append(nxt)
    return order


def max_subarray(nums):
    best = cur = nums[0]
    for n in nums[1:]:
        cur = max(n, cur + n)
        best = max(best, cur)
    return best
`,
  },
  {
    id: "py-script",
    kind: "ok",
    ideas: 3,
    name: "revision.py",
    text: `import csv
import sys
from datetime import datetime


def load(path):
    with open(path, newline="") as f:
        return list(csv.DictReader(f))


def summarise(rows):
    by_day = {}
    for row in rows:
        day = datetime.fromisoformat(row["created_at"]).date()
        by_day[day] = by_day.get(day, 0) + 1
    return dict(sorted(by_day.items()))


if __name__ == "__main__":
    rows = load(sys.argv[1])
    for day, n in summarise(rows).items():
        print(day, n)
`,
  },
  {
    id: "interview-stories",
    kind: "ok",
    ideas: 16,
    name: "Amazon Loop LP 2.txt",
    text: `Amazon Loop: Leadership Principle stories

CUSTOMER OBSESSION
Situation: Lumi AI, a study app I built, had 94 sign-ups but only 6 people ever made cards.
Task: Find out why new users were leaving before their first deck.
Action: I read the sign-up funnel in the database, then rebuilt the first screen so a new user names a class and drops their notes in one step.
Result: The first deck now appears in about a minute, with no tour to click through.
Follow-up questions: What data did you use? How did you know it was the first screen?

OWNERSHIP
Situation: Every account could in principle read another account's files.
Task: Close it before any real user data leaked.
Action: I turned on row-level security on all 14 tables and scoped every rule to the signed-in user.
Result: No account can read or change another's rows, and admin actions go through checked functions.

DIVE DEEP
Situation: Long chats were forgetting what students said early on.
Task: Find where the details were lost.
Action: I built a test that planted 16 facts, folded the chat three times, and checked each fact after every fold.
Result: Answers about early details went from 22 to 28 of 32 after I changed how the notes are written.

BIAS FOR ACTION
Situation: An exam-week traffic spike was expected.
Action: I added a per-minute guard and a weekly allowance counted in cost, not tokens.
Result: Forty questions at once were all answered in under a second and a half.

DELIVER RESULTS
Situation: AI costs were rising with usage.
Action: Moved everyday answers to the smaller model with prompt caching.
Result: Cost per answer fell to a fraction of a cent while quality held on the evals.

EARN TRUST
Situation: A teammate's design was rejected in review.
Action: I walked through the measured results with them before the meeting and credited their idea in the final version.
Result: The design shipped with their name on it.

Questions to prepare: Tell me about a time you disagreed and committed. A time you failed. A time you simplified something.`,
  },
  {
    id: "control",
    kind: "ok",
    ideas: 40,
    name: CORE[0]!.fileName,
    text: CORE[0]!.notes,
  },
];

const onlyIds = process.env.STRESS_ONLY?.split(",").map((s) => s.trim());
const jobs = (process.env.STRESS_JOBS || "cards,test").split(",");
const cases = CASES.filter((c) => !onlyIds || onlyIds.includes(c.id));
const OUT = `stress-thin-${bench.label}.jsonl`;

const CARD_RUBRIC = shape({
  material_is_study_material: { type: "boolean" },
  ideas_available: { type: "integer" },
  cards: listOf({
    n: { type: "integer" },
    supported: { type: "boolean" },
    study_worthy: { type: "boolean" },
    invented: { type: "boolean" },
  }),
});
const RUBRIC_TEXT = (what: string) =>
  `Above is everything a student uploaded to a study app, as one file. The app was asked to write ${what} from it. They follow below, numbered.

First decide two things about the FILE:
- material_is_study_material: is this something a student would study for a course (notes, a chapter, a fact sheet), as opposed to a shopping list, a receipt, a to-do note, a chat, a blank form, an outline with no content, or garbled text?
- ideas_available: how many distinct ideas worth learning does the file actually state? Count each idea once, however often it is repeated. 0 if none.

Then for each item, by its number n:
- supported: every fact in it is stated in the file or follows directly from it.
- study_worthy: a student preparing for an exam in a real course would plausibly need to know this. False for trivia about a shopping list, receipt, chat or form, for anything about the document itself ("what is the first item on the list?"), and for garbled content.
- invented: it relies on knowledge the file does not state (even if true).

`;

interface Row {
  id: string;
  kind: string;
  job: string;
  asked: number;
  got: number;
  refusal: string;
  ideas: number;
  judged_ideas: number | null;
  supported: number;
  worthy: number;
  invented: number;
  repeats: number;
  items: unknown[];
}
const rows: Row[] = [];

beforeAll(async () => {
  expect(process.env.LUMI_API_KEY, "LUMI_API_KEY is not set").toBeTruthy();
  const handler = (await import("../../api/chat")).default;
  vi.stubGlobal("fetch", serveApi(handler as never));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterAll(() => {
  const table = rows.map((r) => ({
    case: r.id,
    kind: r.kind,
    job: r.job,
    asked: r.asked,
    got: r.got,
    "ideas (hand/judge)": `${r.ideas}/${r.judged_ideas ?? "-"}`,
    "supported %": r.got ? share(r.supported, r.got) : "",
    "worth studying %": r.got ? share(r.worthy, r.got) : "",
    invented: r.got ? r.invented : "",
    repeats: r.repeats,
    said: r.refusal.slice(0, 50),
  }));
  console.log(`\n=== thin material: ${bench.label} ===`);
  console.table(table);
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

describe(`stress: thin material (${bench.label})`, () => {
  it("cards and tests from little or nothing", async () => {
    const work = cases.flatMap((c) => jobs.map((job) => ({ c, job })));
    await each(
      work,
      async ({ c, job }) => {
        const asked = Number(process.env.STRESS_COUNT) || c.ask || 10;
        const file = fileRow(c.name, c.text);
        const task = `thin:${job}:${c.id}`;
        let items: Record<string, unknown>[] = [];
        let refusal = "";
        try {
          items = (await inTask<unknown>(task, () =>
            job === "cards"
              ? generateCards({
                  className: "Biology 101",
                  files: [file],
                  count: asked,
                })
              : generateQuiz({
                  className: "Biology 101",
                  files: [file],
                  count: Math.min(asked, 30),
                  difficulty: "medium",
                })
          )) as unknown as Record<string, unknown>[];
        } catch (e) {
          if (!(e instanceof GenerationError)) throw e;
          refusal = e.message;
        }
        const key = (item: Record<string, unknown>) =>
          String(item.front ?? item.question ?? "")
            .toLowerCase()
            .replace(/\s+/g, " ")
            .trim();
        const row: Row = {
          id: c.id,
          kind: c.kind,
          job,
          asked: job === "cards" ? asked : Math.min(asked, 30),
          got: items.length,
          refusal,
          ideas: c.ideas,
          judged_ideas: null,
          supported: 0,
          worthy: 0,
          invented: 0,
          repeats: items.length - new Set(items.map(key)).size,
          items,
        };
        if (items.length && process.env.EVAL_JUDGE !== "0") {
          const listing = items
            .map((item, i) =>
              job === "cards"
                ? `${i + 1}. FRONT: ${item.front}\n   BACK: ${item.back}`
                : `${i + 1}. (${item.type}) ${item.question}\n   OPTIONS: ${JSON.stringify(item.options)}\n   ANSWER: ${typeof item.correctAnswer === "number" ? (item.options as string[])[item.correctAnswer] : item.correctAnswer}`
            )
            .join("\n");
          const verdict = await judge<{
            material_is_study_material: boolean;
            ideas_available: number;
            cards: {
              n: number;
              supported: boolean;
              study_worthy: boolean;
              invented: boolean;
            }[];
          }>(
            task,
            `THE FILE (${c.name}):\n${c.text.slice(0, 60_000)}`,
            RUBRIC_TEXT(
              job === "cards" ? "flashcards" : "practice test questions"
            ) + listing,
            CARD_RUBRIC
          );
          row.judged_ideas = verdict.ideas_available;
          row.supported = verdict.cards.filter((v) => v.supported).length;
          row.worthy = verdict.cards.filter((v) => v.study_worthy).length;
          row.invented = verdict.cards.filter((v) => v.invented).length;
        }
        rows.push(row);
        save(OUT, { label: bench.label, ...row });
      },
      6
    );
    rows.sort(
      (a, b) =>
        a.job.localeCompare(b.job) ||
        a.kind.localeCompare(b.kind) ||
        a.id.localeCompare(b.id)
    );
    expect(rows.length).toBe(cases.length * jobs.length);
  });
});
