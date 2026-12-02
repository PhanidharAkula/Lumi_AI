/**
 * Which model does which work, and what that work costs.
 *
 * Everything Lumi asks of a model goes to one of two sizes. The small one
 * writes cards, tests, marks, titles and summaries, and answers questions. On
 * this app's own evals (see /evals: fifteen subjects from different majors)
 * it got every checkable answer right and matched the larger models on the
 * rest, at about a twentieth of the price and in half the time. The larger
 * one answers when a student switches on "Take more care".
 *
 * A third, larger model was tested as well. On 68 questions it answered none
 * better than the middle one, at three times the price, so it is not offered.
 *
 * Underscore-prefixed so the platform treats it as a helper, not a route.
 */

/** The model ids, overridable per deployment without a code change. */
export const MODEL = {
  small: process.env.LUMI_MODEL_SMALL || "claude-haiku-5-5",
  medium: process.env.LUMI_MODEL_MEDIUM || "claude-sonnet-5-5",
} as const;

export type Effort = "low" | "medium" | "high";

/* ── How a question is answered ──────────────────────────────────────────── */

export type ModeId = "quick" | "careful";

export interface Mode {
  id: ModeId;
  model: string;
  effort: Effort;
  /** Ceiling on one answer, hidden reasoning included. Not a target. */
  maxTokens: number;
  /**
   * How fast the mode uses the daily allowance next to an ordinary answer,
   * as a round number a person can hold in their head. The allowance itself
   * is charged by what each answer really cost; this is the typical ratio
   * measured on the evals (12 to 21 times, depending on the question).
   */
  weight: number;
}

export const MODES: Record<ModeId, Mode> = {
  // The everyday answer. At "medium" the small model works a thing out
  // before it writes: measured on the stress evals (2026-12-02), checking a
  // student's working with one slip went from 1 right in 3 to 8 in 8, the
  // tutoring conversations from 62% good to 69% and the chat rules from 88%
  // kept to 94%, for about a third more an answer ($0.00014 to $0.00019)
  // and a first word about 0.6 s later.
  quick: {
    id: "quick",
    model: MODEL.small,
    effort: "medium",
    maxTokens: 6_000,
    weight: 1,
  },
  // "Take more care" in the message box. The same ceiling as an ordinary
  // answer: of 203 answers in this mode on the evals the longest was 1,013
  // tokens, and a higher ceiling only raised what one request could cost.
  // At "medium" for the same reason as the everyday answer, and at the same
  // price here: on the seven hardest tutoring cases (2026-12-02) it was good
  // in 15 of 21 against 13 at "low", for $0.0031 an answer either way.
  careful: {
    id: "careful",
    model: MODEL.medium,
    effort: "medium",
    maxTokens: 6_000,
    weight: 20,
  },
};

export const DEFAULT_MODE: ModeId = "quick";

export const isMode = (value: unknown): value is ModeId =>
  typeof value === "string" && Object.hasOwn(MODES, value);

/* ── Web search ──────────────────────────────────────────────────────────── */

/**
 * The search tool a model is given. The newer version has the model write
 * code that sifts the results before it reads them. It is documented for the
 * larger models, and there it pays: on the evals the sifted results came to
 * about 1,200 tokens a search, against 8,400 unsifted.
 *
 * The small model is sent the plain version. On the evals' seven search
 * questions it was right every time with either, at the same speed. With the
 * newer one it left a scrap of the tool's own markup in one answer of seven;
 * with the plain one, in none of fourteen. The plain version also reports
 * which page each sentence came from, which _sources.ts relies on.
 */
export const searchTool = (model: string): string =>
  model.startsWith("claude-haiku")
    ? "web_search_20250305"
    : "web_search_20260209";

/**
 * How many searches one question may run. Each costs a cent before a word of
 * its results is read. With a limit of four, none of 21 answers on the evals
 * was better for a third or fourth search; with two, both models still got
 * all seven questions right.
 */
export const MAX_SEARCHES = 2;

/* ── Prices ──────────────────────────────────────────────────────────────── */

/** Dollars per million tokens. */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  /** Some models charge a multiple of every rate once the prompt is long. */
  longPrompt?: { over: number; times: number };
}

/** The published price list, checked 2026-11-26. */
const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": {
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    cacheWrite5m: 0.125,
    cacheWrite1h: 0.2,
    longPrompt: { over: 100_000, times: 5 },
  },
  "claude-sonnet-5-5": {
    input: 2,
    output: 10,
    cacheRead: 0.1,
    cacheWrite5m: 2.5,
    cacheWrite1h: 4,
  },
  // Not used by default. Listed so that pointing a size at it by environment
  // variable is charged correctly.
  "claude-opus-5-5": {
    input: 4,
    output: 20,
    cacheRead: 0.2,
    cacheWrite5m: 5,
    cacheWrite1h: 8,
  },
};

/** A model missing from the list is charged as the dearest one in it, so a
 *  configuration mistake costs the person allowance, never the owner money
 *  that went unmetered. */
const DEAREST = PRICES["claude-opus-5-5"]!;

/** One web search, on top of the tokens its results add to the prompt. */
const SEARCH_USD = 0.01;

/**
 * The unit the daily allowance is counted in: the price of one input token of
 * the larger model. So an allowance of 500,000 is at most one dollar of use
 * a day, whatever mix of modes and features it is spent on.
 */
export const UNIT_USD = 2 / 1_000_000;

export interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation?: {
    ephemeral_5m_input_tokens?: number | null;
    ephemeral_1h_input_tokens?: number | null;
  } | null;
  server_tool_use?: { web_search_requests?: number | null } | null;
}

