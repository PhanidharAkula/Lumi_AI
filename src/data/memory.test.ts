import { describe, expect, it } from "vitest";
import {
  DAY,
  NEW_PER_SESSION,
  SESSION_SIZE,
  buildCards,
  buildQueue,
  computeStreak,
  dayKey,
  forecast,
  minutesFor,
  nextReviewLabel,
  recallAt,
  schedule,
  summarize,
  summarizeByClass,
  waitingCount,
  type Rating,
  type SrsState,
} from "./memory";
import type { Card, DeckRow, SrsRow } from "./types";

const NOW = new Date(2026, 10, 26, 10, 0, 0).getTime();
const iso = (t: number) => new Date(t).toISOString();

const deck = (
  id: string,
  classId: string,
  cards: Card[],
  createdAt = "2026-01-01T00:00:00Z"
): DeckRow => ({
  id,
  class_id: classId,
  user_id: "u",
  cards,
  num_cards: cards.length,
  card_style: "qa",
  source_files: [],
  created_at: createdAt,
});

const cardsNamed = (...fronts: string[]): Card[] =>
  fronts.map((front) => ({ front, back: `${front} answer` }));

const row = (
  deckId: string,
  index: number,
  intervalDays: number,
  dueAt: number,
  reviewedAt: number | null,
  extra: Partial<SrsRow> = {}
): SrsRow => ({
  deck_id: deckId,
  card_index: index,
  ease: 2.5,
  interval_days: intervalDays,
  repetitions: intervalDays > 0 ? 3 : 0,
  due_at: iso(dueAt),
  last_reviewed_at: reviewedAt === null ? null : iso(reviewedAt),
  ...extra,
});

