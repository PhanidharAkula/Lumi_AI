/**
 * Per-user daily allowance for the serverless AI routes.
 *
 * ONE shared allowance per user, drawn down by every AI feature (chat, card
 * and test generation, marking). It is counted in units of cost, not in raw
 * tokens: a call is charged what it cost (see costUnits in _models.ts), so a
 * cheap answer from the small model takes little and a long one from the
 * large model takes a lot, and the limit is a ceiling on spend.
 *
 * A day is the person's own: it starts again at midnight on their clock (see
 * _day.ts). The count is kept under the date, one key for each person for
 * each date, so nothing has to be cleared and a new day starts at nothing.
 * It used to run for 24 hours from the person's first use, which matched no
 * clock at all: someone who began at seven in the evening and ran out at ten
 * waited until seven the next evening, under a line that said "tomorrow".
 * Every function that touches the count is handed the date by its caller,
 * who worked it out once for the request. None works it out for itself: a
 * call checked against one date and charged to another would never be held
 * to either.
 *
 * Two things keep a script from getting round it by firing many calls at
 * once. Each call puts a hold on the most it could cost while it is in
 * flight, and a new call counts the holds of the others as already spent (see
 * admit), so calls running side by side cannot all be let in on the
 * strength of the same unspent allowance. And a per-minute burst guard caps
 * how many calls one person can start at all. With both, a day's spend for
 * one person stays under the allowance plus one request.
 *
 * Backed by a Redis-compatible REST store (Vercel KV / Upstash) via plain fetch.
 * FAILS OPEN: if the store isn't configured or is unreachable, requests are
 * allowed and usage reads as 0 - an outage must never block a real user.
 *
 * Activate by connecting a Vercel KV / Upstash store to the project (injects
 * KV_REST_API_URL + KV_REST_API_TOKEN, or the UPSTASH_REDIS_REST_* names).
 */
import { DATE_LIVES_SEC } from "./_day.js";
import { FREE_WEEK, PRO_WEEK } from "./_models.js";

const KV_URL =
  process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "";
const KV_TOKEN =
  process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "";
const KV_CONFIGURED = !!(KV_URL && KV_TOKEN);

const SUPABASE_URL =
  process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || "";
const SUPABASE_ANON =
  process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || "";

/**
 * How long a date's count is kept: three days. It must outlast the time the
 * date can be claimed by anyone (fifty hours, see _day.ts). Kept for less, a
 * date could be drawn on, forgotten, and drawn on again.
 */
// A count is kept under its week (see weekFor in _day.ts), so for longer
// than a week lasts anywhere.
const DAY_KEY_SEC = 10 * 86400;
if (DAY_KEY_SEC <= DATE_LIVES_SEC) {
  throw new Error(
    "A date's count must be kept for longer than the date lasts."
  );
}
const MIN_SEC = 60;

const tokKey = (userId: string, day: string) => `tok:${userId}:${day}`;
/** What each person has cost this week, for the admin's list: one hash a
 *  week, a field for each person (by who the allowance is counted for). */
const costKey = (day: string) => `use:${day}`;
/** Who an account's allowance is counted for, and in which week, as of its
 *  last call: "<meter id> <week>". An admin knows the account, the count is
 *  kept under the person (see meterIdOf), and this joins the two. */
const meterKey = (accountId: string) => `meter:${accountId}`;
const burstKey = (userId: string) => `burst:${userId}`;
const holdKey = (userId: string) => `hold:${userId}`;

/** How long a hold stands if the call that made it never takes it down (the
 *  function was ended mid-answer). Longer than any call is expected to run. */
const HOLD_MS = 120_000;

/**
 * Allowance units a user has used on `day`. 0 with no store. Null when there
 * is a store and it could not be read: the readout then says it does not
 * know, where it used to say "nothing used", which reads as the limit having
 * started again. (Letting a call IN on a store error is admit's business,
 * and is unchanged.)
 */
export async function getDailyTokens(
  userId: string,
  day: string
): Promise<number | null> {
  if (!KV_CONFIGURED) return 0;
  try {
    const v = await kvSingle(["GET", tokKey(userId, day)]);
    return Math.max(0, Number(v ?? 0) || 0);
  } catch (err) {
    console.error("[budget] getDailyTokens failed:", (err as Error)?.message);
    return null;
  }
}

/**
 * The count for `day` as the store has it now, for a caller that passes it
 * on to the browser once a call is settled. Null when nothing is counted
 * here (no store) or the store could not be read: the browser then keeps its
 * own sum, as it always did.
 */
export async function dailyTotal(
  userId: string,
  day: string
): Promise<number | null> {
  if (!KV_CONFIGURED) return null;
  return getDailyTokens(userId, day);
}