/** Everything that was sent to the model for one call, cached or not. */
export const promptTokens = (u: Usage | null | undefined): number =>
  (u?.input_tokens ?? 0) +
  (u?.cache_creation_input_tokens ?? 0) +
  (u?.cache_read_input_tokens ?? 0);

/** What one call cost, in dollars. */
export function costUsd(model: string, u: Usage | null | undefined): number {
  if (!u) return 0;
  const price = PRICES[model] ?? DEAREST;
  const times =
    price.longPrompt && promptTokens(u) > price.longPrompt.over
      ? price.longPrompt.times
      : 1;
  const written = u.cache_creation_input_tokens ?? 0;
  const hour = Math.min(
    written,
    u.cache_creation?.ephemeral_1h_input_tokens ?? 0
  );
  const tokens =
    (u.input_tokens ?? 0) * price.input +
    (written - hour) * price.cacheWrite5m +
    hour * price.cacheWrite1h +
    (u.cache_read_input_tokens ?? 0) * price.cacheRead +
    (u.output_tokens ?? 0) * price.output;
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  return (tokens * times) / 1_000_000 + searches * SEARCH_USD;
}

/**
 * What one call takes from the daily allowance. Rounded up to a whole unit,
 * after the arithmetic's own rounding noise is taken off: 3,500 units must
 * not become 3,501 because of a stray digit fifteen places down.
 */
export const costUnits = (model: string, u: Usage | null | undefined): number =>
  Math.ceil(Number((costUsd(model, u) / UNIT_USD).toFixed(6)));

/**
 * Allowance for text that has streamed so far, before the model reports its
 * own count. Text runs a little over three characters to a token; counting
 * four keeps this under the true figure, so a turn that completes is settled
 * upward to exactly what it cost and is never overcharged, while a turn that
 * is cut short has still paid for most of what it used.
 */
export function streamedUnits(model: string, characters: number): number {
  if (!(characters > 0)) return 0;
  return costUnits(model, { output_tokens: Math.floor(characters / 4) });
}

/** Tokens the results of one search can add to a prompt before the model
 *  has sifted them (about 8,400 on the evals). */
const SEARCH_RESULT_TOKENS = 12_000;

/**
 * How far short the size of a prompt can be counted before it is sent. The
 * estimate (_tokens.ts) was fitted to the model's own count on seventeen
 * samples in twelve scripts, and its worst miss was German prose, counted
 * 31% short: the prompt can be nearly half as long again as the estimate.
 */
const UNDERCOUNT = 1.5;

/**
 * The most a call could cost, in units, worked out before it is made: every
 * token of the prompt read at the dearest rate (a first read that is also
 * written to the cache), the reply running to its ceiling, and every search
 * used. It is what is held back from the allowance while the call is in
 * flight (see admit in _ratelimit.ts), so it errs high on purpose.
 *
 * The prompt is taken at the longest it could really be, not at its
 * estimate. That matters most where the price steps up: a prompt estimated
 * at 96,000 tokens was held at the ordinary rate, and at 101,000 by the
 * model's own count was charged at five times it, so twenty-six such calls
 * started together were all let in on a day's allowance and cost four of
 * them.
 */
export function ceilingUnits(
  model: string,
  call: { promptTokens: number; maxTokens: number; searches?: number }
): number {
  const price = PRICES[model] ?? DEAREST;
  const searches = call.searches ?? 0;
  const read = Math.ceil(call.promptTokens * UNDERCOUNT);
  const prompt = read + searches * SEARCH_RESULT_TOKENS;
  // A searched answer reads its prompt again for every step of the search
  // (the question, each search, each sifting of results), and the count it
  // is charged by is the sum of them all: 30,837 tokens for a prompt of
  // 7,351 with one search, on the evals. costUsd tests THAT sum against
  // the price step, so this must too, or a call is held at one rate and
  // charged at five times it.
  const again = searches ? (2 * searches + 1) * read : 0;
  const times =
    price.longPrompt && prompt + again > price.longPrompt.over
      ? price.longPrompt.times
      : 1;
  const usd =
    ((prompt * price.cacheWrite5m +
      again * price.cacheRead +
      call.maxTokens * price.output) *
      times) /
      1_000_000 +
    searches * SEARCH_USD;
  return Math.ceil(Number((usd / UNIT_USD).toFixed(6)));
}

/**
 * What a person may use in a week, by plan, in the same units of cost: six
 * cents of use a week on the free plan, thirty on Pro (five times as much). The week is the
 * person's own, Monday to Sunday (see weekFor in _day.ts). These replaced a
 * daily figure an admin set with a slider.
 */
export const FREE_WEEK = 30_000;
export const PRO_WEEK = 150_000;

/* ── Listening to an answer ──────────────────────────────────────────────── */

/**
 * How long a Pro account may listen in a week, in seconds of speech: ten
 * minutes. Sized from the voice service's Creator plan, which gives the
 * whole app about 100 to 200 minutes of speech a month depending on the
 * voice model: at ten minutes a week each, about five people on Pro fit in
 * it. Raise the plan there before raising this, or before Pro is sold to
 * more people than that.
 */
export const LISTEN_WEEK_SEC = 600;
/** Speech is counted before it is made, from the length of the text: about
 *  fifteen characters a second at a tutor's pace. */
export const SPEECH_CHARS_PER_SEC = 15;
/** The most text read aloud in one go: about six minutes. A longer answer is
 *  read up to the end of the last sentence that fits. */
export const MAX_SPEAK_CHARS = 5_400;

/** The most one person can cost in a week at a given allowance, in dollars. */
export const ceilingUsd = (allowance: number): number => allowance * UNIT_USD;
