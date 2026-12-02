/**
 * What the browser knows about how Lumi answers and what it costs. Which
 * model stands behind an answer, and what each one really costs, is the
 * server's business (api/_models.ts); the numbers here are checked against it
 * by a test.
 */

/** An ordinary answer, or one with "Take more care" switched on. */
export type ModeId = "quick" | "careful";

/** How many times faster a careful answer uses the daily allowance. */
export const CAREFUL_WEIGHT = 20;

/**
 * What one unit of the daily allowance is worth in dollars: the price of one
 * input token of the larger model. An allowance of 500,000 is therefore at
 * most a dollar of use a day for one person.
 */
export const UNIT_USD = 2 / 1_000_000;

/**
 * What an ordinary answer uses of the day's allowance, about. From the
 * evals. Said beside the day's figures, so that "12,000 of 200,000" means
 * something to the person reading it.
 */
export const ORDINARY_ANSWER = 100;

/**
 * What a person may use in a week, by plan, in the units above: six cents of
 * use a week on the free plan, thirty on Pro. The server decides (FREE_WEEK
 * and PRO_WEEK in api/_models.ts); these are for the words on screen, and a
 * test keeps the two the same.
 */
export const WEEKLY = {
  free: 30_000,
  pro: 150_000,
} as const;