/** Add to a user's total for `day`, the date the call was let in on. The
 *  first write to a date says how long its count is kept. */
export async function addDailyTokens(
  userId: string,
  tokens: number,
  day: string
): Promise<void> {
  if (!KV_CONFIGURED || !(tokens > 0)) return;
  const key = tokKey(userId, day);
  try {
    await kvPipe([
      ["INCRBY", key, String(Math.ceil(tokens))],
      ["EXPIRE", key, String(DAY_KEY_SEC), "NX"],
      ["HINCRBY", costKey(day), userId, String(Math.ceil(tokens))],
      ["EXPIRE", costKey(day), String(DAY_KEY_SEC), "NX"],
    ]);
  } catch (err) {
    console.error("[budget] addDailyTokens failed:", (err as Error)?.message);
  }
}

/**
 * Take back units that were charged while a call was answering and that it
 * turned out not to have cost: a web search is charged when it starts (see
 * answer in chat.ts), and one that then fails is not paid for. To the same
 * date they were charged to.
 */
export async function returnDailyTokens(
  userId: string,
  tokens: number,
  day: string
): Promise<void> {
  if (!KV_CONFIGURED || !(tokens > 0)) return;
  try {
    await kvPipe([
      ["DECRBY", tokKey(userId, day), String(Math.floor(tokens))],
      ["HINCRBY", costKey(day), userId, String(-Math.floor(tokens))],
    ]);
  } catch (err) {
    console.error(
      "[budget] returnDailyTokens failed:",
      (err as Error)?.message
    );
  }
}

export interface Standing {
  /** Units used today, before this call. */
  used: number;
  /** The most the person's other calls still in flight could cost. */
  held: number;
  /** The person has started more calls this minute than `perMin` allows. */
  tooFast: boolean;
}

/**
 * Everything the store is asked before a call is let through, in one round
 * trip: count it against the per-minute burst limit, put a hold of `units`
 * on the allowance under the call's `id`, and read where the person stood
 * before it on `day` (the date the caller worked out for this request, and
 * the one every charge of the call goes to).
 *
 * Each hold is its own entry with its own end time, so one left behind by a
 * call that never finished stops counting two minutes later whatever else the
 * person does. A caller that turns the call away takes its hold down again
 * (releaseAllowance). Fails open like everything here: with no store, or on
 * an error, nothing is held and the person reads as having used nothing.
 */
export async function admit(
  userId: string,
  id: string,
  units: number,
  perMin: number,
  day: string
): Promise<Standing> {
  if (!KV_CONFIGURED) return { used: 0, held: 0, tooFast: false };
  const hold = holdKey(userId);
  const burst = burstKey(userId);
  const now = Date.now();
  try {
    const res = await kvPipe([
      ["INCR", burst],
      ["EXPIRE", burst, String(MIN_SEC), "NX"],
      ["GET", tokKey(userId, day)],
      ["HSET", hold, id, `${Math.max(0, Math.ceil(units))}:${now + HOLD_MS}`],
      ["EXPIRE", hold, String(Math.ceil((HOLD_MS * 2) / 1000))],
      ["HGETALL", hold],
    ]);
    const started = Number(res?.[0]?.result ?? 0) || 0;
    // Never less than nothing: see returnDailyTokens.
    const used = Math.max(0, Number(res?.[2]?.result ?? 0) || 0);
    let held = 0;
    const stale: string[] = [];
    for (const [other, value] of holdEntries(res?.[5]?.result)) {
      if (other === id) continue;
      const [amount, until] = String(value).split(":").map(Number);
      if (!(until! > now)) stale.push(other);
      else if (amount! > 0) held += amount!;
    }
    // Clear away what calls that never finished left behind. Not awaited:
    // it is housekeeping, and the reading above already ignores them.
    if (stale.length) {
      void kvSingle(["HDEL", hold, ...stale]).catch(() => {});
    }
    return { used, held, tooFast: perMin > 0 && started > perMin };
  } catch (err) {
    console.error("[budget] admit failed:", (err as Error)?.message);
    return { used: 0, held: 0, tooFast: false }; // fail open
  }
}

/** Take down the hold a call put up. */
export async function releaseAllowance(
  userId: string,
  id: string
): Promise<void> {
  if (!KV_CONFIGURED) return;
  try {
    await kvSingle(["HDEL", holdKey(userId), id]);
  } catch (err) {
    console.error("[budget] releaseAllowance failed:", (err as Error)?.message);
  }
}

/** HGETALL comes back as [field, value, field, value] or as an object,
 *  depending on the store. */
