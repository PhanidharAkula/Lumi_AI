/**
 * Vercel serverless function - how many times Lumi has been asked, for the
 * admin overview.
 *
 * Every call the chat endpoint lets in is counted by its kind (see countCall
 * in _ratelimit.ts). This reads those counts back, for an admin only. What a
 * person asked for (a question, a set of cards, a test, marking) is told
 * apart from the housekeeping calls made on their behalf (a chat's title,
 * the notes of a long conversation).
 */
import { getAuthedUser } from "./_auth.js";
import { callCounts, isAdmin } from "./_ratelimit.js";

/** The calls a person asks for themselves. */
const ASKED = ["chat", "cards", "answer_cards", "test", "mark"];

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
    return sendJson(res, auth.status, { error: "Please sign in." });
  }
  if (!(await isAdmin(auth.userId, auth.token))) {
    return sendJson(res, 403, { error: "This is for admins." });
  }
  const counts = await callCounts();
  if (!counts) {
    return sendJson(res, 503, { error: "The counts are unavailable now." });
  }
  const kinds = counts.kinds;
  const asked = ASKED.reduce((sum, kind) => sum + (kinds[kind] ?? 0), 0);
  const all = Object.values(kinds).reduce((sum, n) => sum + n, 0);
  return sendJson(res, 200, {
    since: counts.since,
    total: asked,
    questions: kinds.chat ?? 0,
    cards: (kinds.cards ?? 0) + (kinds.answer_cards ?? 0),
    tests: kinds.test ?? 0,
    marked: kinds.mark ?? 0,
    behind: all - asked,
  });
}
