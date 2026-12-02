/**
 * Vercel serverless function - every request Lumi makes of a model.
 *
 * The browser names a job (answer a question, write cards, write a test, mark
 * answers, name or summarise a conversation) and sends the facts for it. What
 * is asked of the model, which model, and how long it may answer are decided
 * here (see _jobs.ts and _models.ts), so the API key and the cost both stay
 * on the server's side of the line.
 *
 * Written to be runtime-agnostic: works on Vercel (which populates req.body)
 * and through the Vite dev middleware (which does not) - see vite.config.js.
 */
import { randomUUID } from "node:crypto";
import AI from "@anthropic-ai/sdk";
import { getAuthedUser } from "./_auth.js";
import { dayFor, weekFor, zoneOf } from "./_day.js";
import {
  addDailyTokens,
  aiPaused,
  countCall,
  noteMeter,
  stoppedFor,
  admit,
  dailyTotal,
  getDailyTokenLimit,
  planOf,
  releaseAllowance,
  returnDailyTokens,
} from "./_ratelimit.js";
import { BadRequest, planFor, promptEstimate, type Plan } from "./_jobs.js";
import {
  MAX_SEARCHES,
  ceilingUnits,
  costUnits,
  promptTokens,
  searchTool,
  streamedUnits,
} from "./_models.js";
import { sourceLine } from "./_sources.js";

// While an answer streams, charge its output against the daily allowance in
// steps of about this many characters rather than only at the end, so a
// request that is cut off part-way has still been metered.
const OUTPUT_METER_CHARS = 2000;

// Text this short, written before a search starts, is a note the model made
// to itself ("Let me check that."), not the start of the answer. It is taken
// back off the student's screen when the search begins. Anything longer is
// left alone: it is an answer that went on to look one more thing up.
const LEAD_IN_MAX = 160;

// Anti-flood burst guard (requests/min/user). The real cap is the shared weekly
// allowance (see _ratelimit, FREE_WEEK and PRO_WEEK). 0 disables it.
const CHAT_BURST = Number(process.env.LUMI_CHAT_BURST ?? 30);

/** Read + parse the JSON body whether or not the runtime pre-parsed it. */
// Bound the body so a client can't exhaust function memory with an unbounded
// upload (cost / DoS). 16 MB comfortably covers a few base64 images.
const MAX_BODY_BYTES = 16 * 1024 * 1024;

async function readBody(req: any): Promise<unknown> {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string" && req.body.length) {
    if (req.body.length > MAX_BODY_BYTES) {
      throw new Error("Request body too large");
    }
    return JSON.parse(req.body);
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === "string" ? Buffer.from(chunk) : chunk;
    total += buf.length;
    if (total > MAX_BODY_BYTES) throw new Error("Request body too large");
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res: any, status: number, payload: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(payload));
}

// User-facing copy must never reveal the AI provider, API keys, billing, or raw
// error text (e.g. a 400 "credit balance too low" or a 401 about the API key).
// Everything maps to friendly, on-brand messages; the real error is logged
// server-side only (never sent to the client).
/** Best-effort pull of the provider's raw error text. Used ONLY to classify the
 *  failure server-side; it is never sent to the client. */
function rawErrorText(err: any): string {
  return String(
    err?.error?.error?.message ?? err?.error?.message ?? err?.message ?? ""
  );
}

function friendlyError(status?: number, raw?: string): string {
  // A billing / credit-exhaustion failure arrives as a 400 whose text mentions
  // the account balance, or (when the account's own monthly limit is reached)
  // its "usage limits". Neither clears on a quick retry, so soften to "try
  // again later" - still without ever naming the provider, credits, or billing.
  if (
    raw &&
    /credit|billing|balance|payment|insufficient|usage limit/i.test(raw)
  ) {
    return "Lumi is unavailable right now. Please try again later.";
  }
  if (status === 429 || status === 503 || status === 529) {
    return "Lumi is a little busy right now. Please try again in a moment.";
  }
  return "Lumi couldn't respond just now. Please try again in a moment.";
}

