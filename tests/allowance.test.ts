/**
 * The allowance store, run against a stand-in for the Redis-style service it
 * talks to. What is real is the code that decides whether a call is let in:
 * the one thing between a script firing calls in parallel and the owner's
 * bill.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Reply = { result: unknown };

/** Enough of the store's REST protocol for the commands the app sends. */
function fakeStore() {
  const strings = new Map<string, number>();
  const texts = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const log: string[][] = [];
  const run = (cmd: (string | number)[]): Reply => {
    const [name, key, ...rest] = cmd.map(String);
    log.push(cmd.map(String));
    switch (name) {
      case "INCR":
      case "INCRBY": {
        const next =
          (strings.get(key!) ?? 0) + (name === "INCR" ? 1 : Number(rest[0]));
        strings.set(key!, next);
        return { result: next };
      }
      case "DECRBY": {
        const next = (strings.get(key!) ?? 0) - Number(rest[0]);
        strings.set(key!, next);
        return { result: next };
      }
      case "GET":
        return {
          result: texts.has(key!)
            ? texts.get(key!)
            : strings.has(key!)
              ? String(strings.get(key!))
              : null,
        };
      case "SET":
        if (rest.includes("NX") && texts.has(key!)) return { result: null };
        texts.set(key!, rest[0]!);
        return { result: "OK" };
      case "DEL":
        return { result: Number(strings.delete(key!)) };
      case "HINCRBY": {
        const hash = hashes.get(key!) ?? new Map<string, string>();
        const next = Number(hash.get(rest[0]!) ?? 0) + Number(rest[1]);
        hash.set(rest[0]!, String(next));
        hashes.set(key!, hash);
        return { result: next };
      }
      case "HGET":
        return { result: hashes.get(key!)?.get(rest[0]!) ?? null };
      case "EXPIRE":
        return { result: 1 };
      case "HSET": {
        const hash = hashes.get(key!) ?? new Map<string, string>();
        hash.set(rest[0]!, rest[1]!);
        hashes.set(key!, hash);
        return { result: 1 };
      }
      case "HGETALL":
        return {
          result: [...(hashes.get(key!) ?? new Map()).entries()].flat(),
        };
      case "HDEL": {
        const hash = hashes.get(key!);
        for (const field of rest) hash?.delete(field);
        return { result: rest.length };
      }
      default:
        throw new Error(`unexpected command ${name}`);
    }
  };
  const fetcher = vi.fn(async (url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    const data = url.endsWith("/pipeline") ? body.map(run) : run(body);
    return { ok: true, json: async () => data } as unknown as Response;
  });
  return { strings, hashes, log, fetcher };
}

const LIMIT = 200_000;
/** The person's own date, worked out by the caller (see api/_day.ts) and
 *  handed to everything that touches the count. */
const DAY = "2026-11-28";
const NEXT_DAY = "2026-11-29";
/** The endpoint's rule: let a call in while there is allowance left beside
 *  what the person's other calls in flight could cost. */
const letIn = (s: { used: number; held: number; tooFast: boolean }) =>
  !s.tooFast && s.used < LIMIT && s.used + s.held < LIMIT;

async function load(configured = true) {
  vi.resetModules();
  vi.stubEnv("KV_REST_API_URL", configured ? "https://store.example" : "");
  vi.stubEnv("KV_REST_API_TOKEN", configured ? "token" : "");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  return import("../api/_ratelimit");
}

let store: ReturnType<typeof fakeStore>;

