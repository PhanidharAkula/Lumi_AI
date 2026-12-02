/**
 * Vercel serverless function - daily usage readout.
 *
 * Returns the signed-in user's shared daily allowance (used / limit /
 * remaining), in the units of cost the chat endpoint charges in, so the
 * browser can show how much of the day is left. Auth-gated; reads the same
 * counter and admin-set limit the chat endpoint enforces. Reads as the full
 * allowance (used 0) until a KV store is connected. It also says when the
 * person's day ends (`resetsAt`, and `resetsIn` seconds from now by this
 * server's clock), so the screen can say when the limit starts again.
 */
import { getAuthedUser } from "./_auth.js";
import { weekFor, zoneOf } from "./_day.js";
import { getDailyTokens, getDailyTokenLimit, planOf } from "./_ratelimit.js";

function sendJson(res: any, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "GET") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  const auth = await getAuthedUser(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, {
      error:
        auth.status === 401 ? "Please sign in." : "Usage is unavailable now.",
    });
  }

  // The person's own day (see _day.ts), from one reading of the clock: what
  // was used on it, and when it ends.
  const today = weekFor(zoneOf(req), Date.now());
  // "?fresh=1": the plan was changed a moment ago (an admin's switch, later
  // a subscription), and the limit that goes with it is wanted now, not
  // within the minute the plan is otherwise kept for. Read first, so the
  // limit below is the new plan's, and so is the next question's.
  const fresh = /[?&]fresh=1\b/.test(String(req.url ?? ""));
  const standing = await planOf(auth.userId, auth.token, fresh);
  const [used, limit] = await Promise.all([
    getDailyTokens(auth.meterId ?? auth.userId, today.day),
    getDailyTokenLimit(auth.token, auth.userId),
  ]);
  // The store could not be read. Said as that: answered as "nothing used",
  // it looked to the person as if the limit had started again hours early,
  // and the next good reading took it back.
  if (used === null) {
    return sendJson(res, 503, { error: "Usage is unavailable now." });
  }

  return sendJson(res, 200, {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    pro: standing.pro,
    day: today.day,
    resetsAt: today.resetsAt,
    resetsIn: today.resetsIn,
  });
}
