/**
 * The bench the evals stand on.
 *
 * An eval calls the same functions the screens call (make cards, write a
 * test, mark answers, answer a question). Their request to /api/chat is handed
 * straight to the real server function, which calls the real model. The only
 * parts replaced are the ones that need a signed-in person or a database: the
 * session check, the usage store and file storage.
 *
 * Every model call is recorded with what it used, how long it took and what
 * it cost, and written to a ledger so a run can never spend past its cap.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { EventEmitter } from "node:events";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const OUT_DIR =
  process.env.EVAL_OUT || path.resolve(here, "../.results");
mkdirSync(OUT_DIR, { recursive: true });
const LEDGER = path.join(OUT_DIR, "ledger.jsonl");

/** Stop before another call once this much has been spent, across all runs. */
const CAP_USD = Number(process.env.EVAL_CAP_USD || 5);

/* ── Prices, in dollars per million tokens ───────────────────────────────── */

interface Price {
  input: number;
  write5m: number;
  write1h: number;
  read: number;
  output: number;
}

/** From the published price list, checked 2026-11-26. */
export const PRICES: Record<string, Price> = {
  "claude-haiku-5-5": {
    input: 0.1,
    write5m: 0.125,
    write1h: 0.2,
    read: 0.01,
    output: 0.5,
  },
  "claude-sonnet-5-5": {
    input: 2,
    write5m: 2.5,
    write1h: 4,
    read: 0.1,
    output: 10,
  },
  "claude-opus-5-5": {
    input: 4,
    write5m: 5,
    write1h: 8,
    read: 0.2,
    output: 20,
  },
  "claude-sonnet-4-6": {
    input: 3,
    write5m: 3.75,
    write1h: 6,
    read: 0.3,
    output: 15,
  },
  "claude-haiku-4-5": {
    input: 1,
    write5m: 1.25,
    write1h: 2,
    read: 0.1,
    output: 5,
  },
};
/** A prompt over this size puts a Haiku 5.5 request on a rate five times higher. */
const HAIKU_LONG_PROMPT = 100_000;
const SEARCH_USD = 0.01;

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
  [key: string]: unknown;
}

export const promptTokens = (u: Usage) =>
  (u.input_tokens ?? 0) +
  (u.cache_creation_input_tokens ?? 0) +
  (u.cache_read_input_tokens ?? 0);

/** What one call cost, in dollars. */
export function dollars(model: string, u: Usage): number {
  const base = PRICES[model];
  if (!base) throw new Error(`No price for model "${model}"`);
  const scale =
    model === "claude-haiku-5-5" && promptTokens(u) > HAIKU_LONG_PROMPT ? 5 : 1;
  const written = u.cache_creation_input_tokens ?? 0;
  const hour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const fiveMin = Math.max(0, written - hour);
  const tokens =
    (u.input_tokens ?? 0) * base.input +
    fiveMin * base.write5m +
    hour * base.write1h +
    (u.cache_read_input_tokens ?? 0) * base.read +
    (u.output_tokens ?? 0) * base.output;
  const searches = u.server_tool_use?.web_search_requests ?? 0;
  return (tokens * scale) / 1e6 + searches * SEARCH_USD;
}

/* ── What a run changes about every request ──────────────────────────────── */

export interface Override {
  model?: string;
  /** "omit" removes the field so the model's own default applies. */
  effort?: "low" | "medium" | "high" | "xhigh" | "max" | "omit";
  thinking?: "adaptive" | "disabled" | "between_tools" | "omit";
  maxTokens?: number;
  /** Replaces the version of the web search tool, e.g. web_search_20250305. */
  searchTool?: string;
  /** Replaces how many searches one question may run. */
  searchUses?: number;
}

export interface Call {
  label: string;
  task: string;
  model: string;
  effort: string | null;
  thinking: string | null;
  maxTokens: number;
  stream: boolean;
  usage: Usage;
  stop: string | null;
  /** Time to the first visible character, for streamed calls. */
  ttftMs: number | null;
  totalMs: number;
  chars: number;
  usd: number;
}

export const bench = {
  label: process.env.EVAL_LABEL || "run",
  calls: [] as Call[],
  /** What the server function charged to the daily allowance, per call. */
  charges: [] as { task: string; units: number }[],
};

/** Which piece of work a call belongs to, and what the run changes about it.
 *  Carried with the async call chain, so several can run side by side. */