function holdEntries(result: unknown): [string, unknown][] {
  if (Array.isArray(result)) {
    const pairs: [string, unknown][] = [];
    for (let i = 0; i + 1 < result.length; i += 2) {
      pairs.push([String(result[i]), result[i + 1]]);
    }
    return pairs;
  }
  return result && typeof result === "object"
    ? Object.entries(result as Record<string, unknown>)
    : [];
}

/* ── Listening time ──────────────────────────────────────────────────────── */

const listenKey = (userId: string, week: string) => `listen:${userId}:${week}`;

/** Seconds of speech a person has listened to in `week`. 0 with no store;
 *  null when the store could not be read. */
export async function getListenSeconds(
  userId: string,
  week: string
): Promise<number | null> {
  if (!KV_CONFIGURED) return 0;
  try {
    const v = await kvSingle(["GET", listenKey(userId, week)]);
    return Math.max(0, Number(v ?? 0) || 0);
  } catch (err) {
    console.error("[listen] read failed:", (err as Error)?.message);
    return null;
  }
}

export async function addListenSeconds(
  userId: string,
  seconds: number,
  week: string
): Promise<void> {
  if (!KV_CONFIGURED || !(seconds > 0)) return;
  const key = listenKey(userId, week);
  try {
    await kvPipe([
      ["INCRBY", key, String(Math.ceil(seconds))],
      ["EXPIRE", key, String(DAY_KEY_SEC), "NX"],
    ]);
  } catch (err) {
    console.error("[listen] write failed:", (err as Error)?.message);
  }
}

/* ── How many times Lumi has been asked ──────────────────────────────────── */

const CALLS_KEY = "stats:calls";

/**
 * Count one call that was let in, by its kind (chat, cards, test, mark...).
 * One small hash for the whole app, kept for good: it is the only place the
 * number of AI calls is to be had (deleted chats and tests leave no row, and
 * marking never had one). The first call ever counted leaves the date, so
 * the total can say since when it has been counting. Never throws.
 */
export async function countCall(kind: string): Promise<void> {
  if (!KV_CONFIGURED) return;
  try {
    await kvPipe([
      ["HINCRBY", CALLS_KEY, kind, "1"],
      ["HSETNX", CALLS_KEY, "since", new Date().toISOString()],
    ]);
  } catch (err) {
    console.error("[stats] countCall failed:", (err as Error)?.message);
  }
}

/** The counts by kind and the date counting began. Null with no store, or
 *  when it could not be read: nothing counted is not the same as zero. */
export async function callCounts(): Promise<{
  since: string | null;
  kinds: Record<string, number>;
} | null> {
  if (!KV_CONFIGURED) return null;
  try {
    const result = await kvSingle(["HGETALL", CALLS_KEY]);
    const kinds: Record<string, number> = {};
    let since: string | null = null;
    for (const [field, value] of holdEntries(result)) {
      if (field === "since") since = String(value);
      else kinds[field] = Math.max(0, Number(value) || 0);
    }
    return { since, kinds };
  } catch (err) {
    console.error("[stats] callCounts failed:", (err as Error)?.message);
    return null;
  }
}

/* ── What an admin can do about one person ──────────────────────────────── */

/**
 * Note who an account's allowance is counted for, and its week, so an admin
 * who names the account can find its count. Never throws.
 */
export async function noteMeter(
  accountId: string,
  meterId: string,
  week: string
): Promise<void> {
  if (!KV_CONFIGURED) return;
  try {
    await kvSingle([
      "SET",
      meterKey(accountId),
      `${meterId} ${week}`,
      "EX",
      String(DAY_KEY_SEC),
    ]);
  } catch (err) {
    console.error("[admin] noteMeter failed:", (err as Error)?.message);
  }
}

/** What each of these accounts has cost in its current week, in units, by
 *  account. An account with no call this week is left out. Null with no
 *  store, or when it could not be read. */
export async function costThisWeek(
  accountIds: string[]
): Promise<Record<string, number> | null> {
  if (!KV_CONFIGURED) return null;
  try {
    const ids = accountIds.slice(0, 5000);
    const meters = ids.length
      ? await kvPipe(ids.map((id) => ["GET", meterKey(id)]))
      : [];
    const asks: [string, string, string][] = [];
    meters.forEach((m, i) => {
      const [meter, week] = String(m?.result ?? "").split(" ");
      if (meter && week) asks.push([ids[i]!, meter, week]);
    });
    const used = asks.length
      ? await kvPipe(
          asks.map(([, meter, week]) => ["HGET", costKey(week), meter])
        )
      : [];
    const out: Record<string, number> = {};
    asks.forEach(([id], i) => {
      const units = Math.max(0, Number(used[i]?.result ?? 0) || 0);
      if (units > 0) out[id] = units;
    });
    return out;
  } catch (err) {
    console.error("[admin] costThisWeek failed:", (err as Error)?.message);
    return null;
  }
}