beforeEach(() => {
  store = fakeStore();
  vi.stubGlobal("fetch", store.fetcher);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("letting a call in", () => {
  it("asks the store everything in one round trip", async () => {
    const { admit } = await load();
    await admit("user", "call-1", 3_000, 30, DAY);
    expect(store.fetcher).toHaveBeenCalledTimes(1);
  });

  it("reads what was used today and what other calls are holding", async () => {
    const { admit, addDailyTokens } = await load();
    await addDailyTokens("user", 40_000, DAY);
    const first = await admit("user", "call-1", 30_000, 30, DAY);
    expect(first).toEqual({ used: 40_000, held: 0, tooFast: false });
    // The second call sees the first one's hold, not its own.
    const second = await admit("user", "call-2", 5_000, 30, DAY);
    expect(second).toEqual({ used: 40_000, held: 30_000, tooFast: false });
  });

  it("stops a burst of parallel calls from all being let in", async () => {
    // Half the day is left and every call could cost a quarter of the day.
    // Checked one at a time against usage alone, all twenty would pass,
    // because none of them has been charged yet.
    const { admit, addDailyTokens, releaseAllowance } = await load();
    await addDailyTokens("user", 100_000, DAY);
    let running = 0;
    for (let i = 0; i < 20; i++) {
      const id = `call-${i}`;
      if (letIn(await admit("user", id, 50_000, 30, DAY))) running += 1;
      else await releaseAllowance("user", id);
    }
    expect(running).toBe(2);
  });

  it("lets the next call in once the one before it has finished", async () => {
    const { admit, addDailyTokens, releaseAllowance } = await load();
    await addDailyTokens("user", 150_000, DAY);
    expect(letIn(await admit("user", "a", 60_000, 30, DAY))).toBe(true);
    expect(letIn(await admit("user", "b", 60_000, 30, DAY))).toBe(false);
    await releaseAllowance("user", "b");
    // The first answer ends, having cost far less than it could have.
    await addDailyTokens("user", 2_000, DAY);
    await releaseAllowance("user", "a");
    expect(letIn(await admit("user", "c", 60_000, 30, DAY))).toBe(true);
  });

  it("stops counting a hold whose call never finished", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-26T12:00:00Z"));
    const { admit } = await load();
    await admit("user", "ended-mid-answer", 150_000, 30, DAY);
    // A minute on it still counts; after two it does not, whatever else the
    // person has done in between.
    vi.setSystemTime(new Date("2026-11-26T12:01:00Z"));
    expect((await admit("user", "next", 1_000, 30, DAY)).held).toBe(150_000);
    vi.setSystemTime(new Date("2026-11-26T12:02:01Z"));
    expect((await admit("user", "later", 1_000, 30, DAY)).held).toBe(1_000);
    vi.setSystemTime(new Date("2026-11-26T12:04:30Z"));
    expect((await admit("user", "last", 1_000, 30, DAY)).held).toBe(0);
    // And it is cleared out of the store.
    await vi.waitFor(() =>
      expect(store.hashes.get("hold:user")?.has("ended-mid-answer")).toBe(false)
    );
  });

  it("keeps each person's holds and counts apart", async () => {
    const { admit } = await load();
    await admit("ana", "a", 90_000, 30, DAY);
    expect((await admit("ben", "b", 1_000, 30, DAY)).held).toBe(0);
  });

  it("says when calls are coming too fast", async () => {
    const { admit } = await load();
    const seen: boolean[] = [];
    for (let i = 0; i < 4; i++) {
      seen.push((await admit("user", `call-${i}`, 100, 3, DAY)).tooFast);
    }
    expect(seen).toEqual([false, false, false, true]);
  });

  it("reads holds whichever way the store lists them", async () => {
    const { admit } = await load();
    const until = Date.now() + 60_000;
    store.fetcher.mockImplementationOnce(async () => {
      return {
        ok: true,
        json: async () => [
          { result: 1 },
          { result: 1 },
          { result: "500" },
          { result: 1 },
          { result: 1 },
          // An object instead of a flat list.
          { result: { mine: `10:${until}`, other: `700:${until}` } },
        ],
      } as unknown as Response;
    });
    expect(await admit("user", "mine", 10, 30, DAY)).toEqual({
      used: 500,
      held: 700,
      tooFast: false,
    });
  });
});

describe("a day is the person's own date", () => {
  it("keeps each date's count apart, so a new day starts at nothing", async () => {
    const { admit, addDailyTokens } = await load();
    await addDailyTokens("user", 190_000, DAY);
    expect((await admit("user", "late", 1_000, 30, DAY)).used).toBe(190_000);
    // Midnight on their clock: the caller hands over the next date.
    expect((await admit("user", "early", 1_000, 30, NEXT_DAY)).used).toBe(0);
    // And yesterday's is still what it was, for anyone still on it.
    expect((await admit("user", "back", 1_000, 30, DAY)).used).toBe(190_000);
  });

  it("charges a call to the date it was let in on, and reads that same count", async () => {
    // The check and the charge are given the date; neither works it out. If
    // each read the clock, a call let in a second before midnight would be
    // checked against one day and charged to the next, and the day that is
    // checked would never fill.
    const { admit, addDailyTokens } = await load();
    await admit("user", "call", 5_000, 30, DAY);
    await addDailyTokens("user", 3_000, DAY);
    expect(store.strings.get(`tok:user:${DAY}`)).toBe(3_000);
    expect(store.strings.has(`tok:user:${NEXT_DAY}`)).toBe(false);
    expect((await admit("user", "next", 5_000, 30, DAY)).used).toBe(3_000);
  });

  it("keeps a week's count for ten days, said once", async () => {
    // Longer than the fifty hours for which a date can be claimed by
    // anyone anywhere. Kept for less, a date could be drawn on twice.
    const { addDailyTokens } = await load();
    await addDailyTokens("user", 100, DAY);
    expect(store.log).toContainEqual([
      "EXPIRE",
      `tok:user:${DAY}`,
      "864000",
      "NX",
    ]);
  });

  it("reads what was used on a date, for the readout", async () => {
    const { getDailyTokens, addDailyTokens } = await load();
    expect(await getDailyTokens("user", DAY)).toBe(0);
    await addDailyTokens("user", 12_000, DAY);
    expect(await getDailyTokens("user", DAY)).toBe(12_000);
    expect(await getDailyTokens("user", NEXT_DAY)).toBe(0);
  });

  it("says it does not know when the store cannot be read, where it used to say nothing was used", async () => {
    // "Nothing used" in the afternoon read as the limit having started
    // again early. (A call is still let in on a store error: see below.)
    const { getDailyTokens } = await load();
    store.fetcher.mockRejectedValueOnce(new Error("timeout"));
    expect(await getDailyTokens("user", DAY)).toBeNull();
    // With no store at all there is nothing to count: that is still 0.
    const without = await load(false);
    expect(await without.getDailyTokens("user", DAY)).toBe(0);
  });

  it("holds and the per-minute guard are the person's, whatever the date", async () => {
    // A burst that straddles two dates is still one burst.
    const { admit } = await load();
    await admit("user", "a", 90_000, 30, DAY);
    expect((await admit("user", "b", 1_000, 30, NEXT_DAY)).held).toBe(90_000);
    const seen: boolean[] = [];
    for (let i = 0; i < 3; i++) {
      seen.push(
        (await admit("user", `c-${i}`, 1, 3, i % 2 ? DAY : NEXT_DAY)).tooFast
      );
    }
    // Two were started above, so the fourth and fifth are over three.
    expect(seen).toEqual([false, true, true]);
  });
});

describe("taking back what was charged ahead of the count", () => {
  // A web search is charged when it starts; one that fails is not paid for.
  it("comes off the same person's count for the same date, and no other", async () => {
    const { addDailyTokens, returnDailyTokens, getDailyTokens } = await load();
    await addDailyTokens("user", 6_000, DAY);
    await addDailyTokens("user", 700, NEXT_DAY);
    await addDailyTokens("someone-else", 900, DAY);
    await returnDailyTokens("user", 5_000, DAY);
    expect(await getDailyTokens("user", DAY)).toBe(1_000);
    expect(await getDailyTokens("user", NEXT_DAY)).toBe(700);
    expect(await getDailyTokens("someone-else", DAY)).toBe(900);
  });

  it("takes nothing back for nothing, or for less than nothing", async () => {
    const { addDailyTokens, returnDailyTokens, getDailyTokens } = await load();
    await addDailyTokens("user", 6_000, DAY);
    const before = store.fetcher.mock.calls.length;
    await returnDailyTokens("user", 0, DAY);
    await returnDailyTokens("user", -500, DAY);
    await returnDailyTokens("user", Number.NaN, DAY);
    expect(store.fetcher.mock.calls.length).toBe(before);
    expect(await getDailyTokens("user", DAY)).toBe(6_000);
  });

  it("never reads as less than nothing used", async () => {
    // The charge was lost on its way to the store and the return was not.
    const { returnDailyTokens, getDailyTokens, admit } = await load();
    await returnDailyTokens("user", 5_000, DAY);
    expect(await getDailyTokens("user", DAY)).toBe(0);
    expect((await admit("user", "call-1", 100, 30, DAY)).used).toBe(0);
  });
});

describe("when the store is missing or down", () => {
  it("lets calls through and holds nothing, rather than block real people", async () => {
    const { admit, releaseAllowance } = await load(false);
    expect(await admit("user", "call", 50_000, 30, DAY)).toEqual({
      used: 0,
      held: 0,
      tooFast: false,
    });
    await releaseAllowance("user", "call");
    expect(store.fetcher).not.toHaveBeenCalled();
  });

  it("does the same when the store cannot be reached", async () => {
    const { admit } = await load();
    store.fetcher.mockRejectedValueOnce(new Error("timeout"));
    expect(await admit("user", "call", 50_000, 30, DAY)).toEqual({
      used: 0,
      held: 0,
      tooFast: false,
    });
  });
});

describe("the week's allowance, by plan", () => {
  /** The server reads the person's own profile from the database. */
  const profile = (row: unknown, ok = true) => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://db.example");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
    const fetched = vi.fn(
      async () =>
        ({
          ok,
          json: async () => (row === undefined ? [] : [row]),
        }) as unknown as Response
    );
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };

  it("is 30,000 on the free plan and 150,000 on Pro", async () => {
    profile({ is_admin: false, is_pro: false });
    let { getDailyTokenLimit } = await load();
    expect(await getDailyTokenLimit("token", "user-1")).toBe(30_000);
    profile({ is_admin: false, is_pro: true });
    ({ getDailyTokenLimit } = await load());
    expect(await getDailyTokenLimit("token", "user-2")).toBe(150_000);
  });

  it("is the free plan's when the profile cannot be read, or says nothing", async () => {
    // Being unable to tell never unlocks anything.
    for (const row of [undefined, {}, { is_pro: "yes" }, { is_pro: 1 }]) {
      profile(row);
      const { getDailyTokenLimit } = await load();
      expect(await getDailyTokenLimit("token", "user-1")).toBe(30_000);
    }
    profile({ is_pro: true }, false);
    const { getDailyTokenLimit } = await load();
    expect(await getDailyTokenLimit("token", "user-1")).toBe(30_000);
    expect(await getDailyTokenLimit("", "user-1")).toBe(30_000);
  });

  it("being an admin is not being on Pro", async () => {
    profile({ is_admin: true, is_pro: false });
    const { getDailyTokenLimit, planOf } = await load();
    expect(await planOf("user-1", "token")).toEqual({
      admin: true,
      pro: false,
      blocked: false,
    });
    expect(await getDailyTokenLimit("token", "user-1")).toBe(30_000);
  });

  it("reads a profile once a minute, not once a call", async () => {
    const fetched = profile({ is_admin: false, is_pro: true });
    const { planOf } = await load();
    await planOf("user-1", "token");
    await planOf("user-1", "token");
    expect(fetched).toHaveBeenCalledTimes(1);
  });
});