const REFUSED =
  "Lumi can't help with that particular request. Try rephrasing or asking something else.";

/** Only the small model family lets a request switch its reasoning off. */
const canSkipThinking = (model: string) => model.startsWith("claude-haiku");

/** The request the model receives for a plan. */
export function toModelRequest(plan: Plan): Record<string, unknown> {
  const messages = plan.messages.map((m) => ({ ...m }));

  // A conversation is sent again in full with every question, so its prefix is
  // worth caching: a marker on the newest turn lets the next request read
  // everything up to here at a fraction of the price. One-off jobs are never
  // sent twice, and marking them would only add the cache-write surcharge.
  if (plan.job === "chat") {
    const tail = messages.at(-1)!;
    const blocks: Record<string, unknown>[] = Array.isArray(tail.content)
      ? tail.content.map((block) => ({ ...block }))
      : [{ type: "text", text: tail.content }];
    blocks[blocks.length - 1] = {
      ...blocks.at(-1),
      cache_control: { type: "ephemeral" },
    };
    tail.content = blocks;
  }

  const request: Record<string, unknown> = {
    model: plan.model,
    max_tokens: plan.maxTokens,
    // The instructions for a job never change between requests, so they are
    // cached too (when long enough to qualify) and shared by everyone.
    system: [
      { type: "text", text: plan.system, cache_control: { type: "ephemeral" } },
    ],
    messages,
    output_config: {
      effort: plan.effort,
      ...(plan.schema
        ? { format: { type: "json_schema", schema: plan.schema } }
        : {}),
    },
  };

  if (plan.noThinking && canSkipThinking(plan.model)) {
    request.thinking = { type: "disabled" };
  }

  // The model runs the search on the provider's side and weaves the results
  // into its answer; max_uses stops one question from becoming a crawl.
  if (plan.webSearch) {
    request.tools = [
      {
        type: searchTool(plan.model),
        name: "web_search",
        max_uses: MAX_SEARCHES,
      },
    ];
  }
  return request;
}