/**
 * Give an account its week's allowance back: the count it is held to is
 * taken away, and it starts again from nothing. What it cost stays in the
 * use above, which is what Lumi spent and not what it may spend. "none"
 * when the account has made no call this week (there is nothing to give
 * back), "failed" when the store could not be reached.
 */
export async function giveWeekBack(
  accountId: string
): Promise<"done" | "none" | "failed"> {
  if (!KV_CONFIGURED) return "failed";
  try {
    const kept = String((await kvSingle(["GET", meterKey(accountId)])) ?? "");
    const [meter, week] = kept.split(" ");
    if (!meter || !week) return "none";
    await kvSingle(["DEL", tokKey(meter, week)]);
    return "done";
  } catch (err) {
    console.error("[admin] giveWeekBack failed:", (err as Error)?.message);
    return "failed";
  }
}

/* ── Messages from Help, emailed to the support inbox ─────────────────── */

/** The most Help messages one person can have emailed in a day. Far above
 *  what anyone writes; it is there so the route cannot be used to send mail
 *  in bulk. */
export const SUPPORT_MAILS_A_DAY = 20;

/**
 * May this message be emailed to the support inbox now? Once for each
 * message (a second call for the same one is turned away for 30 days), and
 * at most SUPPORT_MAILS_A_DAY a day for each person. Fails open like the
 * rest of this file: with no store, or on an error, it is allowed; the
 * route's own check (only a message written in the last few minutes) still
 * stands.
 */
export async function supportMailAllowed(
  userId: string,
  ticketId: string,
  day: string
): Promise<boolean> {
  if (!KV_CONFIGURED) return true;
  const once = `support-mail:${ticketId}`;
  const daily = `support-mail-day:${userId}:${day}`;
  try {
    // This message, once: a call for one already sent is turned away, and
    // is not counted against the day.
    const first = await kvSingle([
      "SET",
      once,
      "1",
      "NX",
      "EX",
      String(30 * 86400),
    ]);
    if (first !== "OK") return false;
    const res = await kvPipe([
      ["INCR", daily],
      ["EXPIRE", daily, String(2 * 86400), "NX"],
    ]);
    const count = Number(res?.[0]?.result ?? 0) || 0;
    return count <= SUPPORT_MAILS_A_DAY;
  } catch (err) {
    console.error(
      "[support] supportMailAllowed failed:",
      (err as Error)?.message
    );
    return true;
  }
}

/* ── Lumi paused for everyone ────────────────────────────────────────────── */

let pausedKept: { paused: boolean; at: number } | null = null;
/** How long one reading of the switch is trusted by this server. The switch
 *  reaches every call within this long of being turned. */
export const PAUSE_TTL_MS = 15_000;

/**
 * Whether an admin has paused Lumi for everyone (Admin, Controls), from the
 * app's settings, read with the person's own sign-in (everyone signed in may
 * read them). Kept for 15 seconds. Not paused when it cannot be read: the
 * switch is there to stop spending, and a settings table that cannot be read
 * must not take the app down with it.
 */
export async function aiPaused(userToken: string): Promise<boolean> {
  if (!SUPABASE_URL || !SUPABASE_ANON || !userToken) return false;
  if (pausedKept && Date.now() - pausedKept.at < PAUSE_TTL_MS) {
    return pausedKept.paused;
  }
  try {
    const resp = await fetch(
      `${SUPABASE_URL}/rest/v1/app_settings?key=eq.ai_paused&select=value`,
      {
        headers: {
          apikey: SUPABASE_ANON,
          Authorization: `Bearer ${userToken}`,
        },
        signal: AbortSignal.timeout(3000),
      }
    );
    if (!resp.ok) return pausedKept?.paused ?? false;
    const rows = (await resp.json()) as { value?: unknown }[];
    const paused = rows?.[0]?.value === true;
    pausedKept = { paused, at: Date.now() };
    return paused;
  } catch {
    return pausedKept?.paused ?? false;
  }
}

/** Forget the switch as last read, so the next call reads it again. */
export function forgetPaused(): void {
  pausedKept = null;
}

/**
 * The refusal for a call an admin has stopped, or null. Used by the AI route
 * and by Listen (speak.ts), which costs money in the same way.
 */
