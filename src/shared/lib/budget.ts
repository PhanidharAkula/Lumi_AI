/**
 * Today's allowance for Lumi, as the browser holds it: the reading itself
 * and what is said about it. No fetching and no clock of its own (the time
 * is handed in), so every rule here can be tested.
 *
 * The day is the person's own and starts again at midnight on their clock.
 * The server works that out (api/_day.ts) and says when the day ends in two
 * ways, and each has one job:
 *  - `resetsIn`, seconds from the server's own "now". This is what decides
 *    when a reading has had its day. It is turned into a deadline on this
 *    device's clock at the moment the answer arrives, so both sides of every
 *    later comparison are this device's clock, and a clock that is set wrong
 *    cancels out. Compared with the instant below instead, a phone set an
 *    hour fast took every reading for a stale one the moment it arrived.
 *  - `resetsAt`, the instant itself. This is only for the words: read off
 *    this device's clock it gives "at midnight", and something truer on the
 *    few nights and in the few cases where it is not midnight at all.
 */

/** The units are the server's count of cost, not of raw tokens: see
 *  api/_models.ts. */
export interface TokenBudget {
  used: number;
  limit: number;
  remaining: number;
  /** The date the count is for, as the server named it. */
  day?: string;
  /** The instant that date ends for this person. For wording only. */
  resetsAt?: string;
  /** When this reading has had its day, on this device's clock. */
  due?: number;
  /** The zone it was asked with. A reading asked from another zone is for
   *  another day, perhaps. */
  zone?: string | null;
  /** An admin has turned Lumi off for this account (Admin, People). */
  blocked?: boolean;
}

const count = (value: unknown): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;

/**
 * A reading from the server's answer, or null when it is not one. `arrived`
 * is this device's clock when the answer came, and `zone` the zone it was
 * asked with.
 */
export function fromServer(
  answer: unknown,
  arrived: number,
  zone: string | null
): TokenBudget | null {
  const data = (answer ?? {}) as Record<string, unknown>;
  const limit = count(data.limit);
  if (limit === null) return null;
  const used = Math.max(0, count(data.used) ?? 0);
  const reading: TokenBudget = {
    used,
    limit,
    remaining: count(data.remaining) ?? Math.max(0, limit - used),
    zone,
  };
  if (typeof data.day === "string") reading.day = data.day;
  if (data.blocked === true) reading.blocked = true;
  const ahead = count(data.resetsIn);
  if (ahead !== null && ahead > 0) reading.due = arrived + ahead * 1000;
  if (
    typeof data.resetsAt === "string" &&
    !Number.isNaN(Date.parse(data.resetsAt))
  ) {
    reading.resetsAt = data.resetsAt;
  }
  return reading;
}

/** A reading that was kept in this browser, or null when what was kept is
 *  not one. */
export function fromKept(kept: unknown): TokenBudget | null {
  const data = (kept ?? {}) as Record<string, unknown>;
  const limit = count(data.limit);
  const used = count(data.used);
  if (limit === null || used === null || !(limit > 0)) return null;
  const reading: TokenBudget = {
    used,
    limit,
    remaining: count(data.remaining) ?? Math.max(0, limit - used),
  };
  if (typeof data.day === "string") reading.day = data.day;
  if (typeof data.resetsAt === "string") reading.resetsAt = data.resetsAt;
  const due = count(data.due);
  if (due !== null) reading.due = due;
  if (typeof data.zone === "string") reading.zone = data.zone;
  if (data.blocked === true) reading.blocked = true;
  return reading;
}

/** Has the day this reading was for ended? */
export const turned = (reading: TokenBudget, at: number) =>
  reading.due !== undefined && at >= reading.due;

/**
 * The reading as it stands at `at`. One whose day has ended is not unknown:
 * a new day has started, with the same limit and nothing used. Shown as
 * that, there is something true on screen while the server is asked again,
 * and if it cannot be asked.
 */
export function asOf(reading: TokenBudget, at: number): TokenBudget {
  if (!turned(reading, at)) return reading;
  return {
    used: 0,
    limit: reading.limit,
    remaining: reading.limit,
    zone: reading.zone,
    // A new week does not lift a block.
    ...(reading.blocked ? { blocked: true } : {}),
  };
}

