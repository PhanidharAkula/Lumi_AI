/**
 * The memory model. Pure functions, no I/O.
 *
 * Every card has a schedule (spaced repetition) and, from that schedule, an
 * estimate of how likely you are to recall it right now. The whole product is
 * a view of this: the daily queue is the cards whose estimate has dropped,
 * and a class's highlight is the share of cards still above it.
 */
import type { DeckRow, SrsRow } from "./types";

export const DAY = 24 * 60 * 60 * 1000;

export type Rating = "again" | "hard" | "good" | "easy";

/** new: never studied. due: time to review. fading: inside the last fifth of
 *  its interval. fresh: comfortably remembered. */
export type CardState = "new" | "due" | "fading" | "fresh";

export interface SrsState {
  ease: number;
  interval_days: number;
  repetitions: number;
}

export interface StudyCard {
  /** `${deckId}:${index}` */
  key: string;
  deckId: string;
  index: number;
  classId: string;
  front: string;
  back: string;
  topic: string | null;
  srs: SrsState | null;
  dueAt: number | null;
  reviewedAt: number | null;
  state: CardState;
  /** Estimated chance (0 to 1) of recalling this card right now. */
  recall: number;
}

const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));

/* ── Scheduling ──────────────────────────────────────────────────────────── */

export interface Scheduled extends SrsState {
  due_at: string;
  last_reviewed_at: string;
}

/**
 * SM-2 style scheduling with four answers.
 *
 * One addition over the textbook version: a card remembered *after* its due
 * date gets credit for the extra time it survived (half the delay on "good",
 * all of it on "easy"). Someone who comes back after a week away and still
 * knows a card should see it less often, not be put back at the start.
 */
export function schedule(
  srs: SrsState | null,
  rating: Rating,
  opts: { now?: number; dueAt?: number | null } = {}
): Scheduled {
  const now = opts.now ?? Date.now();
  let ease = srs?.ease ?? 2.5;
  let interval = srs?.interval_days ?? 0;
  let reps = srs?.repetitions ?? 0;
  const late =
    opts.dueAt && interval > 0 ? Math.max(0, (now - opts.dueAt) / DAY) : 0;

  switch (rating) {
    case "again":
      reps = 0;
      interval = 0;
      ease -= 0.2;
      break;
    case "hard":
      reps += 1;
      interval = interval <= 0 ? 1 : (interval + late / 4) * 1.2;
      ease -= 0.15;
      break;
    case "good":
      reps += 1;
      interval =
        reps === 1
          ? 1
          : reps === 2
            ? 3
            : Math.round((interval + late / 2) * ease);
      break;
    case "easy":
      reps += 1;
      interval = reps === 1 ? 4 : Math.round((interval + late) * ease * 1.3);
      ease += 0.15;
      break;
  }

  ease = clamp(ease, 1.3, 3.0);
  interval = clamp(interval, 0, 365);

  // "again" comes back within the same session; everything else in days.
  const wait = rating === "again" ? 60 * 1000 : interval * DAY;
  return {
    ease,
    interval_days: interval,
    repetitions: reps,
    due_at: new Date(now + wait).toISOString(),
    last_reviewed_at: new Date(now).toISOString(),
  };
}

/** "in 4 days" style label for when a rating would bring the card back. */
export function nextReviewLabel(
  srs: SrsState | null,
  rating: Rating,
  dueAt: number | null
): string {
  if (rating === "again") return "in a minute";
  const days = schedule(srs, rating, { dueAt }).interval_days;
  if (days < 1.5) return "tomorrow";
  if (days < 30) return `in ${Math.round(days)} days`;
  if (days < 60) return "in a month";
  return `in ${Math.round(days / 30)} months`;
}

/* ── Recall estimate ─────────────────────────────────────────────────────── */

/**
 * Chance of recalling a card `now`, from the power-law forgetting curve used
 * by FSRS: R(t) = (1 + 19/81 * t/S)^-0.5, where S is the gap at which recall
 * falls to 90%. The scheduler aims its intervals at that same 90% point, so
 * the scheduled interval is S.
 */