export function stoppedFor(
  account: { blocked: boolean; admin: boolean },
  paused: boolean
): { code: string; error: string } | null {
  if (account.blocked) {
    return {
      code: "blocked",
      error:
        "Lumi is turned off for this account. Your classes, cards and tests are all here. Write to support@studywithlumi.com if you think this is a mistake.",
    };
  }
  if (paused) {
    return {
      code: "ai_paused",
      error:
        "Lumi's answers, cards and tests are paused. Everything you've made is here, and reviewing works as usual.",
    };
  }
  return null;
}

/* ── Who the person is to the app: an admin, on Pro ──────────────────────── */

export interface Account {
  admin: boolean;
  pro: boolean;
  /** An admin has blocked the account (script 37): Lumi does nothing for
   *  it until they unblock it. */
  blocked: boolean;
}

const accountCache = new Map<string, Account & { at: number }>();
const ACCOUNT_TTL_MS = 60_000;

async function profileOf(
  userId: string,
  userToken: string,
  columns: string
): Promise<Record<string, unknown> | null> {
  const resp = await fetch(
    `${SUPABASE_URL}/rest/v1/profiles?id=eq.${encodeURIComponent(userId)}&select=${columns}`,
    {
      headers: { apikey: SUPABASE_ANON, Authorization: `Bearer ${userToken}` },
      signal: AbortSignal.timeout(3000),
    }
  );
  if (!resp.ok) return null;
  const rows = (await resp.json()) as Record<string, unknown>[];
  return rows?.[0] ?? {};
}

/**
 * Whether the signed-in person is an admin and whether they are on Pro, read
 * with their own sign-in from their own profile (which they can read and
 * cannot write). Kept for a minute. Neither, when it cannot be told: being
 * unable to read a profile never unlocks anything.
 *
 * Until the is_pro column exists (script 34) the first read fails, and the
 * admin flag is read on its own.
 */
export async function planOf(
  userId: string,
  userToken: string,
  // Read it now, whatever is kept: the plan has just been changed.
  fresh = false
): Promise<Account> {
  const none = { admin: false, pro: false, blocked: false };
  if (!SUPABASE_URL || !SUPABASE_ANON || !userToken || !userId) return none;
  const kept = accountCache.get(userId);
  if (!fresh && kept && Date.now() - kept.at < ACCOUNT_TTL_MS) return kept;
  try {
    // Each column is newer than the one before it (scripts 34 and 37):
    // asked for together, then without the newest, so that a database a
    // script behind still answers.
    const row =
      (await profileOf(userId, userToken, "is_admin,is_pro,is_blocked")) ??
      (await profileOf(userId, userToken, "is_admin,is_pro")) ??
      (await profileOf(userId, userToken, "is_admin"));
    if (!row) return kept ?? none;
    const account = {
      admin: row.is_admin === true,
      pro: row.is_pro === true,
      // An admin is never held back by a block: one cannot be set on an
      // admin, and an admin must always be able to undo things.
      blocked: row.is_blocked === true && row.is_admin !== true,
    };
    if (accountCache.size > 5000) accountCache.clear();
    accountCache.set(userId, { ...account, at: Date.now() });
    return account;
  } catch {
    return kept ?? none;
  }
}

export async function isAdmin(
  userId: string,
  userToken: string
): Promise<boolean> {
  return (await planOf(userId, userToken)).admin;
}

/**
 * What one person may use in a week, in units of cost: by their plan (see
 * FREE_WEEK and PRO_WEEK). The name is from when it was a daily figure an
 * admin set; the callers and their tests know it by this one.
 */
export async function getDailyTokenLimit(
  userToken: string,
  userId = ""
): Promise<number> {
  return (await planOf(userId, userToken)).pro ? PRO_WEEK : FREE_WEEK;
}
function kvHeaders(): Record<string, string> {
  return {
    Authorization: `Bearer ${KV_TOKEN}`,
    "Content-Type": "application/json",
  };
}

async function kvSingle(cmd: (string | number)[]): Promise<unknown> {
  const resp = await fetch(KV_URL, {
    method: "POST",
    headers: kvHeaders(),
    body: JSON.stringify(cmd),
    signal: AbortSignal.timeout(2000),
  });
  if (!resp.ok) throw new Error(`KV ${resp.status}`);
  return ((await resp.json()) as { result?: unknown })?.result;
}

async function kvPipe(
  cmds: (string | number)[][]
): Promise<Array<{ result?: unknown }>> {
  const resp = await fetch(`${KV_URL}/pipeline`, {
    method: "POST",
    headers: kvHeaders(),
    body: JSON.stringify(cmds),
    signal: AbortSignal.timeout(2000),
  });
  if (!resp.ok) throw new Error(`KV ${resp.status}`);
  return resp.json();
}