/**
 * The reading with what an answer used added to it, or null when the answer
 * is not known to have been charged to the day the reading is for: then the
 * server is asked.
 *
 * That is so when the answer names another date (it was let in a moment
 * before midnight and charged to yesterday), and when the reading has no
 * date of its own: it is the stand-in for a new day (see `asOf`), on screen
 * while the server is asked. Added to that, an answer that finished half a
 * minute after midnight put yesterday's units on today's count, in a reading
 * with no end that could never turn again.
 */
export function withUnits(
  reading: TokenBudget,
  units: number,
  day?: string
): TokenBudget | null {
  if (day && day !== reading.day) return null;
  const used = reading.used + units;
  return {
    ...reading,
    used,
    remaining: Math.max(0, reading.limit - used),
  };
}

/**
 * The reading with the day's whole count as the server's store had it once
 * an answer was settled, or null when that count is not known to be for the
 * day the reading is for: then the server is asked.
 *
 * Where the server gives this, it is shown as it stands and the answer's
 * own units are not added to anything. A call is charged as it goes (its
 * prompt when it starts, its words as they come), so a count read while it
 * was answering already had part of it, and adding the whole of it at the
 * end counted that part twice: 50,300 on screen against 45,300 used, after
 * leaving the tab and coming back during one answer.
 */
export function withTotal(
  reading: TokenBudget,
  used: number,
  day?: string
): TokenBudget | null {
  if (!day || day !== reading.day) return null;
  if (!Number.isFinite(used)) return null;
  const count = Math.max(0, used);
  return {
    ...reading,
    used: count,
    remaining: Math.max(0, reading.limit - count),
  };
}

/** Is the day's limit used up, by this reading? */
export const usedUp = (reading: TokenBudget | null | undefined) =>
  !!reading && reading.limit > 0 && reading.used >= reading.limit;

/* ── What is said ────────────────────────────────────────────────────────── */

/** The one sentence for a day that is used up, wherever it is said. */
export const LIMIT_USED = "You've used this week's limit for Lumi.";

/**
 * The time of day of an instant on this device's clock, as it is written
 * everywhere here: "at midnight", "at noon", "at 5:30 am", "at 1 am". Null
 * when there is no instant to read.
 *
 * Built from the hour and the minute, not from the browser's own way of
 * writing a time: that gives "5:30 AM", "5:30 a.m." or "오전 5:30" according
 * to the device's language, in the middle of an English sentence.
 */
export function clockLabel(instant: string | null | undefined): string | null {
  // Only a written instant is one. `true` and 1795939200000 are dates too,
  // as far as Date is concerned, and each has a time of day.
  if (typeof instant !== "string" || !instant) return null;
  const at = new Date(instant);
  const hours = at.getHours();
  const minutes = at.getMinutes();
  if (Number.isNaN(hours) || Number.isNaN(minutes)) return null;
  if (hours === 0 && minutes === 0) return "at midnight";
  if (hours === 12 && minutes === 0) return "at noon";
  const hour = hours % 12 === 0 ? 12 : hours % 12;
  const past = minutes === 0 ? "" : `:${String(minutes).padStart(2, "0")}`;
  return `at ${hour}${past} ${hours < 12 ? "am" : "pm"}`;
}

/**
 * When the limit starts again, as a sentence, or "" when that is not known.
 * It is midnight on the person's own clock for nearly everyone, nearly every
 * night. Said from the instant and not assumed, it is also right where the
 * clocks go forward at midnight (the day then starts at 1 am) and where the
 * server could not tell the person's zone (the day is then UTC's).
 */
const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export function startsAgain(resetsAt: string | null | undefined): string {
  const when = clockLabel(resetsAt);
  if (!when) return "";
  // The limit is weekly, so the day is said as well as the time: "on
  // Monday", and the time only where it is not midnight. In English
  // whatever the device's language, like the time.
  const day = WEEKDAYS[new Date(resetsAt as string).getDay()];
  return when === "at midnight"
    ? `It starts again on ${day}.`
    : `It starts again on ${day} ${when}.`;
}

/**
 * Said in place of a refusal once the limit has lifted. The refusal is kept
 * with the chat, so the morning after it still read "You've used today's
 * limit" on a day when nothing had been used, with nothing to press.
 */
export const LIMIT_LIFTED =
  "The week's limit had been used when you asked this. It has started again, so you can ask now.";

/** Sentences joined into one line, leaving out the ones that are empty. */
export const said = (...sentences: string[]) =>
  sentences.filter(Boolean).join(" ");
