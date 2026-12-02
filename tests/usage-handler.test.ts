/**
 * The readout of the day's allowance: what was used on the person's own
 * day, out of how much, and when that day ends.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  used: 12_000 as number | null,
  limit: 200_000,
  readFor: [] as { who: string; day: string }[],
}));

vi.mock("../api/_auth.js", () => ({
  getAuthedUser: async (req: any) =>
    req.headers?.authorization
      ? {
          ok: true,
          userId: "user-1",
          token: "token",
          meterId: req.headers["x-test-google"],
        }
      : { ok: false, status: 401 },
}));

vi.mock("../api/_ratelimit.js", () => ({
  getDailyTokens: async (who: string, day: string) => {
    state.readFor.push({ who, day });
    return state.used;
  },
  getDailyTokenLimit: async () => state.limit,
  planOf: async () => ({ admin: false, pro: state.limit > 50_000 }),
}));

interface FakeResponse {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  setHeader(name: string, value: string): void;
  end(chunk?: string): void;
}
const makeResponse = (): FakeResponse => ({
  statusCode: 200,
  headers: {},
  body: "",
  setHeader(name, value) {
    this.headers[name.toLowerCase()] = value;
  },
  end(chunk) {
    this.body = chunk ?? "";
  },
});
const ask = (headers: Record<string, string> = {}, method = "GET") => ({
  method,
  headers: { authorization: "Bearer token", ...headers },
});

let handler: (req: any, res: any) => Promise<void>;

beforeEach(async () => {
  state.used = 12_000;
  state.limit = 200_000;
  state.readFor = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-28T12:00:00Z"));
  handler = (await import("../api/usage")).default;
});
afterEach(() => vi.useRealTimers());

describe("the week's allowance, read out", () => {
  it("only answers GET, and only someone signed in", async () => {
    const post = makeResponse();
    await handler(ask({}, "POST"), post);
    expect(post.statusCode).toBe(405);
    const nobody = makeResponse();
    await handler({ method: "GET", headers: {} }, nobody);
    expect(nobody.statusCode).toBe(401);
    expect(state.readFor).toEqual([]);
  });

  it("is what was used in the person's own week, and when that week ends", async () => {
    const res = makeResponse();
    // Saturday, 5:30 pm there. The week began on Monday the 23rd and ends
    // at their midnight between Sunday and Monday.
    await handler(ask({ "x-lumi-zone": "Asia/Kolkata" }), res);
    expect(res.statusCode).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      used: 12_000,
      limit: 200_000,
      remaining: 188_000,
      pro: true,
      day: "2026-11-23",
      resetsAt: "2026-11-29T18:30:00.000Z",
      resetsIn: 30.5 * 3600,
    });
    expect(state.readFor).toEqual([{ who: "user-1", day: "2026-11-23" }]);
    // Never kept by anything on the way: it is one person's, at one moment.
    expect(res.headers["cache-control"]).toBe("no-store");
  });

  it("is a different week for someone further round the world, at the same moment", async () => {
    vi.setSystemTime(new Date("2026-11-30T05:00:00Z"));
    await handler(ask({ "x-lumi-zone": "Pacific/Kiritimati" }), makeResponse());
    await handler(ask({ "x-lumi-zone": "Pacific/Pago_Pago" }), makeResponse());
    expect(state.readFor.map((r) => r.day)).toEqual([
      "2026-11-30", // Monday evening: the new week
      "2026-11-23", // Sunday evening: still the old one
    ]);
  });

  it("is UTC's week, and says when that ends, for a browser that names no zone", async () => {
    const res = makeResponse();
    await handler(ask(), res);
    expect(JSON.parse(res.body)).toMatchObject({
      day: "2026-11-23",
      resetsAt: "2026-11-30T00:00:00.000Z",
      resetsIn: 36 * 3600,
    });
  });

  it("is read for the person behind the account", async () => {
    await handler(ask({ "x-test-google": "g-1045" }), makeResponse());
    expect(state.readFor[0]!.who).toBe("g-1045");
  });

  it("never says more is left than nothing", async () => {
    state.used = 230_000;
    const res = makeResponse();
    await handler(ask(), res);
    expect(JSON.parse(res.body)).toMatchObject({ used: 230_000, remaining: 0 });
  });

  it("says it does not know when the count cannot be read, where it used to say nothing was used", async () => {
    // Answered as "0 used" in the afternoon, it looked as if the limit had
    // started again early, and the next good reading took it back. The
    // browser keeps the reading it has when this one is not OK.
    state.used = null;
    const res = makeResponse();
    await handler(ask({ "x-lumi-zone": "Asia/Kolkata" }), res);
    expect(res.statusCode).toBe(503);
    expect(JSON.parse(res.body)).toEqual({
      error: "Usage is unavailable now.",
    });
  });
});
