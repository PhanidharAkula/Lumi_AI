/**
 * AI service - how the browser asks Lumi's server for anything a model does.
 *
 * The API key is never in the browser, and neither are the instructions: a
 * request names a job and carries the facts for it, and the server decides
 * what to ask of which model (api/_jobs.ts). This module sends the request
 * and reads the reply, streamed or whole.
 */

import { supabase } from "@shared/lib/supabaseClient";
import { LIMIT_USED, said, startsAgain } from "@shared/lib/budget";
import { deviceZone } from "@shared/lib/zone";
import { isDemo } from "@data/demo/mode";
import { demoReply, demoTitle } from "@data/demo/chat";
import type { ModeId } from "@data/modes";

const API_URL = "/api/chat";

/* Vercel rejects a request body over 4.5 MB before the function runs, and the
   browser only sees a generic failure. Checking here turns that into a message
   the person can act on (fewer files, fewer pages). */
const MAX_REQUEST_BYTES = 4_300_000;
const TOO_LARGE =
  "That's too much material for one message. Attach fewer files or pages and try again.";

type Role = "user" | "assistant";
export type ContentPart =
  | { type: "text"; text: string }
  | { type: "image"; dataUrl: string };
export interface ChatMessage {
  role: Role;
  content: string | ContentPart[];
}
export interface UploadedFile {
  name?: string;
  type?: string;
  base64?: string;
  text?: string | null;
  /** Extra vision images (e.g. rendered PDF pages) sent alongside the text. */
  images?: { type?: string; base64?: string }[];
}
export interface AIResult {
  text: string | null;
  error: string | null;
  errorType?: "quota" | "api" | "aborted";
  /** Why the model stopped. "max_tokens" means the reply ran out of room. */
  stop?: string | null;
  /** How many tokens the request sent, as the server counted them. */
  prompt?: number;
}

/* ------------------------------- Helpers --------------------------------- */

/**
 * The model-facing text of a student's turn: their class material, any
 * documents they uploaded, then what they wrote. Long material goes first and
 * the question last, which is where a model answers best from.
 *
 * Used for BOTH the outgoing turn and when that turn is replayed as history
 * (see Chat.tsx), so the two are byte-identical. Prompt caching is a
 * byte-exact prefix match: any drift here (a tag, a blank line, trailing
 * whitespace) makes the next turn miss the cache and pay to re-read the whole
 * conversation.
 */