describe("what an admin can do about one person", () => {
  const ALICE = "11111111-1111-4111-8111-111111111111";
  const BOB = "22222222-2222-4222-8222-222222222222";
  const WEEK = "2026-11-30";

  it("counts what each person costs this week, and takes back refunds", async () => {
    const { addDailyTokens, returnDailyTokens, noteMeter, costThisWeek } =
      await load();
    await noteMeter(ALICE, "g-alice", WEEK);
    await addDailyTokens("g-alice", 900, WEEK);
    await addDailyTokens("g-alice", 100, WEEK);
    await returnDailyTokens("g-alice", 50, WEEK);
    // Bob has made no call: he is left out, not listed at nothing.
    expect(await costThisWeek([ALICE, BOB])).toEqual({ [ALICE]: 950 });
  });

  it("gives a person's week back, by their account, and keeps what it cost", async () => {
    const { addDailyTokens, noteMeter, giveWeekBack, admit, costThisWeek } =
      await load();
    // The allowance is counted under the Google identity, not the account.
    await noteMeter(ALICE, "g-alice", WEEK);
    await addDailyTokens("g-alice", 30_000, WEEK);
    expect(await giveWeekBack(ALICE)).toBe("done");
    expect((await admit("g-alice", "c", 10, 30, WEEK)).used).toBe(0);
    expect(await costThisWeek([ALICE])).toEqual({ [ALICE]: 30_000 });
  });

  it("has nothing to give back to someone who made no call this week", async () => {
    const { giveWeekBack } = await load();
    expect(await giveWeekBack(BOB)).toBe("none");
  });

  it("cannot give anything back without the store, and says so", async () => {
    const { giveWeekBack, costThisWeek } = await load(false);
    expect(await giveWeekBack(ALICE)).toBe("failed");
    expect(await costThisWeek([ALICE])).toBeNull();
  });
});

