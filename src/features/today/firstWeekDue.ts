/** How long after an account is made the guide is offered. */
const FIRST_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** Whether the guide is still for this account: made within the week, and
 *  not finished or put away. Pure, so it can be tested. */
export function guideIsDue(
  createdAt: string | null | undefined,
  kept: unknown,
  now: number
): boolean {
  if (kept === "done") return false;
  const made = createdAt ? Date.parse(createdAt) : NaN;
  if (!Number.isFinite(made)) return false;
  return now - made >= 0 && now - made < FIRST_WEEK_MS;
}