export function formatUserTurn(
  message: string,
  context = "",
  files: { name?: string; text?: string | null }[] = []
): string {
  const parts: string[] = [];
  if (context && context.trim()) {
    parts.push(`<study_material>\n${context.trim()}\n</study_material>`);
  }
  for (const file of files || []) {
    if (file?.text) {
      const name = (file.name || "document").replace(/"/g, "'");
      parts.push(
        `<uploaded_document name="${name}">\n${file.text.trim()}\n</uploaded_document>`
      );
    }
  }
  const text = (message || "").trim();
  if (text) parts.push(text);
  return parts.join("\n\n");
}

/** The images in a set of files, as parts of a message. */
export function imageParts(files: UploadedFile[] = []): ContentPart[] {
  const images: ContentPart[] = [];
  for (const file of files || []) {
    if (file.base64 && file.type && file.type.startsWith("image/")) {
      images.push({ type: "image", dataUrl: file.base64 });
    }
    for (const img of file.images || []) {
      if (img?.base64) images.push({ type: "image", dataUrl: img.base64 });
    }
  }
  return images;
}

/** Build a valid message list (first message must be user). */
function buildMessages(
  history: ChatMessage[],
  userContent: string | ContentPart[]
): ChatMessage[] {
  const msgs: ChatMessage[] = (Array.isArray(history) ? history : [])
    .filter((m) => m && m.role && m.content != null)
    .map((m) => ({
      role: m.role === "assistant" ? "assistant" : "user",
      content: m.content,
    }));

  const last = msgs[msgs.length - 1];
  const dupe =
    last &&
    last.role === "user" &&
    typeof last.content === "string" &&
    typeof userContent === "string" &&
    last.content === userContent;
  if (!dupe) msgs.push({ role: "user", content: userContent });

  // The API requires the conversation to start with a user turn.
  while (msgs.length && msgs[0]!.role !== "user") msgs.shift();
  if (!msgs.length) msgs.push({ role: "user", content: userContent });
  return msgs;
}

async function postJson(
  body: unknown,
  signal?: AbortSignal
): Promise<Response> {
  // Attach the user's Supabase access token so the server can confirm the
  // request is from a signed-in user ( /api/chat rejects anonymous calls).
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (session?.access_token) {
    headers.Authorization = `Bearer ${session.access_token}`;
  }
  // The zone this device is in: the day's limit is counted by the person's
  // own day (see api/_day.ts).
  const zone = deviceZone();
  if (zone) headers["X-Lumi-Zone"] = zone;
  const payload = JSON.stringify(body);
  // Counted in bytes as it will be sent: a character outside plain English
  // takes two or three, so a page of Chinese notes is far larger than its
  // length suggests.
  if (
    payload.length > MAX_REQUEST_BYTES ||
    (payload.length > MAX_REQUEST_BYTES / 3 &&
      new Blob([payload]).size > MAX_REQUEST_BYTES)
  ) {
    return new Response(JSON.stringify({ error: TOO_LARGE }), {
      status: 413,
      headers: { "Content-Type": "application/json" },
    });
  }
  return fetch(API_URL, {
    method: "POST",
    headers,
    body: payload,
    signal,
  });
}

/**
 * Tell the usage readouts what a call spent. When the server said how much,
 * they keep the count themselves; when it didn't (the call failed
 * part-way), they ask the server.
 *
 * `used` is the day's whole count as the server's store had it once the
 * call was settled. Where it is given, it is shown as it stands, and the
 * call's own `units` are not added to anything: a call is charged as it
 * goes, so a count read while it was answering already had part of it.
 */
function reportUsage(units?: number, day?: string, used?: number): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    typeof units === "number"
      ? // With the date it was charged to, so it goes to that day's count
        // and to no other.
        new CustomEvent("lumi:usage", { detail: { units, day, used } })
      : new Event("lumi:usage")
  );
}

/** A figure a reply may carry, or nothing when it is not one. */
const figure = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/* ------------------------------- Public API ------------------------------ */

type OnToken = (token: string, opts?: { reset?: boolean }) => void;

/**
 * A reply that has been silent for this long is not coming. The longest
 * silence in a healthy one is the wait for its first word, which ran to 15
 * seconds on the evals (a careful answer that searches first). Without a
 * limit, a connection that dies quietly leaves the screen waiting for ever.
 */
export const STALL_MS = 90_000;
const STALLED = "Lumi stopped responding. Check your connection and try again.";

/**
 * Was the request refused because the day's limit is used up? Only on the
 * server's own word for it. A refusal that gives no reason used to be read
 * as that too; but one can come from in front of the server (the host
 * turning away a burst of requests), and "You've used today's limit" then
 * sent someone away until midnight who had only to try again.
 */
const usedUp = (status: number, body: { code?: unknown }) =>
  status === 429 && body.code === "budget_exhausted";

/** `work`, or a rejection as soon as `signal` fires, whichever is first. */
function unlessAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () =>
      reject(new DOMException("The request was aborted.", "AbortError"));
    if (signal.aborted) {
      // Nobody is waiting for `work` any more, but it still ends, and an
      // ending nobody hears is reported by the browser as an uncaught error.
      work.catch(() => {});
      return abort();
    }
    signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => {
      signal.removeEventListener("abort", abort);
    });
  });
}

/**
 * Send a job whose reply streams back. Calls `onToken` for each piece of
 * text. Used by the conversation, by card and test writing, and by marking.
 */