describe("Lumi stopped by an admin", () => {
  const settings = (rows: unknown, ok = true) => {
    vi.stubEnv("VITE_SUPABASE_URL", "https://db.example");
    vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
    const fetched = vi.fn(
      async () => ({ ok, json: async () => rows }) as unknown as Response
    );
    vi.stubGlobal("fetch", fetched);
    return fetched;
  };

  it("reads the pause from the app's settings, and keeps it for a moment", async () => {
    const fetched = settings([{ value: true }]);
    const { aiPaused } = await load();
    expect(await aiPaused("token")).toBe(true);
    expect(await aiPaused("token")).toBe(true);
    expect(fetched).toHaveBeenCalledTimes(1);
    expect(String((fetched.mock.calls[0] as unknown[])[0])).toContain(
      "key=eq.ai_paused"
    );
  });

  it("is not paused when the switch is off, missing or cannot be read", async () => {
    for (const [rows, ok] of [
      [[{ value: false }], true],
      [[], true],
      [[{ value: "true" }], true],
      [null, false],
    ] as const) {
      settings(rows, ok);
      const { aiPaused } = await load();
      expect(await aiPaused("token")).toBe(false);
    }
  });

  it("reads a block from the profile, but never holds back an admin", async () => {
    settings([{ is_admin: false, is_pro: true, is_blocked: true }]);
    let { planOf } = await load();
    expect((await planOf("user-1", "token")).blocked).toBe(true);
    settings([{ is_admin: true, is_pro: false, is_blocked: true }]);
    ({ planOf } = await load());
    expect((await planOf("user-1", "token")).blocked).toBe(false);
  });

  it("refuses a blocked account first, and everyone while paused", async () => {
    const { stoppedFor } = await load();
    expect(stoppedFor({ blocked: true, admin: false }, true)?.code).toBe(
      "blocked"
    );
    expect(stoppedFor({ blocked: false, admin: true }, true)?.code).toBe(
      "ai_paused"
    );
    expect(stoppedFor({ blocked: false, admin: false }, false)).toBeNull();
  });
});

describe("a Help message, emailed once", () => {
  it("lets each message through once, and each person a few a day", async () => {
    const { supportMailAllowed, SUPPORT_MAILS_A_DAY } = await load();
    expect(await supportMailAllowed("user", "t-1", "2026-12-02")).toBe(true);
    expect(await supportMailAllowed("user", "t-1", "2026-12-02")).toBe(false);
    for (let i = 2; i <= SUPPORT_MAILS_A_DAY; i++) {
      expect(await supportMailAllowed("user", `t-${i}`, "2026-12-02")).toBe(
        true
      );
    }
    expect(await supportMailAllowed("user", "t-extra", "2026-12-02")).toBe(
      false
    );
    // Someone else, and the next day, start afresh.
    expect(await supportMailAllowed("other", "t-o", "2026-12-02")).toBe(true);
    expect(await supportMailAllowed("user", "t-next", "2026-12-03")).toBe(true);
  });
});