const scope = new AsyncLocalStorage<{
  task: string;
  override: Override | null;
}>();

export const currentTask = () => scope.getStore()?.task ?? "";

/** Run `work` as the named piece of work. */
export function inTask<T>(
  task: string,
  work: () => Promise<T>,
  override: Override | null = overrideFromEnv()
): Promise<T> {
  return scope.run({ task, override }, work);
}

/** The override named by the environment, e.g. EVAL_MODEL=claude-haiku-5-5. */
export function overrideFromEnv(): Override | null {
  const o: Override = {};
  if (process.env.EVAL_MODEL) o.model = process.env.EVAL_MODEL;
  if (process.env.EVAL_EFFORT)
    o.effort = process.env.EVAL_EFFORT as Override["effort"];
  if (process.env.EVAL_THINKING)
    o.thinking = process.env.EVAL_THINKING as Override["thinking"];
  if (process.env.EVAL_MAX_TOKENS)
    o.maxTokens = Number(process.env.EVAL_MAX_TOKENS);
  if (process.env.EVAL_SEARCH_TOOL) o.searchTool = process.env.EVAL_SEARCH_TOOL;
  if (process.env.EVAL_SEARCH_USES)
    o.searchUses = Number(process.env.EVAL_SEARCH_USES);
  return Object.keys(o).length ? o : null;
}

/* ── Trying other words without editing the prompts ──────────────────────── */

/**
 * One change to what a job is told, tried for a run. EVAL_PATCH names a JSON
 * file holding a list of these. The prompts themselves (api/_jobs.ts) are
 * not touched: the request is changed on its way out, so two wordings can be
 * measured side by side, and several runs can try different ones at once.
 */
export interface Patch {
  /** Applies to requests whose instructions contain this text. */
  when: string;
  /** [find, replace] pairs, applied to the instructions. */
  system?: [string, string][];
  /** Added at the end of the instructions. */
  appendSystem?: string;
  /** [find, replace] pairs, applied to the text of the last user message. */
  user?: [string, string][];
  /** Added at the end of the last user message's text. */
  appendUser?: string;
}

const PATCHES: Patch[] = process.env.EVAL_PATCH
  ? (JSON.parse(readFileSync(process.env.EVAL_PATCH, "utf8")) as Patch[])
  : [];
/** How many requests were changed, and which "find" texts were not there
 *  (a patch that silently changes nothing proves nothing). */
export const patching = { applied: 0, missed: new Set<string>() };

function swap(text: string, pairs: [string, string][] | undefined): string {
  let out = text;
  for (const [find, replace] of pairs ?? []) {
    if (!out.includes(find)) patching.missed.add(find.slice(0, 80));
    else out = out.split(find).join(replace);
  }
  return out;
}

function patched(request: Record<string, any>): Record<string, any> {
  if (!PATCHES.length || !request.system) return request;
  const blocks: Record<string, any>[] =
    typeof request.system === "string"
      ? [{ type: "text", text: request.system }]
      : (request.system as Record<string, any>[]).map((b) => ({ ...b }));
  const instructions = blocks.map((b) => String(b.text ?? "")).join("\n");
  const mine = PATCHES.filter((p) => instructions.includes(p.when));
  if (!mine.length) return request;

  const messages = (request.messages as Record<string, any>[]).map((m) => ({
    ...m,
  }));
  const at = messages.map((m) => m.role).lastIndexOf("user");
  for (const p of mine) {
    blocks[0]!.text = swap(String(blocks[0]!.text ?? ""), p.system);
    if (p.appendSystem) {
      const last = blocks[blocks.length - 1]!;
      last.text = `${last.text}\n${p.appendSystem}`;
    }
    if (at < 0 || (!p.user?.length && !p.appendUser)) continue;
    const turn = messages[at]!;
    if (typeof turn.content === "string") {
      turn.content =
        swap(turn.content, p.user) + (p.appendUser ? `\n${p.appendUser}` : "");
    } else {
      const parts = (turn.content as Record<string, any>[]).map((b) => ({
        ...b,
      }));
      const texts = parts.filter((b) => b.type === "text");
      // The whole of the turn's text is one piece to the patch: find in any
      // block, add after the last.
      if (texts.length) {
        const joined = texts.map((b) => String(b.text)).join("");
        if (p.user?.some(([find]) => !joined.includes(find))) {
          for (const [find] of p.user ?? [])
            if (!joined.includes(find)) patching.missed.add(find.slice(0, 80));
        }
        for (const b of texts) {
          for (const [find, replace] of p.user ?? []) {
            if (String(b.text).includes(find))
              b.text = String(b.text).split(find).join(replace);
          }
        }
        if (p.appendUser) {
          const last = texts[texts.length - 1]!;
          last.text = `${last.text}\n${p.appendUser}`;
        }
      }
      turn.content = parts;
    }
  }
  patching.applied += 1;
  return { ...request, system: blocks, messages };
}