export async function streamJob(
  body: Record<string, unknown>,
  onToken: OnToken,
  signal?: AbortSignal
): Promise<AIResult> {
  let complete = "";
  // One signal for both ways a reply ends early: the person stops it, or it
  // goes quiet for too long.
  const control = new AbortController();
  const stopped = () => control.abort();
  if (signal?.aborted) control.abort();
  else signal?.addEventListener("abort", stopped, { once: true });
  let stalled = false;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  const alive = () => {
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      stalled = true;
      control.abort();
    }, STALL_MS);
  };
  alive();
  try {
    const response = await unlessAborted(
      postJson(body, control.signal),
      control.signal
    );
    alive();

    if (!response.ok || !response.body) {
      const data = await response.json().catch(() => ({}) as any);
      // The day's limit is one of three reasons for this status. The other
      // two (asking too fast, another answer still being written) pass in
      // a moment, and trying again is the right thing to do about them.
      const limit = usedUp(response.status, data);
      // A used-up day says when it starts again. The server sends the
      // instant and this side reads it off the person's own clock: the
      // server cannot know what that clock says. One sentence, built here,
      // for every screen that shows a refusal.
      const message = limit
        ? said(data.error || LIMIT_USED, startsAgain(data.resetsAt))
        : data.error ||
          "Lumi couldn't respond just now. Please try again in a moment.";
      // A refusal by the allowance means the count on screen is behind.
      if (response.status === 429) reportUsage();
      return {
        text: null,
        error: message,
        errorType: limit ? "quota" : "api",
      };
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let sawDone = false;
    let done: {
      units?: number;
      day?: string;
      used?: number;
      prompt?: number;
      stop?: string | null;
    } = {};

    while (true) {
      const { done: ended, value } = await unlessAborted(
        reader.read(),
        control.signal
      );
      if (ended) break;
      alive();
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? ""; // keep the trailing partial line
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const data = trimmed.slice(5).trim();
        if (!data) continue;
        if (data === "[DONE]") {
          sawDone = true;
          continue;
        }
        try {
          const parsed = JSON.parse(data);
          if (parsed.clearPreamble) {
            // Server flagged a web search: the text streamed so far was a
            // preamble, not the answer. Discard it on both sides.
            complete = "";
            onToken("", { reset: true });
          } else if (parsed.text) {
            complete += parsed.text;
            onToken(parsed.text);
          } else if (parsed.done) {
            done = parsed.done;
          } else if (parsed.error) {
            reportUsage();
            return {
              text: complete || null,
              error: parsed.error,
              errorType: "api",
            };
          }
        } catch {
          /* ignore malformed SSE chunk */
        }
      }
    }

    reportUsage(done.units, done.day, figure(done.used));

    // A normal completion always ends with the server's [DONE] sentinel. If the
    // stream closed cleanly without it, the response was cut off (proxy timeout
    // or dropped connection) - surface a retryable error instead of saving a
    // silently truncated answer as if it were complete.
    if (!sawDone) {
      return {
        text: complete || null,
        error: "Lumi's reply was cut off. Please try again.",
        errorType: "api",
      };
    }
    return {
      text: complete,
      error: null,
      stop: done.stop ?? null,
      prompt: done.prompt,
    };
  } catch (error: any) {
    if (error?.name === "AbortError") {
      // The server charged for what had streamed; find out how much.
      reportUsage();
      // Gone quiet, rather than stopped by the person: say so, and keep what
      // had arrived so it can be read and the question tried again.
      if (stalled && !signal?.aborted) {
        return { text: complete || null, error: STALLED, errorType: "api" };
      }
      return { text: complete || null, error: "aborted", errorType: "aborted" };
    }
    console.error("Error calling AI:", error);
    return {
      text: null,
      error: "Couldn't reach Lumi. Please check your connection and try again.",
      errorType: "api",
    };
  } finally {
    clearTimeout(watchdog);
    signal?.removeEventListener("abort", stopped);
  }
}

/** Send a small job whose reply comes back whole. Its text is "" when it
 *  fails; `cutOff` says the reply ran into its length ceiling. */
async function wholeJob(
  body: Record<string, unknown>
): Promise<{ text: string; cutOff: boolean; declined: boolean }> {
  // The same patience as a streamed reply, where the browser can keep time.
  const patience =
    typeof AbortSignal.timeout === "function"
      ? AbortSignal.timeout(STALL_MS)
      : undefined;
  const response = await postJson(body, patience);
  if (!response.ok) {
    if (response.status === 429) reportUsage();
    return { text: "", cutOff: false, declined: false };
  }
  const data = await response.json();
  reportUsage(
    typeof data.units === "number" ? data.units : undefined,
    typeof data.day === "string" ? data.day : undefined,
    figure(data.used)
  );
  return {
    text: typeof data.text === "string" ? data.text.trim() : "",
    cutOff: data.stop === "max_tokens",
    // The model's own no, which asking again would only get again (and
    // pay for again).
    declined: data.declined === true,
  };
}