export function recallAt(
  intervalDays: number,
  reviewedAt: number,
  now: number
): number {
  const stability = Math.max(intervalDays, 10 / (24 * 60));
  const elapsed = Math.max(0, now - reviewedAt) / DAY;
  return Math.pow(1 + (19 / 81) * (elapsed / stability), -0.5);
}

function stateOf(dueAt: number, reviewedAt: number, now: number): CardState {
  if (dueAt <= now) return "due";
  const span = dueAt - reviewedAt;
  if (span > 0 && (now - reviewedAt) / span >= 0.8) return "fading";
  return "fresh";
}

/* ── Building the card list ──────────────────────────────────────────────── */

/** Flatten every deck into study cards with their current memory state. */
export function buildCards(
  decks: DeckRow[],
  srs: SrsRow[],
  now: number = Date.now()
): StudyCard[] {
  const byKey = new Map<string, SrsRow>();
  for (const r of srs) byKey.set(`${r.deck_id}:${r.card_index}`, r);

  const ordered = [...decks].sort(
    (a, b) => Date.parse(a.created_at ?? "") - Date.parse(b.created_at ?? "")
  );

  const out: StudyCard[] = [];
  for (const deck of ordered) {
    const cards = Array.isArray(deck.cards) ? deck.cards : [];
    cards.forEach((card, index) => {
      if (!card || card.deleted) return;
      const front = String(card.front ?? "").trim();
      const back = String(card.back ?? "").trim();
      if (!front || !back) return;

      const key = `${deck.id}:${index}`;
      const row = byKey.get(key);
      const base = {
        key,
        deckId: deck.id,
        index,
        classId: deck.class_id,
        front,
        back,
        topic: card.category ? String(card.category) : null,
      };

      if (!row) {
        out.push({
          ...base,
          srs: null,
          dueAt: null,
          reviewedAt: null,
          state: "new",
          recall: 0,
        });
        return;
      }

      const interval = Number(row.interval_days) || 0;
      const dueAt = Date.parse(row.due_at);
      const reviewedAt = row.last_reviewed_at
        ? Date.parse(row.last_reviewed_at)
        : dueAt - interval * DAY;
      out.push({
        ...base,
        srs: {
          ease: Number(row.ease) || 2.5,
          interval_days: interval,
          repetitions: Number(row.repetitions) || 0,
        },
        dueAt,
        reviewedAt,
        // A card with no interval was forgotten at its last review. It is due
        // from that moment, not "remembered" for the minute before its retry.
        state: interval > 0 ? stateOf(dueAt, reviewedAt, now) : "due",
        recall: recallAt(interval, reviewedAt, now),
      });
    });
  }
  return out;
}

/* ── Summaries ───────────────────────────────────────────────────────────── */

export interface MemorySummary {
  total: number;
  fresh: number;
  fading: number;
  due: number;
  unseen: number;
  /** Cards studied at least once. */
  studied: number;
  /** fresh + fading: still in memory right now. */
  remembered: number;
  /** Share of cards drawn in full marker (fresh), 0 to 1. */
  fill: number;
  /** Share reached by the pale stroke (fresh + fading), 0 to 1. */
  soft: number;
  /** When the next not-yet-due card comes due, if any. */
  nextDueAt: number | null;
}

export function summarize(cards: StudyCard[]): MemorySummary {
  let fresh = 0;
  let fading = 0;
  let due = 0;
  let unseen = 0;
  let nextDueAt: number | null = null;
  for (const c of cards) {
    if (c.state === "fresh") fresh++;
    else if (c.state === "fading") fading++;
    else if (c.state === "due") due++;
    else unseen++;
    if (c.dueAt !== null && c.state !== "due") {
      if (nextDueAt === null || c.dueAt < nextDueAt) nextDueAt = c.dueAt;
    }
  }
  const total = cards.length;
  const remembered = fresh + fading;
  return {
    total,
    fresh,
    fading,
    due,
    unseen,
    studied: total - unseen,
    remembered,
    fill: total ? fresh / total : 0,
    soft: total ? remembered / total : 0,
    nextDueAt,
  };
}

