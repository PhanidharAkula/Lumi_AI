/** Small text helpers shared by the screens. */

/**
 * Every number and date on screen is written the way the sentences around
 * it are: in English. Left to the device's own language, a count read
 * "12.000", "2,00,000" or in other digits, and a day "on Freitag", in the
 * middle of an English sentence and beside figures written out plainly.
 */
export const LOCALE = "en-US";

export const plural = (n: number, one: string, many: string) =>
  n === 1 ? one : many;

/** A count as it is written here: "12,000". */
export const count = (n: number) => Math.round(n).toLocaleString(LOCALE);

/** "in 3 hours", "tomorrow", "on Friday", "on Dec 4": when something comes due. */
export function whenLabel(at: number, now: number = Date.now()): string {
  const diff = at - now;
  if (diff <= 0) return "now";
  const minutes = Math.round(diff / 60_000);
  if (minutes < 60) return `in ${Math.max(1, minutes)} min`;

  const startOfToday = new Date(now);
  startOfToday.setHours(0, 0, 0, 0);
  const dayIndex = Math.floor((at - startOfToday.getTime()) / 86_400_000);
  if (dayIndex === 0) {
    const hours = Math.round(minutes / 60);
    return `in ${hours} ${plural(hours, "hour", "hours")}`;
  }
  if (dayIndex === 1) return "tomorrow";
  const date = new Date(at);
  if (dayIndex < 7) {
    return `on ${date.toLocaleDateString(LOCALE, { weekday: "long" })}`;
  }
  return `on ${date.toLocaleDateString(LOCALE, {
    month: "short",
    day: "numeric",
  })}`;
}

/** "Nov 26" or "Nov 26, 2025" when it isn't this year. */
export function shortDate(input: string | number | null | undefined): string {
  if (!input) return "";
  const d = new Date(input);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(LOCALE, {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  });
}

type When = string | number | null | undefined;

/**
 * How to write the dates of one list: short ("Nov 29") while every one of
 * them is from this year, and each with its year ("Nov 29, 2026") as soon
 * as one is not. A list with some years and some without read as two kinds
 * of date (the owner saw it on Progress).
 */
export function datesFor(all: When[]): (input: When) => string {
  const year = new Date().getFullYear();
  const mixed = all.some((d) => d && new Date(d).getFullYear() !== year);
  return mixed ? fullDate : shortDate;
}

/** "Nov 26, 2025", the year always there: for a table of dates that run
 *  over more than one year, where some with a year and some without read
 *  as two different kinds of date. */
export function fullDate(input: string | number | null | undefined): string {
  if (!input) return "";
  return new Date(input).toLocaleDateString(LOCALE, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function fileSize(bytes: number | null | undefined): string {
  if (!bytes) return "0 KB";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * What is said once a lot of files has been gone through: how many went in,
 * how many did not and why (each reason names its file; the first two are
 * given), and how many were in the class already. "" when there is nothing
 * to add to what was said as it happened: one file turned away and told
 * why, or nothing but files that were there already.
 */
export function uploadOutcome(
  added: number,
  refused: string[],
  already = 0
): string {
  const why = refused.slice(0, 2).join(" ");
  const there =
    already > 0
      ? `${already} ${plural(already, "was", "were")} already in this class.`
      : "";
  if (added === 0) {
    if (refused.length === 0) return "";
    if (refused.length === 1) return there ? `${why} ${there}` : "";
    return [`${refused.length} files were not added.`, why, there]
      .filter(Boolean)
      .join(" ");
  }
  const went = `${added} ${plural(added, "file", "files")} added`;
  if (refused.length === 0) return there ? `${went}. ${there}` : went;
  return [
    `${went}, ${refused.length} ${plural(refused.length, "was", "were")} not.`,
    why,
    there,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * What Today says before anything else: the time of day on this device's
 * clock, and the person's first name when there is one.
 */
export function greeting(at: Date, name = ""): string {
  const hour = at.getHours();
  const part =
    hour >= 5 && hour < 12
      ? "Good morning"
      : hour >= 12 && hour < 17
        ? "Good afternoon"
        : "Good evening";
  const who = name.trim();
  return who ? `${part}, ${who}.` : `${part}.`;
}

/**
 * What a review came to, in one sentence: "You got 12, found 3 hard and
 * forgot 1." Only what happened is said, and a clean run says so.
 */
export function sessionTally(
  marks: ("again" | "hard" | "good" | "easy")[]
): string {
  const got = marks.filter((m) => m === "good" || m === "easy").length;
  const hard = marks.filter((m) => m === "hard").length;
  const forgot = marks.filter((m) => m === "again").length;
  if (marks.length === 0) return "";
  if (got === marks.length) {
    return got === 1 ? "You got it." : `You got all ${got}.`;
  }
  const parts = [
    got > 0 ? `got ${got}` : "",
    hard > 0 ? `found ${hard} hard` : "",
    forgot > 0 ? `forgot ${forgot}` : "",
  ].filter(Boolean);
  const said =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
  return `You ${said}.`;
}

/** Two names that a person would read as the same: case and the spaces
 *  around and inside them aside. */
export const sameName = (a: string, b: string) =>
  a.trim().replace(/\s+/g, " ").toLowerCase() ===
  b.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * The files something was written from, by name: one or two in full, and
 * past that the first two and how many more. "" when there are none.
 */
export function sourceNames(names: readonly string[]): string {
  const list = names.map((n) => String(n ?? "").trim()).filter(Boolean);
  if (list.length === 0) return "";
  if (list.length === 1) return list[0]!;
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list[0]}, ${list[1]} and ${list.length - 2} more`;
}

/**
 * The names of the files a saved practice test was written from. A test
 * saved before this was recorded, or one written from cards, has none.
 */
export function quizSources(data: unknown): string[] {
  const sources = (data as { sources?: unknown } | null | undefined)?.sources;
  return Array.isArray(sources)
    ? sources.filter((s): s is string => typeof s === "string" && !!s.trim())
    : [];
}