export interface ChatOptions {
  /** How carefully to answer: which model, and how much of the day's
   *  allowance an answer uses. */
  mode?: ModeId;
  /** Let Lumi search the web for this message ("Search the web" in the
   *  message box). Each search costs real money, so it is opt-in. */
  webSearch?: boolean;
}

/**
 * One turn of a conversation. `history` is every earlier turn still being
 * sent (see the compaction notes in Chat.tsx); `context` is class material
 * attached to this turn; `files` are uploads and page images.
 */
export const fetchStreamingResponse = async (
  userMessage: string,
  context = "",
  onToken: OnToken,
  signal?: AbortSignal,
  history: ChatMessage[] = [],
  files: UploadedFile[] = [],
  options: ChatOptions = {}
): Promise<AIResult> => {
  if (isDemo()) {
    const reply = await demoReply(userMessage, (t) => onToken(t), signal);
    return reply.aborted
      ? { text: reply.text || null, error: "aborted", errorType: "aborted" }
      : { text: reply.text, error: null };
  }
  // One text block, formatted exactly as history will replay it (see
  // formatUserTurn), so the next turn reads this one from the prompt cache.
  const text = formatUserTurn(userMessage, context, files);
  const images = imageParts(files);
  const userContent: string | ContentPart[] = images.length
    ? [...(text ? [{ type: "text" as const, text }] : []), ...images]
    : text;

  return streamJob(
    {
      job: "chat",
      mode: options.mode,
      webSearch: options.webSearch === true,
      messages: buildMessages(history, userContent),
    },
    onToken,
    signal
  );
};

/**
 * Fold the oldest part of a long conversation into running notes, so it can
 * keep its thread without every old turn being sent again. `priorSummary`
 * (the notes from an earlier pass) is folded in, so nothing older is lost.
 * Returns "" on failure: the caller keeps sending the full thread.
 *
 * `onDeclined` is called when the model itself would not write the notes.
 * That is not a failure to try again after the next turn: the same turns
 * would be sent, declined and paid for again, every time.
 */
export const summarizeConversation = async (
  turns: ChatMessage[],
  priorSummary = "",
  onDeclined?: () => void
): Promise<string> => {
  if (isDemo()) return "";
  try {
    const notes = await wholeJob({
      job: "summary",
      prior: priorSummary,
      turns: turns.map((m) => ({
        role: m.role,
        text:
          typeof m.content === "string"
            ? m.content
            : m.content
                .map((p) => (p.type === "text" ? p.text : "[image]"))
                .join("\n"),
      })),
    });
    if (notes.declined) onDeclined?.();
    return notes.cutOff ? wholeLines(notes.text) : notes.text;
  } catch (error) {
    console.error("Error summarizing conversation:", error);
    return "";
  }
};

/** Notes that ran out of room, back to the end of their last whole line: a
 *  half-written line would be read later as if it were a settled fact. */
function wholeLines(notes: string): string {
  const end = notes.lastIndexOf("\n");
  return end > 0 ? notes.slice(0, end).trimEnd() : notes;
}

const UNTITLED = "New conversation";

/** A name made from the question itself, for when Lumi could not be asked
 *  for one: its first few words. */
export function titleFromQuestion(question: string): string {
  const words = (question || "")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  if (words.length === 0) return UNTITLED;
  const title = words.slice(0, 7).join(" ").slice(0, 60).trim();
  const cleaned = title.replace(/[\s.,;:!?]+$/, "");
  return (cleaned || title) + (words.length > 7 ? "..." : "");
}

/** A short name for a conversation, from its first question and answer. */
export const generateConversationTitle = async (
  userMessage: string,
  aiResponse: string
): Promise<string> => {
  if (isDemo()) return demoTitle(userMessage);
  try {
    const { text } = await wholeJob({
      job: "title",
      question: userMessage,
      answer: aiResponse,
    });
    return (
      text.replace(/^["'“‘]+|["'”’.]+$/g, "").trim() ||
      titleFromQuestion(userMessage)
    );
  } catch (error) {
    console.error("Error generating conversation title:", error);
    return titleFromQuestion(userMessage);
  }
};
