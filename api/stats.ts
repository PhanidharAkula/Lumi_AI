/**
 * Vercel serverless function - how many times Lumi has been asked, for the
 * admin overview.
 *
 * Every call the chat endpoint lets in is counted by its kind (see countCall
 * in _ratelimit.ts). This reads those counts back, for an admin only. What a
 * person asked for (a question, a set of cards, a test, marking) is told
 * apart from the housekeeping calls made on their behalf (a chat's title,
 * the notes of a long conversation).
 *
 * POST is the admin's work on one person or many (Admin, People):
 *   { use: [account ids] }  what each has cost Lumi this week, in units
 *   { giveBack: account id } their week's allowance given back
 */
import { getAuthedUser } from "./_auth.js";
import {
  callCounts,
  giveWeekBack,
  isAdmin,
  costThisWeek,
} from "./_ratelimit.js";

const ID = /^[0-9a-f-]{36}$/i;

/** The calls a person asks for themselves. */
const ASKED = ["chat", "cards", "answer_cards", "test", "mark"];

function sendJson(res: any, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

/** The body of a POST, parsed by the platform or read here (the dev
 *  server does not parse it). At most 512 KB: a list of ids. */
async function readBody(req: any): Promise<any> {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 512 * 1024) throw new Error("too large");
  }
  return raw ? JSON.parse(raw) : {};
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "GET" && req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }
  const auth = await getAuthedUser(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, { error: "Please sign in." });
  }
  if (!(await isAdmin(auth.userId, auth.token))) {
    return sendJson(res, 403, { error: "This is for admins." });
  }

  if (req.method === "POST") {
    let body: any;
    try {
      body = await readBody(req);
    } catch {
      return sendJson(res, 400, { error: "Invalid request body" });
    }
    if (Array.isArray(body?.use)) {
      const ids = body.use.filter(
        (id: unknown) => typeof id === "string" && ID.test(id)
      );
      const use = await costThisWeek(ids);
      return use
        ? sendJson(res, 200, { use })
        : sendJson(res, 503, { error: "Use is unavailable now." });
    }
    if (typeof body?.giveBack === "string" && ID.test(body.giveBack)) {
      const outcome = await giveWeekBack(body.giveBack);
      return outcome === "failed"
        ? sendJson(res, 503, { error: "The allowance could not be reached." })
        : sendJson(res, 200, { outcome });
    }
    return sendJson(res, 400, { error: "Invalid request body" });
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