describe("schedule", () => {
  it("walks a new card through 1, 3, then interval x ease days", () => {
    const first = schedule(null, "good", { now: NOW });
    expect(first).toMatchObject({
      interval_days: 1,
      repetitions: 1,
      ease: 2.5,
    });
    expect(Date.parse(first.due_at)).toBe(NOW + DAY);
    expect(first.last_reviewed_at).toBe(iso(NOW));

    const second = schedule(first, "good", { now: NOW });
    expect(second.interval_days).toBe(3);

    const third = schedule(second, "good", { now: NOW });
    expect(third.interval_days).toBe(8); // round(3 * 2.5)
    expect(third.repetitions).toBe(3);
  });

  it("gives a new card 4 days on easy and 1 day on hard", () => {
    expect(schedule(null, "easy", { now: NOW })).toMatchObject({
      interval_days: 4,
      ease: 2.65,
    });
    expect(schedule(null, "hard", { now: NOW })).toMatchObject({
      interval_days: 1,
      ease: 2.35,
    });
  });

  it("brings a forgotten card back within the session", () => {
    const known: SrsState = { ease: 2.5, interval_days: 12, repetitions: 5 };
    const next = schedule(known, "again", { now: NOW });
    expect(next).toMatchObject({ interval_days: 0, repetitions: 0 });
    expect(next.ease).toBeCloseTo(2.3);
    expect(Date.parse(next.due_at)).toBe(NOW + 60_000);
  });

  it("keeps ease between 1.3 and 3.0", () => {
    let hard: SrsState | null = null;
    let easy: SrsState | null = null;
    for (let i = 0; i < 20; i++) {
      hard = schedule(hard, "again", { now: NOW });
      easy = schedule(easy, "easy", { now: NOW });
    }
    expect(hard!.ease).toBe(1.3);
    expect(easy!.ease).toBe(3.0);
  });

  it("never schedules further out than a year", () => {
    const old: SrsState = { ease: 3, interval_days: 300, repetitions: 9 };
    expect(schedule(old, "easy", { now: NOW }).interval_days).toBe(365);
  });

  it("credits a card remembered after its due date", () => {
    const state: SrsState = { ease: 2.5, interval_days: 10, repetitions: 4 };
    const late = { now: NOW, dueAt: NOW - 10 * DAY };
    // On time this would be round(10 * 2.5) = 25.
    expect(schedule(state, "good", late).interval_days).toBe(38); // (10 + 5) * 2.5
    expect(schedule(state, "easy", late).interval_days).toBe(65); // (10 + 10) * 2.5 * 1.3
    expect(
      schedule(state, "hard", { now: NOW, dueAt: NOW - 8 * DAY }).interval_days
    ).toBeCloseTo(14.4); // (10 + 2) * 1.2
  });

  it("gives no credit for reviewing early", () => {
    const state: SrsState = { ease: 2.5, interval_days: 10, repetitions: 4 };
    const early = schedule(state, "good", { now: NOW, dueAt: NOW + 3 * DAY });
    expect(early.interval_days).toBe(25);
  });

  // The rework kept the scheduler people's existing cards were scheduled with.
  // This is that earlier algorithm, verbatim, checked against the new one over
  // a few thousand random review histories answered exactly on time.
  it("matches the previous scheduler for on-time reviews", () => {
    const previous = (srs: SrsState | null, rating: Rating): SrsState => {
      let ease = srs?.ease ?? 2.5;
      let interval = srs?.interval_days ?? 0;
      let reps = srs?.repetitions ?? 0;
      switch (rating) {
        case "again":
          reps = 0;
          interval = 0;
          ease -= 0.2;
          break;
        case "hard":
          reps += 1;
          interval = interval <= 0 ? 1 : interval * 1.2;
          ease -= 0.15;
          break;
        case "good":
          reps += 1;
          interval =
            reps === 1 ? 1 : reps === 2 ? 3 : Math.round(interval * ease);
          break;
        case "easy":
          reps += 1;
          interval = reps === 1 ? 4 : Math.round(interval * ease * 1.3);
          ease += 0.15;
          break;
      }
      ease = Math.min(3.0, Math.max(1.3, ease));
      return { ease, interval_days: Math.max(0, interval), repetitions: reps };
    };

    const ratings: Rating[] = ["again", "hard", "good", "easy"];
    let seed = 7;
    const random = () =>
      (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;

    let compared = 0;
    for (let run = 0; run < 2000; run++) {
      let before: SrsState | null = null;
      let after: SrsState | null = null;
      for (let step = 0; step < 14; step++) {
        const rating = ratings[Math.floor(random() * 4)]!;
        const was = previous(before, rating);
        if (was.interval_days > 365) break; // the one-year cap is new
        const is = schedule(after, rating, { now: NOW, dueAt: NOW });
        expect(is.ease).toBeCloseTo(was.ease, 9);
        expect(is.interval_days).toBeCloseTo(was.interval_days, 9);
        expect(is.repetitions).toBe(was.repetitions);
        before = was;
        after = is;
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(10_000);
  });
});

describe("nextReviewLabel", () => {
  it("describes when each answer brings the card back", () => {
    expect(nextReviewLabel(null, "again", null)).toBe("in a minute");
    expect(nextReviewLabel(null, "good", null)).toBe("tomorrow");
    expect(
      nextReviewLabel(
        { ease: 2.5, interval_days: 3, repetitions: 2 },
        "good",
        null
      )
    ).toBe("in 8 days");
    expect(
      nextReviewLabel(
        { ease: 2.5, interval_days: 20, repetitions: 4 },
        "good",
        null
      )
    ).toBe("in a month");
    expect(
      nextReviewLabel(
        { ease: 2.5, interval_days: 60, repetitions: 6 },
        "good",
        null
      )
    ).toBe("in 5 months");
  });
});

describe("recallAt", () => {
  it("is 100% straight after a review and 90% at the scheduled interval", () => {
    expect(recallAt(10, NOW, NOW)).toBe(1);
    expect(recallAt(10, NOW - 10 * DAY, NOW)).toBeCloseTo(0.9, 9);
  });

  it("keeps falling as time passes", () => {
    const at = (days: number) => recallAt(10, NOW - days * DAY, NOW);
    expect(at(5)).toBeGreaterThan(at(10));
    expect(at(10)).toBeGreaterThan(at(40));
    expect(at(400)).toBeGreaterThan(0);
  });
});

describe("buildCards", () => {
  const decks = [
    deck("d", "bio", [
      ...cardsNamed("forgotten", "fading", "skipped"),
      { front: "gone", back: "x", deleted: true },
      ...cardsNamed("fresh", "never seen"),
      { front: "   ", back: "blank front" },
    ]),
  ];
  const srs = [
    row("d", 0, 0, NOW + 60_000, NOW), // forgotten a moment ago
    row("d", 1, 10, NOW + DAY, NOW - 9 * DAY), // 90% of the way to due
    row("d", 2, 10, NOW - 2 * DAY, NOW - 12 * DAY), // overdue
    row("d", 4, 10, NOW + 8 * DAY, NOW - 2 * DAY), // comfortably remembered
  ];
  const cards = buildCards(decks, srs, NOW);
  const state = (front: string) => cards.find((c) => c.front === front)?.state;

  it("gives every card its memory state", () => {
    expect(state("forgotten")).toBe("due");
    expect(state("fading")).toBe("fading");
    expect(state("skipped")).toBe("due");
    expect(state("fresh")).toBe("fresh");
    expect(state("never seen")).toBe("new");
  });

  it("leaves out deleted and blank cards without renumbering the rest", () => {
    expect(cards.map((c) => c.front)).not.toContain("gone");
    expect(cards).toHaveLength(5);
    // "fresh" sits after the deleted card and must keep index 4, because its
    // review history is stored against that index.
    expect(cards.find((c) => c.front === "fresh")?.index).toBe(4);
    expect(cards.find((c) => c.front === "fresh")?.key).toBe("d:4");
  });

  it("falls back to due date minus interval when the review time is missing", () => {
    const [only] = buildCards(
      [deck("d", "bio", cardsNamed("legacy"))],
      [row("d", 0, 10, NOW + 5 * DAY, null)],
      NOW
    );
    expect(only!.reviewedAt).toBe(NOW - 5 * DAY);
    expect(only!.state).toBe("fresh");
  });

  it("puts older sets first", () => {
    const ordered = buildCards(
      [
        deck("new", "bio", cardsNamed("b"), "2026-05-01T00:00:00Z"),
        deck("old", "bio", cardsNamed("a"), "2026-02-01T00:00:00Z"),
      ],
      [],
      NOW
    );
    expect(ordered.map((c) => c.front)).toEqual(["a", "b"]);
  });
});

describe("summaries", () => {
  const decks = [
    deck("bio", "bio", cardsNamed("a", "b", "c", "d")),
    deck("econ", "econ", cardsNamed("e", "f")),
  ];
  const srs = [
    row("bio", 0, 10, NOW + 8 * DAY, NOW - 2 * DAY), // fresh
    row("bio", 1, 10, NOW + DAY, NOW - 9 * DAY), // fading
    row("bio", 2, 10, NOW - DAY, NOW - 11 * DAY), // due
    row("econ", 0, 4, NOW + 3 * DAY, NOW - DAY), // fresh
  ];
  const cards = buildCards(decks, srs, NOW);

  it("counts states and turns them into highlight lengths", () => {
    const all = summarize(cards.filter((c) => c.classId === "bio"));
    expect(all).toMatchObject({
      total: 4,
      fresh: 1,
      fading: 1,
      due: 1,
      unseen: 1,
      studied: 3,
      remembered: 2,
      fill: 0.25,
      soft: 0.5,
    });
    // The next card to come due is the fading one, tomorrow.
    expect(all.nextDueAt).toBe(NOW + DAY);
  });

  it("handles a class with no cards", () => {
    expect(summarize([])).toMatchObject({
      total: 0,
      fill: 0,
      soft: 0,
      nextDueAt: null,
    });
  });

  it("groups by class", () => {
    const byClass = summarizeByClass(cards);
    expect(byClass.get("bio")?.total).toBe(4);
    expect(byClass.get("econ")).toMatchObject({
      total: 2,
      fresh: 1,
      unseen: 1,
    });
  });
});

describe("the daily queue", () => {
  it("takes due cards first, most overdue first, then a few new ones", () => {
    const decks = [
      deck("d", "bio", cardsNamed("late", "later", "new 1", "new 2")),
    ];
    const srs = [
      row("d", 0, 5, NOW - DAY, NOW - 6 * DAY),
      row("d", 1, 5, NOW - 4 * DAY, NOW - 9 * DAY),
    ];
    const queue = buildQueue(buildCards(decks, srs, NOW));
    expect(queue.map((c) => c.front)).toEqual([
      "later",
      "late",
      "new 1",
      "new 2",
    ]);
  });

  it("limits new cards and the session length", () => {
    const many = cardsNamed(...Array.from({ length: 40 }, (_, i) => `n${i}`));
    const fresh = buildCards([deck("d", "bio", many)], [], NOW);
    expect(buildQueue(fresh)).toHaveLength(NEW_PER_SESSION);
    expect(waitingCount(fresh)).toEqual({
      due: 0,
      fresh: 40,
      total: NEW_PER_SESSION,
    });

    const overdue = many.map((_, i) =>
      row("d", i, 5, NOW - DAY, NOW - 6 * DAY)
    );
    const due = buildCards([deck("d", "bio", many)], overdue, NOW);
    expect(buildQueue(due)).toHaveLength(SESSION_SIZE);
    expect(waitingCount(due).total).toBe(40);
  });

  it("can be limited to one class", () => {
    const decks = [
      deck("b", "bio", cardsNamed("bio card")),
      deck("e", "econ", cardsNamed("econ card")),
    ];
    const cards = buildCards(decks, [], NOW);
    expect(buildQueue(cards, { classId: "econ" }).map((c) => c.front)).toEqual([
      "econ card",
    ]);
    expect(waitingCount(cards, "bio").total).toBe(1);
  });

  it("estimates about fifteen seconds a card, never under a minute", () => {
    expect(minutesFor(1)).toBe(1);
    expect(minutesFor(20)).toBe(5);
  });
});

describe("forecast", () => {
  it("counts cards coming due on each of the next days", () => {
    const decks = [deck("d", "bio", cardsNamed("a", "b", "c", "d"))];
    const tonight = new Date(2026, 10, 26, 22, 0).getTime();
    const tomorrow = new Date(2026, 10, 27, 9, 0).getTime();
    const nextWeek = new Date(2026, 11, 20, 9, 0).getTime();
    const srs = [
      row("d", 0, 5, tonight, NOW - DAY),
      row("d", 1, 5, tomorrow, NOW - DAY),
      row("d", 2, 5, NOW - DAY, NOW - 6 * DAY), // already due: not "coming up"
      row("d", 3, 30, nextWeek, NOW - DAY), // beyond the window
    ];
    expect(forecast(buildCards(decks, srs, NOW), 7, NOW)).toEqual([
      1, 1, 0, 0, 0, 0, 0,
    ]);
  });
});

describe("streaks", () => {
  const today = new Date(2026, 10, 26, 9, 0);
  const day = (offset: number) => dayKey(new Date(2026, 10, 26 + offset));

  it("formats a day in local time", () => {
    expect(dayKey(new Date(2026, 0, 5, 23, 59))).toBe("2026-01-05");
  });

  it("is zero with no study days", () => {
    expect(computeStreak(new Set(), today)).toEqual({
      current: 0,
      longest: 0,
      doneToday: false,
    });
  });

  it("stays alive through today until a full day is missed", () => {
    const upToYesterday = new Set([day(-1), day(-2), day(-3)]);
    expect(computeStreak(upToYesterday, today)).toEqual({
      current: 3,
      longest: 3,
      doneToday: false,
    });

    const twoDaysAgo = new Set([day(-2), day(-3)]);
    expect(computeStreak(twoDaysAgo, today)).toEqual({
      current: 0,
      longest: 2,
      doneToday: false,
    });
  });

  it("counts today and remembers the longest run", () => {
    const days = new Set([day(0), day(-5), day(-6), day(-7), day(-8)]);
    expect(computeStreak(days, today)).toEqual({
      current: 1,
      longest: 4,
      doneToday: true,
    });
  });

  it("runs across a month boundary", () => {
    const start = new Date(2026, 11, 2, 9, 0); // 2 December
    const days = new Set(
      [0, 1, 2, 3].map((back) => dayKey(new Date(2026, 11, 2 - back)))
    );
    expect(computeStreak(days, start).current).toBe(4);
  });
});