export default async function handler(req: any, res: any): Promise<void> {
  if (req.method !== "POST") {
    return sendJson(res, 405, { error: "Method not allowed" });
  }

  const apiKey = process.env.LUMI_API_KEY;
  if (!apiKey) {
    // Config problem - log it for ops, but never expose it to the user.
    console.error("[chat] API key is not configured");
    return sendJson(res, 503, {
      error: "Lumi is temporarily unavailable. Please try again soon.",
    });
  }

  // Require a signed-in user so the endpoint can't be called anonymously to
  // burn AI credits. (The API key is never exposed to the client either way.)
  const auth = await getAuthedUser(req);
  if (!auth.ok) {
    return sendJson(res, auth.status, {
      error:
        auth.status === 401
          ? "Please sign in to use Lumi."
          : "Lumi is temporarily unavailable. Please try again soon.",
    });
  }

  // Whose day this is, worked out once, here, from one reading of the clock.
  // The call is checked against this date and every charge it makes goes to
  // this date, whatever the clock says by then (see _day.ts). It is also the
  // date Lumi is told is today: it used to be told the server's, which is
  // tomorrow's or yesterday's for part of every day outside UTC.
  const today = dayFor(zoneOf(req), Date.now());
  // The count is kept under the person, not the account: see _auth.ts.
  const who = auth.meterId ?? auth.userId;

  // The week the call is counted in and charged to: the limit is weekly.
  const week = weekFor(zoneOf(req), Date.now());
  const [account, paused] = await Promise.all([
    // Read now, not from the last minute's copy: a block has to stop the
    // very next call (it took up to a minute, measured by the owner).
    planOf(auth.userId, auth.token, true),
    aiPaused(auth.token),
  ]);
  // Stopped by an admin (Admin, Controls and People): for everyone, or for
  // this one account. Before anything is read or held.
  const stopped = stoppedFor(account, paused);
  if (stopped) return sendJson(res, 403, stopped);

  let plan: Plan;
  try {
    const body = await readBody(req);
    // "Take more care" is for Pro accounts. The screen does not offer it to
    // anyone else; this is for a request that asks all the same.
    if (
      body &&
      typeof body === "object" &&
      (body as { mode?: unknown }).mode === "careful" &&
      !account.pro
    ) {
      return sendJson(res, 403, {
        code: "pro_only",
        error: "Taking more care over an answer is part of Pro.",
      });
    }
    plan = planFor(body, today.day);
  } catch (err) {
    return sendJson(res, 400, {
      error: err instanceof BadRequest ? err.message : "Invalid request body",
    });
  }

  // One daily allowance across chat, cards, tests and marking. A call is let
  // through while the person has some left, counting what their other calls
  // still in flight could cost: without that, a script could start many at
  // once and have every one admitted against the same unspent allowance.
  // No-op until a KV store is connected; fails open.
  const callId = randomUUID();
  const [allowance, standing] = await Promise.all([
    getDailyTokenLimit(auth.token, auth.userId),
    admit(
      who,
      callId,
      ceilingUnits(plan.model, {
        promptTokens: promptEstimate(plan),
        maxTokens: plan.maxTokens,
        searches: plan.webSearch ? MAX_SEARCHES : 0,
      }),
      CHAT_BURST,
      week.day
    ),
  ]);
  const refusal = standing.tooFast
    ? {
        code: "too_fast",
        error:
          "You're going a little fast for Lumi. Please wait a moment and try again.",
      }
    : standing.used >= allowance
      ? {
          code: "budget_exhausted",
          // No clock time in the sentence: this side does not know what the
          // person's clock says. The browser adds "It starts again at
          // midnight." from the instant below, read off its own clock.
          error: "You've used this week's limit for Lumi.",
          resetsAt: week.resetsAt,
          resetsIn: week.resetsIn,
        }
      : standing.used + standing.held >= allowance
        ? {
            code: "busy",
            error:
              "Lumi is still working on something else for you. Try again when it has finished.",
          }
        : null;
  if (refusal) {
    await releaseAllowance(who, callId);
    return sendJson(res, 429, refusal);
  }

  // One more call Lumi was asked to make (see the admin overview). Started
  // now and not waited for until the answer is done, so it adds no delay.
  // With it, whose allowance this account draws on (see giveWeekBack).
  const counted = Promise.all([
    countCall(plan.job),
    noteMeter(auth.userId, who, week.day),
  ]);
  try {
    await answer(res, plan, apiKey, who, week.day);
  } finally {
    // Awaited: a serverless function can be frozen the moment it returns.
    await Promise.all([releaseAllowance(who, callId), counted]);
  }
}

/** Make the call a plan describes, and send its reply back. `day` is the
 *  date the call was let in on, and the one it is charged to. */
