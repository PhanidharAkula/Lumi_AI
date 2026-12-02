/**
 * Whose day it is.
 *
 * The daily allowance starts again at midnight on the person's own clock.
 * The browser says which time zone it is in (a name, such as "Asia/Kolkata",
 * in the X-Lumi-Zone header) and the date is worked out HERE from that name
 * and the server's clock. A date sent by the browser would be whatever the
 * browser cared to send.
 *
 * What a false zone can buy. The count is kept per calendar date, and only
 * one new date comes into being anywhere on Earth every 24 hours. Named
 * zones run from UTC-12 to UTC+14, so at most three dates exist at one
 * moment. Someone who lies about their zone can therefore draw on two dates
 * they should not have yet, and after that gets one a day like everyone else.
 * That is why nothing is stored about a person's zone and nothing has to be
 * read before a call is let in.
 *
 * Two things that reasoning rests on, both enforced below and both tested:
 *  - only NAMED zones are taken. Newer versions of Node also accept bare
 *    offsets ("+23:59"), which would stretch the range to two full days;
 *  - one request has one day. The handler works it out once, before the
 *    call is let in, and the same date is used for the check and for every
 *    charge of that request (see admit and addDailyTokens). Worked out again
 *    for each charge, a call let in a second before midnight would be
 *    checked against one day and charged to the next, and the day that is
 *    checked would never fill.
 *
 * Underscore-prefixed so the platform treats it as a helper and not a route.
 */

/** A zone's name: a letter first, then letters, digits and _ + - /. */
const ZONE = /^[A-Za-z][A-Za-z0-9_+\-/]{0,63}$/;

/** A day is looked for this far ahead before the search is widened. Longer
 *  than any ordinary day: 24 hours, an hour of daylight saving, and room. */
const SPAN_SEC = 27 * 3600;

/**
 * How long a date can be claimed by somebody, somewhere: from its first
 * minute in the zone furthest ahead (UTC+14) to its last in the one furthest
 * behind (UTC-12). The count for a date is kept for longer than this (see
 * DAY_KEY_SEC in _ratelimit.ts), or a date could be drawn on twice.
 */
export const DATE_LIVES_SEC = 50 * 3600;

const SHAPE = {
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
} as const;

const UTC_DAY = new Intl.DateTimeFormat("en-US", { ...SHAPE, timeZone: "UTC" });

/**
 * The calendar for the zone named, or null when it is not a zone this
 * server knows by name.
 *
 * Made afresh for each request. They used to be kept, by the name as it was
 * sent; a name can be spelt in any mix of capitals, and 800 of them held 32
 * MB to save two hundredths of a millisecond a request.
 */
function calendarFor(zone: unknown): Intl.DateTimeFormat | null {
  if (typeof zone !== "string" || !ZONE.test(zone)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { ...SHAPE, timeZone: zone });
  } catch {
    return null;
  }
}

/** The date at an instant, as YYYY-MM-DD. The parts are read one by one:
 *  the order and the separators a locale would give are not a promise. */
function dateAt(calendar: Intl.DateTimeFormat, at: number): string {
  let year = "";
  let month = "";
  let day = "";
  for (const part of calendar.formatToParts(at)) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  return `${year.padStart(4, "0")}-${month}-${day}`;
}

/**
 * The first second of the next date, or null if it cannot be found.
 *
 * Found by halving, on whole seconds (a date never changes between two), so
 * that it lands exactly on the change and gives the same answer however
 * often it is asked. That also takes care of the nights a time-zone table
 * would be needed for: where the clocks go forward at midnight there is no
 * 00:00 and the day starts at 1:00, and the answer is that instant.
 */