function rewrite(original: Record<string, any>): Record<string, any> {
  const request = patched(original);
  const o = scope.getStore()?.override;
  if (!o) return request;
  const next = { ...request };
  if (o.model) next.model = o.model;
  if (o.thinking === "omit") delete next.thinking;
  else if (o.thinking) next.thinking = { type: o.thinking };
  if (o.effort === "omit") {
    if (next.output_config) {
      const { effort: _effort, ...rest } = next.output_config;
      if (Object.keys(rest).length) next.output_config = rest;
      else delete next.output_config;
    }
  } else if (o.effort) {
    next.output_config = { ...(next.output_config ?? {}), effort: o.effort };
  }
  if (o.maxTokens) next.max_tokens = o.maxTokens;
  if ((o.searchTool || o.searchUses) && Array.isArray(next.tools)) {
    next.tools = next.tools.map((tool: Record<string, any>) =>
      tool.name === "web_search"
        ? {
            ...tool,
            ...(o.searchTool ? { type: o.searchTool } : {}),
            ...(o.searchUses ? { max_uses: o.searchUses } : {}),
          }
        : tool
    );
  }
  return next;
}

/* ── The ledger ──────────────────────────────────────────────────────────── */

export function spent(): number {
  if (!existsSync(LEDGER)) return 0;
  let total = 0;
  for (const line of readFileSync(LEDGER, "utf8").split("\n")) {
    if (!line) continue;
    try {
      total += Number(JSON.parse(line).usd) || 0;
    } catch {
      /* a torn line is not worth failing a run over */
    }
  }
  return total;
}

function guard(): void {
  const so_far = spent();
  if (so_far >= CAP_USD) {
    throw new Error(
      `Eval spend cap reached: $${so_far.toFixed(2)} of $${CAP_USD.toFixed(2)}.`
    );
  }
}

function record(call: Call): void {
  bench.calls.push(call);
  appendFileSync(
    LEDGER,
    JSON.stringify({ at: new Date().toISOString(), ...call }) + "\n"
  );
}

export function save(file: string, row: unknown): void {
  appendFileSync(path.join(OUT_DIR, file), JSON.stringify(row) + "\n");
}

/* ── The model client, recording what passes through it ──────────────────── */

const describe = (request: Record<string, any>) => ({
  model: String(request.model),
  effort: (request.output_config?.effort as string | undefined) ?? null,
  thinking: (request.thinking?.type as string | undefined) ?? null,
  maxTokens: Number(request.max_tokens) || 0,
});

/** What one block of a reply is, without its bulk: for reading how a reply
 *  that searched was put together (EVAL_BLOCKS=1 saves these). */
function shapeOf(block: Record<string, any>) {
  return {
    type: String(block.type),
    ...(block.name ? { name: String(block.name) } : {}),
    ...(typeof block.text === "string"
      ? { chars: block.text.length, text: block.text.slice(0, 160) }
      : {}),
    ...(Array.isArray(block.citations)
      ? {
          citations: block.citations.map((c: Record<string, any>) => ({
            type: c.type,
            url: c.url,
            title: c.title,
          })),
        }
      : {}),
  };
}