export function summarizeByClass(
  cards: StudyCard[]
): Map<string, MemorySummary> {
  const groups = new Map<string, StudyCard[]>();
  for (const c of cards) {
    const list = groups.get(c.classId);
    if (list) list.push(c);
    else groups.set(c.classId, [c]);
  }
  const out = new Map<string, MemorySummary>();
  for (const [classId, list] of groups) out.set(classId, summarize(list));
  return out;
}

/* ── The daily queue ─────────────────────────────────────────────────────── */

/** New cards introduced per session, so a fresh deck doesn't arrive all at
 *  once and bury tomorrow's reviews. */
export const NEW_PER_SESSION = 10;
/** A session is short on purpose. There is always "keep going" after it. */
export const SESSION_SIZE = 20;

export interface QueueOptions {
  classId?: string | null;
  newLimit?: number;
  limit?: number;
}

/** Due cards first (most overdue first), then a few new ones. */
export function buildQueue(
  cards: StudyCard[],
  {
    classId,
    newLimit = NEW_PER_SESSION,
    limit = SESSION_SIZE,
  }: QueueOptions = {}
): StudyCard[] {
  const pool = classId ? cards.filter((c) => c.classId === classId) : cards;
  const due = pool
    .filter((c) => c.state === "due")
    .sort((a, b) => (a.dueAt ?? 0) - (b.dueAt ?? 0));
  const fresh = pool.filter((c) => c.state === "new").slice(0, newLimit);
  return [...due, ...fresh].slice(0, limit);
}

/** How many cards are waiting right now (all due + the new-card allowance). */
export function waitingCount(cards: StudyCard[], classId?: string | null) {
  const pool = classId ? cards.filter((c) => c.classId === classId) : cards;
  let due = 0;
  let fresh = 0;
  for (const c of pool) {
    if (c.state === "due") due++;
    else if (c.state === "new") fresh++;
  }
  return { due, fresh, total: due + Math.min(fresh, NEW_PER_SESSION) };
}

/** Rough minutes for n cards (about 15 seconds a card). */
export function minutesFor(n: number): number {
  return Math.max(1, Math.round((n * 15) / 60));
}

/** Cards coming due on each of the next `days` days (index 0 = later today). */
export function forecast(
  cards: StudyCard[],
  days = 7,
  now: number = Date.now()
): number[] {
  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const t0 = startOfToday.getTime();
  const out = new Array<number>(days).fill(0);
  for (const c of cards) {
    if (c.dueAt === null || c.dueAt <= now) continue;
    const i = Math.floor((c.dueAt - t0) / DAY);
    if (i >= 0 && i < days) out[i]! += 1;
  }
  return out;
}

/* ── Activity and streaks ────────────────────────────────────────────────── */

/** Local-time YYYY-MM-DD, so a study day follows the person's own clock. */
export function dayKey(input: string | number | Date): string {
  const d = new Date(input);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate()
  ).padStart(2, "0")}`;
}

export interface Streak {
  current: number;
  longest: number;
  /** True when today already counts. */
  doneToday: boolean;
}

export function computeStreak(days: Set<string>, now = new Date()): Streak {
  if (days.size === 0) return { current: 0, longest: 0, doneToday: false };

  const sorted = [...days].sort();
  let longest = 1;
  let run = 1;
  for (let i = 1; i < sorted.length; i++) {
    const prev = new Date(sorted[i - 1]! + "T00:00:00").getTime();
    const cur = new Date(sorted[i]! + "T00:00:00").getTime();
    if (Math.round((cur - prev) / DAY) === 1) {
      run += 1;
      longest = Math.max(longest, run);
    } else {
      run = 1;
    }
  }

  // The streak survives through today: it only breaks once a full day is
  // missed, so opening the app in the morning doesn't show a broken streak.
  const cursor = new Date(now);
  const doneToday = days.has(dayKey(cursor));
  if (!doneToday) {
    cursor.setDate(cursor.getDate() - 1);
    if (!days.has(dayKey(cursor)))
      return { current: 0, longest, doneToday: false };
  }
  let current = 0;
  while (days.has(dayKey(cursor))) {
    current += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return { current, longest: Math.max(longest, current), doneToday };
}