function nextDateAt(calendar: Intl.DateTimeFormat, now: number): number | null {
  const today = dateAt(calendar, now);
  let last = Math.floor(now / 1000); // still today
  let ahead = last + SPAN_SEC;
  // A day longer than the span has happened (an island moving across the
  // date line). The search is moved on, a few times at the most.
  for (let widened = 0; dateAt(calendar, ahead * 1000) === today; widened++) {
    if (widened === 3) return null;
    last = ahead;
    ahead += SPAN_SEC;
  }
  while (ahead - last > 1) {
    const middle = last + Math.floor((ahead - last) / 2);
    if (dateAt(calendar, middle * 1000) === today) last = middle;
    else ahead = middle;
  }
  return ahead * 1000;
}

export interface Day {
  /** The date the call is counted under: the person's own, or UTC's when
   *  their zone is not known. */
  day: string;
  /** The instant that date ends for them, as an ISO string. Left out when it
   *  could not be worked out: it is information, and a call is never refused
   *  or failed for the want of it. */
  resetsAt?: string;
  /** The same, as whole seconds from the server's `now`. The browser counts
   *  from this, so that a clock set wrong on the device does not matter. */
  resetsIn?: number;
}

/** The years a date is written in with four digits: from the first instant
 *  of the year 1 to the last of 9999. */
const YEAR_1 = -62_135_596_800_000;
const YEAR_10000 = 253_402_300_800_000;

/**
 * The day for one request, from the zone its browser named and one reading
 * of the clock. It does not throw: anything unexpected gives UTC's date and
 * no reset time.
 */
export function dayFor(zone: unknown, now: number): Day {
  // A clock reading that is not one is read again from the clock. That is
  // anything that is not a number, and any number no clock gives: one past
  // the end of time as a date can hold it threw, from the very line that is
  // here for when everything else has.
  const at =
    typeof now === "number" && now >= YEAR_1 && now < YEAR_10000
      ? now
      : Date.now();
  try {
    const calendar = calendarFor(zone) ?? UTC_DAY;
    const day = dateAt(calendar, at);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error("not a date");
    const ends = nextDateAt(calendar, at);
    if (ends === null || !(ends > at) || ends - at > 4 * SPAN_SEC * 1000) {
      return { day };
    }
    return {
      day,
      resetsAt: new Date(ends).toISOString(),
      resetsIn: Math.max(1, Math.ceil((ends - at) / 1000)),
    };
  } catch {
    return { day: new Date(at).toISOString().slice(0, 10) };
  }
}

/**
 * The week for one request: the person's own, Monday to Sunday. `day` is
 * the date of its Monday (what the week's count is kept under), and it ends
 * at the first instant of the next Monday on their clock.
 *
 * Built from dayFor, one date at a time, so every rule about dates holds
 * for weeks as well: named zones only, the nights the clocks change, UTC
 * when the zone is not known. Like dayFor it does not throw, and gives no
 * reset time when one cannot be worked out.
 */
export function weekFor(zone: unknown, now: number): Day {
  const today = dayFor(zone, now);
  const date = new Date(`${today.day}T00:00:00Z`);
  // Monday is 0, Sunday 6.
  const into = (date.getUTCDay() + 6) % 7;
  const monday = new Date(date.getTime() - into * 86_400_000)
    .toISOString()
    .slice(0, 10);
  // Step from one midnight to the next until Monday's.
  let at = now;
  let step = today;
  for (let left = 7 - into; left > 0; left--) {
    if (!step.resetsAt) return { day: monday };
    at = Date.parse(step.resetsAt);
    if (left > 1) step = dayFor(zone, at);
  }
  const from =
    typeof now === "number" && Number.isFinite(now) ? now : Date.now();
  if (!(at > from)) return { day: monday };
  return {
    day: monday,
    resetsAt: new Date(at).toISOString(),
    resetsIn: Math.max(1, Math.ceil((at - from) / 1000)),
  };
}

/** The zone a request named. Node gives header names in lower case, and a
 *  header sent twice arrives as a list. */
export function zoneOf(req: { headers?: Record<string, unknown> }): unknown {
  const named = req.headers?.["x-lumi-zone"];
  return Array.isArray(named) ? named[0] : named;
}