/** Wrap the SDK's client class so every call is rewritten and recorded. */
export function recordingClient(Base: any): any {
  return class Recording extends Base {
    constructor(options: unknown) {
      super(options);
      const messages = (this as any).messages;
      const realStream = messages.stream.bind(messages);
      const realCreate = messages.create.bind(messages);

      messages.stream = (request: Record<string, any>, ...rest: unknown[]) => {
        guard();
        const body = rewrite(request);
        const task = currentTask();
        const started = performance.now();
        const stream = realStream(body, ...rest);
        let first: number | null = null;
        let chars = 0;
        stream.on("text", (delta: string) => {
          first ??= performance.now();
          chars += delta.length;
        });
        const realFinal = stream.finalMessage.bind(stream);
        stream.finalMessage = async () => {
          const message = await realFinal();
          if (process.env.EVAL_BLOCKS) {
            save(`blocks-${bench.label}.jsonl`, {
              task,
              blocks: (message.content ?? []).map(shapeOf),
            });
          }
          record({
            label: bench.label,
            task,
            ...describe(body),
            stream: true,
            usage: message.usage ?? {},
            stop: message.stop_reason ?? null,
            ttftMs: first === null ? null : Math.round(first - started),
            totalMs: Math.round(performance.now() - started),
            chars,
            usd: dollars(String(body.model), message.usage ?? {}),
          });
          return message;
        };
        return stream;
      };

      // The SDK's own stream() calls create() underneath and needs the
      // promise it returns untouched, so this never wraps the result: it
      // records from the side.
      messages.create = (request: Record<string, any>, ...rest: unknown[]) => {
        if (request?.stream) return realCreate(request, ...rest);
        guard();
        const body = rewrite(request);
        const task = currentTask();
        const started = performance.now();
        const pending = realCreate(body, ...rest);
        void Promise.resolve(pending)
          .then((message: any) => {
            const text = (message.content ?? [])
              .filter((b: any) => b.type === "text")
              .map((b: any) => b.text)
              .join("");
            record({
              label: bench.label,
              task,
              ...describe(body),
              stream: false,
              usage: message.usage ?? {},
              stop: message.stop_reason ?? null,
              ttftMs: null,
              totalMs: Math.round(performance.now() - started),
              chars: text.length,
              usd: dollars(String(body.model), message.usage ?? {}),
            });
          })
          .catch(() => {
            /* the caller sees the failure; there is nothing to record */
          });
        return pending;
      };
    }
  };
}

/* ── /api/chat, served by the real function ──────────────────────────────── */

type Handler = (req: unknown, res: unknown) => Promise<void>;

function serve(
  handler: Handler,
  init: RequestInit | undefined
): Promise<Response> {
  return new Promise((resolve) => {
    const res = new EventEmitter() as any;
    const encoder = new TextEncoder();
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        controller = c;
      },
      cancel() {
        res.emit("close");
      },
    });
    const headers: Record<string, string> = {};
    let answered = false;
    const answer = () => {
      if (answered) return;
      answered = true;
      resolve(new Response(body, { status: res.statusCode || 200, headers }));
    };
    res.statusCode = 200;
    res.headersSent = false;
    res.setHeader = (name: string, value: string) => {
      headers[name] = value;
    };
    res.write = (chunk: unknown) => {
      res.headersSent = true;
      answer();
      controller.enqueue(encoder.encode(String(chunk)));
      return true;
    };
    res.end = (chunk?: unknown) => {
      if (chunk) controller.enqueue(encoder.encode(String(chunk)));
      res.headersSent = true;
      answer();
      try {
        controller.close();
      } catch {
        /* already closed */
      }
    };
    init?.signal?.addEventListener("abort", () => res.emit("close"));
    void handler(
      {
        method: init?.method ?? "POST",
        headers: { authorization: "Bearer eval" },
        body: JSON.parse(String(init?.body ?? "{}")),
      },
      res
    );
  });
}

/** Route the app's calls to /api/chat into the real server function. */
export function serveApi(handler: Handler): typeof fetch {
  const real = globalThis.fetch;
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    return url === "/api/chat" ? serve(handler, init) : real(input, init);
  }) as typeof fetch;
}

/* ── Reading the results ─────────────────────────────────────────────────── */

export const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
export const mean = (values: number[]) =>
  values.length ? sum(values) / values.length : 0;

/** The calls made for one piece of work, and what they add up to. */
export function totals(task: string) {
  const calls = bench.calls.filter(
    (c) => c.label === bench.label && c.task === task
  );
  const timed = calls.filter((c) => c.ttftMs !== null);
  return {
    calls: calls.length,
    usd: sum(calls.map((c) => c.usd)),
    units: sum(
      bench.charges.filter((c) => c.task === task).map((c) => c.units)
    ),
    input: sum(calls.map((c) => promptTokens(c.usage))),
    cached: sum(calls.map((c) => c.usage.cache_read_input_tokens ?? 0)),
    output: sum(calls.map((c) => c.usage.output_tokens ?? 0)),
    ttftMs: Math.round(mean(timed.map((c) => c.ttftMs as number))),
    totalMs: Math.round(mean(calls.map((c) => c.totalMs))),
    stops: [...new Set(calls.map((c) => c.stop))].join(","),
  };
}