async function answer(
  res: any,
  plan: Plan,
  apiKey: string,
  userId: string,
  day: string
): Promise<void> {
  const client = new AI({ apiKey });
  const request = toModelRequest(plan);
  const model = plan.model;

  try {
    if (plan.stream) {
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/event-stream; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("Connection", "keep-alive");
      res.setHeader("X-Accel-Buffering", "no");

      const streaming = client.messages.stream(request as any);

      // If the reader goes away (Stop, a closed tab, a dropped connection),
      // stop generating: nobody is left to read it and every further token is
      // paid for. Where the platform ends the function on disconnect instead
      // (see `supportsCancellation` in vercel.json) the upstream connection
      // drops with it, which has the same effect.
      let finished = false;
      const onClose = () => {
        if (!finished) streaming.abort();
      };
      res.on("close", onClose);

      // Metering happens as the turn goes, not only at the end: the input is
      // charged as soon as its size is known, the output in steps while it
      // streams, and the exact remainder when the turn completes. A turn that
      // is cut off has then still been charged for nearly all of what it used.
      let charged = 0;
      let pendingChars = 0;
      // The writes are not awaited one by one (that would stall the stream),
      // but they are all awaited before the function returns: a serverless
      // function can be frozen the moment it responds, and a write still in
      // flight would be lost.
      const writes: Promise<void>[] = [];
      const charge = (units: number) => {
        if (!(units > 0)) return;
        charged += units;
        writes.push(addDailyTokens(userId, units, day));
      };
      const giveBack = (units: number) => {
        if (!(units > 0)) return;
        charged -= units;
        writes.push(returnDailyTokens(userId, units, day));
      };

      // A search costs a cent whether or not anyone stays to read what it
      // found, so it is charged when it starts. Left to the settling-up at
      // the end, an answer cut off after its searches (Stop, a closed tab,
      // a script that hangs up on purpose) had paid for its first few tokens
      // and none of them: about 40 units for a call that cost a cent and
      // more, as often as the allowance would bear.
      const searchUnits = costUnits(model, {
        server_tool_use: { web_search_requests: 1 },
      });
      /** The searches charged for, by the id each began under. */
      const searched = new Set<string>();
      const searchBegan = (id: unknown) => {
        if (typeof id !== "string" || searched.has(id)) return;
        // No more than this many are run, or paid for (max_uses).
        if (searched.size >= MAX_SEARCHES) return;
        searched.add(id);
        charge(searchUnits);
      };
      /** A search that came back as an error is not paid for. */
      const searchFailed = (id: unknown) => {
        if (typeof id !== "string" || !searched.delete(id)) return;
        giveBack(searchUnits);
      };

      // What the student has on screen so far. Kept so that a note written
      // before a search can be taken back, and so that the links can be added
      // to an answer that came without any.
      let shown = "";
      streaming.on("text", (delta: string) => {
        shown += delta;
        res.write(`data: ${JSON.stringify({ text: delta })}\n\n`);
        pendingChars += delta.length;
        if (pendingChars >= OUTPUT_METER_CHARS) {
          charge(streamedUnits(model, pendingChars));
          pendingChars = 0;
        }
      });

      // What this request sent, by the model's own count: its first read.
      // The count at the end of a searched answer is the sum of every read
      // the search loop made, two to four times this.
      let sent = 0;
      streaming.on("streamEvent", (event: any) => {
        if (event?.type === "message_start") {
          sent = promptTokens(event.message?.usage);
          charge(
            costUnits(model, { ...event.message?.usage, output_tokens: 0 })
          );
          return;
        }
        if (event?.type !== "content_block_start") return;
        const block = event.content_block;
        // Both kinds of search tool report a search this way: its start by
        // name, then what it found (or that it failed) under the same id.
        if (block?.type === "server_tool_use" && block.name === "web_search") {
          searchBegan(block.id);
        }
        if (block?.type === "web_search_tool_result") {
          if (Array.isArray(block.content)) searchBegan(block.tool_use_id);
          else searchFailed(block.tool_use_id);
        }
        // A search is starting. This goes by the event, not by the wording of
        // what came before it, so it holds in any language. (The text was
        // still written and is still paid for.)
        if (
          block?.type === "server_tool_use" &&
          shown.length > 0 &&
          shown.length <= LEAD_IN_MAX
        ) {
          shown = "";
          res.write(`data: ${JSON.stringify({ clearPreamble: true })}\n\n`);
        }
      });

      try {
        const final = await streaming.finalMessage();
        const usage = (final as any)?.usage;
        // A safety refusal returns HTTP 200 with stop_reason "refusal" and
        // little or no text. Surface a friendly error so the client never
        // saves a blank or partial answer as a real reply.
        if ((final as any)?.stop_reason === "refusal") {
          res.write(`data: ${JSON.stringify({ error: REFUSED })}\n\n`);
        }
        // A searched answer that names no page gets the ones it cited. Only
        // on a finished answer: one that was cut short ends where it ends.
        if (plan.webSearch && (final as any)?.stop_reason === "end_turn") {
          const sources = sourceLine((final as any)?.content, shown);
          if (sources) {
            res.write(`data: ${JSON.stringify({ text: sources })}\n\n`);
          }
        }
        // Settle up: what the turn really cost, minus what was charged on the
        // way. The other way round too, for the one thing charged ahead of
        // the model's own count: a search it does not report was not paid
        // for (and only with a count to go by, and never more than the
        // searches that were charged).
        const total = costUnits(model, usage);
        if (total > charged) charge(total - charged);
        else if (total > 0) {
          giveBack(Math.min(charged - total, searched.size * searchUnits));
        }
        await Promise.allSettled(writes);
        // The day's count now that this turn is settled, read back from the
        // store. The browser shows this figure as it stands. Adding the
        // turn's units to its own figure instead counted part of a turn
        // twice whenever it had read the count while the turn was being
        // written (the tab left and come back to), since a turn is charged
        // as it goes.
        const used = await dailyTotal(userId, day);
        // Tell the browser what the turn used, so it can keep its own count
        // of the day's allowance, and of how long the conversation has grown,
        // without asking again.
        res.write(
          `data: ${JSON.stringify({
            done: {
              units: charged,
              // The date they were charged to, so the browser adds them to
              // that day's count and to no other.
              day,
              ...(used === null ? {} : { used }),
              // What was sent, not the sum of a search loop's reads: taken
              // for the size of the conversation, the sum had it folded
              // into notes after one searched answer.
              prompt: sent || promptTokens(usage),
              stop: (final as any)?.stop_reason ?? null,
            },
          })}\n\n`
        );
      } catch (err: any) {
        if (streaming.aborted) {
          // The reader left. Charge the output streamed since the last step
          // and close without writing to a connection that is gone.
          charge(streamedUnits(model, pendingChars));
          await Promise.allSettled(writes);
          finished = true;
          res.off("close", onClose);
          try {
            res.end();
          } catch {
            /* already closed */
          }
          return;
        }
        console.error("[chat] stream error:", err?.status, err?.message);
        // What had streamed before it failed was still produced.
        charge(streamedUnits(model, pendingChars));
        await Promise.allSettled(writes);
        res.write(
          `data: ${JSON.stringify({ error: friendlyError(err?.status, rawErrorText(err)) })}\n\n`
        );
      } finally {
        finished = true;
        res.off("close", onClose);
      }
      res.write("data: [DONE]\n\n");
      res.end();
    } else {
      const msg = await client.messages.create(request as any);
      // Charged before anything else is decided. A reply the model declined
      // to give was still read by it and paid for; returned first, a refused
      // title or summary cost the person nothing however long the text was
      // and however often it was sent.
      const units = costUnits(model, (msg as any)?.usage);
      await addDailyTokens(userId, units, day);
      // The day's count with this call in it (see the streamed branch).
      const total = await dailyTotal(userId, day);
      const used = total === null ? {} : { used: total };
      // Mirror the streaming refusal handling, so a caller never saves a blank
      // reply as a real one. `declined` says it was the model's own no, and
      // not a failure that asking again might get past.
      if ((msg as any)?.stop_reason === "refusal") {
        return sendJson(res, 200, {
          error: REFUSED,
          declined: true,
          units,
          day,
          ...used,
        });
      }
      const text = (msg.content as any[])
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");
      sendJson(res, 200, {
        text,
        units,
        day,
        ...used,
        stop: (msg as any)?.stop_reason ?? null,
      });
    }
  } catch (err: any) {
    const status =
      typeof err?.status === "number" && Number.isInteger(err.status)
        ? err.status
        : 500;
    console.error("[chat] request error:", status, err?.message);
    const message = friendlyError(status, rawErrorText(err));
    if (!res.headersSent) {
      sendJson(res, status, { error: message });
    } else {
      try {
        res.write(`data: ${JSON.stringify({ error: message })}\n\n`);
        res.end();
      } catch {
        /* connection already closed */
      }
    }
  }
}
