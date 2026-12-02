/**
 * Vercel serverless function - a message sent from Lumi's Help page, emailed
 * to the support inbox.
 *
 * The browser saves the message itself (support_tickets) and then calls this
 * with its id. Nothing in the email comes from the call: the message is read
 * back from the database with the person's own sign-in, so only their own
 * message can be read, and only one written in the last few minutes is
 * sent, once (see supportMailAllowed). The route cannot be used to send any
 * other mail.
 *
 * It goes out through Brevo (BREVO_API_KEY), from help@ to the support
 * address, with Reply-To set to the person: in the Brevo inbox, Reply
 * writes to them.
 * Without the key it does nothing and says so; the message is saved either
 * way and shows in Admin, Messages.
 */
import { getAuthedUser } from "./_auth.js";
import { supportMailAllowed } from "./_ratelimit.js";

const SUPPORT = "support@studywithlumi.com";
/** Who these emails come from: an address on the same (authenticated)
 *  domain that is not the inbox's own. Sent from support@ to support@, Brevo
 *  took them for mail the inbox had sent itself and left them out of
 *  Conversations (seen 2 Dec 2026). No mailbox is needed for it: replies go
 *  to the person, by Reply-To. */
const FROM = "help@studywithlumi.com";
/** How old a message may be and still be emailed: the call comes straight
 *  after it is saved. */
const FRESH_MS = 10 * 60_000;
const ID = /^[0-9a-f-]{36}$/i;
const KIND: Record<string, string> = {
  general: "Question",
  bug: "Problem",
  feature: "Idea",
  account: "Account",
  other: "Other",
};

function sendJson(res: any, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

async function readBody(req: any): Promise<any> {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") return JSON.parse(req.body || "{}");
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 4096) throw new Error("too large");
  }
  return raw ? JSON.parse(raw) : {};
}

const escape = (text: string) =>
  text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

interface Ticket {
  id: string;
  user_id: string;
  email: string | null;
  category: string;
  subject: string;
  message: string;
  created_at: string;
}

/**
 * The email as the support inbox shows it: their words, and nothing else.
 * Whatever is in it is quoted back to them under the reply, so it holds
 * nothing meant for us (it used to say "Reply to answer them directly" and
 * link to Admin, and the person read both under the answer). Who they are is
 * in the sender's name and Reply-To, and Brevo shows their contact beside it.
 */
export function supportEmail(ticket: Ticket, name: string) {
  const kind = KIND[ticket.category] ?? "Message";
  const who = name || ticket.email || "Someone";
  // One line: a subject written past the form (straight into the table)
  // could hold a line break, and a mail header cannot.
  const subject = `${kind}: ${ticket.subject}`
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200);
  const text = ticket.message;
  const html = `<div style="font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:23px;color:#162341;white-space:pre-wrap;">${escape(ticket.message)}</div>`;
  return { subject, text, html, who };
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }
  const auth = await getAuthedUser(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, { error: "Please sign in." });
  }
  let id = "";
  try {
    const body = await readBody(req);
    id = typeof body?.id === "string" ? body.id : "";
  } catch {
    return sendJson(res, 400, { error: "Invalid request body" });
  }
  if (!ID.test(id))
    return sendJson(res, 400, { error: "Invalid request body" });

  const key = process.env.BREVO_API_KEY;
  if (!key) {
    // Said in the server's log: without it, nothing showed why no email
    // came. Saved all the same: it shows in Admin, Messages.
    console.warn("[support] BREVO_API_KEY is not set: nothing was emailed");
    return sendJson(res, 200, { sent: false, reason: "not_configured" });
  }

  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anon =
    process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return sendJson(res, 503, { error: "Unavailable now." });
  const asThem = {
    apikey: anon,
    Authorization: `Bearer ${auth.token}`,
  };

  // Their own message, read with their own sign-in, and their name.
  let ticket: Ticket | undefined;
  let name = "";
  try {
    const [found, profile] = await Promise.all([
      fetch(
        `${url}/rest/v1/support_tickets?id=eq.${id}&user_id=eq.${auth.userId}&select=id,user_id,email,category,subject,message,created_at`,
        { headers: asThem, signal: AbortSignal.timeout(5000) }
      ),
      fetch(`${url}/rest/v1/profiles?id=eq.${auth.userId}&select=full_name`, {
        headers: asThem,
        signal: AbortSignal.timeout(5000),
      }),
    ]);
    if (!found.ok) return sendJson(res, 503, { error: "Unavailable now." });
    ticket = ((await found.json()) as Ticket[])?.[0];
    if (profile.ok) {
      const rows = (await profile.json()) as { full_name?: string }[];
      name = (rows?.[0]?.full_name ?? "").trim();
    }
  } catch {
    return sendJson(res, 503, { error: "Unavailable now." });
  }
  if (!ticket) {
    console.warn(`[support] ${id}: not found for this account`);
    return sendJson(res, 404, { error: "No such message." });
  }
  if (!(Date.now() - Date.parse(ticket.created_at) < FRESH_MS)) {
    console.warn(`[support] ${id}: older than 10 minutes, not emailed`);
    return sendJson(res, 200, { sent: false, reason: "too_old" });
  }
  const today = new Date().toISOString().slice(0, 10);
  if (!(await supportMailAllowed(auth.userId, ticket.id, today))) {
    console.warn(`[support] ${id}: already emailed, or over the day's limit`);
    return sendJson(res, 200, { sent: false, reason: "already_or_limit" });
  }

  const mail = supportEmail(ticket, name);
  try {
    const sent = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": key,
        "Content-Type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        // From help@ (see FROM), under the person's name, so the inbox shows
        // who wrote.
        sender: { name: `${mail.who} via Lumi`.slice(0, 70), email: FROM },
        to: [{ email: SUPPORT, name: "Lumi AI" }],
        ...(ticket.email
          ? { replyTo: { email: ticket.email, name: mail.who.slice(0, 70) } }
          : {}),
        subject: mail.subject,
        htmlContent: mail.html,
        textContent: mail.text,
        tags: ["help-page"],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!sent.ok) {
      const why =
        typeof sent.text === "function"
          ? await sent.text().catch(() => "")
          : "";
      console.error("[support] Brevo refused:", sent.status, why.slice(0, 300));
      return sendJson(res, 502, { sent: false, reason: "refused" });
    }
  } catch (err) {
    console.error("[support] Brevo unreachable:", (err as Error)?.message);
    return sendJson(res, 502, { sent: false, reason: "unreachable" });
  }
  // Only the message's id is logged, never who wrote it or what they wrote.
  console.info(`[support] ${id}: handed to Brevo`);
  return sendJson(res, 200, { sent: true });
}
