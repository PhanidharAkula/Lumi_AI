import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  pro: true,
  paused: false,
  blocked: false,
  used: 0 as number | null,
  added: [] as { who: string; seconds: number; week: string }[],
  counted: [] as string[],
}));

vi.mock("../api/_auth.js", () => ({
  getAuthedUser: async (req: any) =>
    req.headers?.authorization
      ? { ok: true, userId: "user-1", token: "t" }
      : { ok: false, status: 401 },
}));
vi.mock("../api/_ratelimit.js", async (actual) => ({
  stoppedFor: ((await actual()) as any).stoppedFor,
  aiPaused: async () => state.paused,
  planOf: async () => ({
    admin: false,
    pro: state.pro,
    blocked: state.blocked,
  }),
  getListenSeconds: async () => state.used,
  addListenSeconds: async (who: string, seconds: number, week: string) => {
    state.added.push({ who, seconds, week });
  },
  countCall: async (kind: string) => {
    state.counted.push(kind);
  },
}));

function makeResponse() {
  const res: any = {
    statusCode: 200,
    headers: {},
    chunks: [] as Buffer[],
    body: "",
  };
  res.setHeader = (k: string, v: string) => (res.headers[k.toLowerCase()] = v);
  res.write = (c: Buffer) => res.chunks.push(c);
  res.end = (c?: string) => {
    if (c) res.body = c;
  };
  return res;
}
const ask = (text: unknown, method = "POST") => ({
  method,
  headers: { authorization: "Bearer t", "x-lumi-zone": "Asia/Kolkata" },
  body: { text },
});

let handler: (req: any, res: any) => Promise<void>;
let spoken: (v: unknown) => string;
let evenPace: (a: unknown) => [number, number, number][];
let secondsFor: (t: string) => number;
const voice = vi.fn();

beforeEach(async () => {
  vi.resetModules();
  state.pro = true;
  state.used = 0;
  state.added = [];
  state.counted = [];
  voice.mockReset();
  voice.mockResolvedValue(
    new Response(new Uint8Array([1, 2, 3]), { status: 200 })
  );
  vi.stubGlobal("fetch", voice);
  vi.stubEnv("ELEVENLABS_API_KEY", "key");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-28T12:00:00Z"));
  const mod = await import("../api/speak");
  handler = mod.default;
  spoken = mod.spoken;
  evenPace = mod.evenPace;
  secondsFor = mod.secondsFor;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("an answer read aloud", () => {
  it("speaks for nobody while Lumi is paused or the account is blocked, but still says the time left", async () => {
    for (const [paused, blocked, code] of [
      [true, false, "ai_paused"],
      [false, true, "blocked"],
    ] as const) {
      state.paused = paused;
      state.blocked = blocked;
      const res = makeResponse();
      await handler(ask("Osmosis is the movement of water."), res);
      expect(res.statusCode).toBe(403);
      expect(JSON.parse(res.body).code).toBe(code);
      const readout = makeResponse();
      await handler(
        { method: "GET", headers: { authorization: "Bearer t" } },
        readout
      );
      expect(readout.statusCode).toBe(200);
    }
    expect(voice).not.toHaveBeenCalled();
    expect(state.added).toEqual([]);
    state.paused = false;
    state.blocked = false;
  });

  it("is for someone signed in, on Pro, and nothing is spoken for anyone else", async () => {
    const nobody = makeResponse();
    await handler(
      { method: "POST", headers: {}, body: { text: "Hi" } },
      nobody
    );
    expect(nobody.statusCode).toBe(401);
    state.pro = false;
    const free = makeResponse();
    await handler(ask("Osmosis is the movement of water."), free);
    expect(free.statusCode).toBe(403);
    expect(JSON.parse(free.body).code).toBe("pro_only");
    expect(voice).not.toHaveBeenCalled();
    expect(state.added).toEqual([]);
  });

  it("sends the words to the voice, sends the sound back and counts the time", async () => {
    const text = "Osmosis is the movement of water across a membrane. ".repeat(
      3
    );
    const res = makeResponse();
    await handler(ask(text), res);
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toBe("audio/mpeg");
    expect(Buffer.concat(res.chunks)).toEqual(Buffer.from([1, 2, 3]));
    const [url, init] = voice.mock.calls[0]!;
    expect(String(url)).toContain("api.elevenlabs.io/v1/text-to-speech/");
    expect(init.headers["xi-api-key"]).toBe("key");
    expect(JSON.parse(init.body).text).toBe(text.trim());
    // About fifteen characters a second, in the person's own week.
    expect(state.added).toEqual([
      { who: "user-1", seconds: secondsFor(text.trim()), week: "2026-11-23" },
    ]);
    expect(state.counted).toEqual(["listen"]);
  });

  it("reads in the female voice unless the male one is asked for, and in no other", async () => {
    const used = async (voice: unknown) => {
      voice === undefined
        ? await handler(ask("Read this."), makeResponse())
        : await handler(
            { ...ask("Read this."), body: { text: "Read this.", voice } },
            makeResponse()
          );
      return String(voice_calls().at(-1)![0]);
    };
    const voice_calls = () => voice.mock.calls;
    const female = await used(undefined);
    expect(female).toContain("/text-to-speech/hpp4J3VqNfWAUOO0d1Us/");
    // Each voice is read at its own pace.
    const said = () => JSON.parse(voice.mock.calls.at(-1)![1].body);
    expect(said().voice_settings.speed).toBe(1.08);
    expect(await used("female")).toBe(female);
    expect(await used("male")).toContain(
      "/text-to-speech/cjVigY5qzO86Huf0OWal/"
    );
    expect(said().voice_settings.speed).toBe(0.91);
    // A voice id of someone's own choosing is not taken.
    expect(await used("JBFqnCBsd6RMkjVDRZzb")).toBe(female);
    expect(await used({ id: "x" })).toBe(female);
  });

  it("refuses once the week's ten minutes are used, and says when they start again", async () => {
    state.used = 600;
    const res = makeResponse();
    await handler(ask("One more answer."), res);
    expect(res.statusCode).toBe(429);
    expect(JSON.parse(res.body)).toMatchObject({
      code: "listen_used",
      error: "You've used this week's listening time.",
      resetsAt: "2026-11-29T18:30:00.000Z",
    });
    expect(voice).not.toHaveBeenCalled();
    // Nearly used: an answer that does not fit is not started.
    state.used = 595;
    const long = makeResponse();
    await handler(ask("x".repeat(300)), long);
    expect(long.statusCode).toBe(429);
    expect(JSON.parse(long.body).error).toMatch(/isn't enough/);
  });

  it("charges nothing when the voice fails or is not set up", async () => {
    voice.mockResolvedValueOnce(new Response("no", { status: 500 }));
    const failed = makeResponse();
    await handler(ask("Read this."), failed);
    expect(failed.statusCode).toBe(502);
    // The service's monthly allowance is spent: not something to try again.
    voice.mockResolvedValueOnce(
      new Response('{"detail":{"code":"quota_exceeded"}}', { status: 401 })
    );
    const spent = makeResponse();
    await handler(ask("Read this."), spent);
    expect(spent.statusCode).toBe(503);
    expect(JSON.parse(spent.body).error).toBe(
      "Listening is unavailable right now."
    );
    vi.stubEnv("ELEVENLABS_API_KEY", "");
    const unset = makeResponse();
    await handler(ask("Read this."), unset);
    expect(unset.statusCode).toBe(503);
    expect(state.added).toEqual([]);
  });

  it("says how much of the week is used", async () => {
    state.used = 120;
    const res = makeResponse();
    await handler(ask(undefined, "GET"), res);
    expect(JSON.parse(res.body)).toMatchObject({ used: 120, limit: 600 });
  });

  it("reads no more than one reading may be, to the end of a sentence", () => {
    const long = "This is one sentence of the answer. ".repeat(400);
    const cut = spoken(long);
    expect(cut.length).toBeLessThanOrEqual(5_400);
    expect(cut.endsWith(".")).toBe(true);
    expect(spoken("  short   text ")).toBe("short text");
    expect(spoken(42)).toBe("");
    expect(secondsFor("x".repeat(150))).toBe(10);
  });

  /** Letters said at `pace` characters a second, one sentence after another. */
  const said = (sentences: [string, number][]) => {
    const characters: string[] = [];
    const starts: number[] = [];
    const ends: number[] = [];
    let t = 0;
    for (const [text, pace] of sentences) {
      for (const ch of `${text} `) {
        characters.push(ch);
        starts.push(t);
        t += 1 / pace;
        ends.push(t);
      }
    }
    return {
      characters,
      character_start_times_seconds: starts,
      character_end_times_seconds: ends,
    };
  };

  it("brings every sentence to the pace of the middle one, a little at a time", () => {
    const plan = evenPace(
      said([
        ["Osmosis is the movement of water across a membrane.", 17],
        ["No energy is needed because the water moves down its gradient.", 15],
        ["A cell placed in salty water loses water and shrinks.", 13.5],
      ])
    );
    expect(plan).toHaveLength(3);
    // The quick one is slowed, the middle one left, the slow one quickened.
    expect(plan[0]![2]).toBeLessThan(1);
    expect(plan[1]![2]).toBeCloseTo(1, 2);
    expect(plan[2]![2]).toBeGreaterThan(1);
    // Played at those speeds, the three are within a few percent of one pace.
    const heard = [17 * plan[0]![2], 15 * plan[1]![2], 13.5 * plan[2]![2]];
    expect(Math.max(...heard) / Math.min(...heard)).toBeLessThan(1.03);
    // Never by more than can pass unnoticed: a sentence twice as quick as
    // the rest is brought part of the way and no further.
    const wild = evenPace(
      said([
        ["Osmosis is the movement of water across a membrane.", 30],
        ["No energy is needed because the water moves down its gradient.", 15],
        ["A cell placed in salty water loses water and shrinks.", 15],
      ])
    );
    expect(wild[0]![2]).toBe(0.86);
    for (const [, , rate] of plan) {
      expect(rate).toBeGreaterThanOrEqual(0.86);
      expect(rate).toBeLessThanOrEqual(1.14);
    }
    // One after another, with no part of the sound left out.
    expect(plan[0]![0]).toBe(0);
    expect(plan[1]![0]).toBeCloseTo(plan[0]![1], 2);
  });

  it("leaves a short sentence, a single sentence and nonsense as recorded", () => {
    const plan = evenPace(
      said([
        ["Yes.", 30],
        ["Osmosis is the movement of water across a membrane.", 16],
        ["No energy is needed because the water moves down its gradient.", 16],
      ])
    );
    expect(plan[0]![2]).toBe(1);
    expect(
      evenPace(said([["Only one sentence is said in this answer.", 16]]))
    ).toEqual([]);
    for (const junk of [null, {}, { characters: ["a"] }, "text", 7]) {
      expect(evenPace(junk)).toEqual([]);
    }
  });

  it("sends the male voice's sound with the pace to play it at", async () => {
    const alignment = said([
      ["Osmosis is the movement of water across a membrane.", 18],
      ["No energy is needed because the water moves down its gradient.", 14],
    ]);
    voice.mockResolvedValueOnce(
      new Response(JSON.stringify({ audio_base64: "QUJD", alignment }), {
        status: 200,
      })
    );
    const res = makeResponse();
    await handler(
      { ...ask("Read this."), body: { text: "Read this.", voice: "male" } },
      res
    );
    expect(String(voice.mock.calls.at(-1)![0])).toContain("/with-timestamps");
    expect(res.headers["content-type"]).toBe("application/json");
    const sent = JSON.parse(res.body);
    expect(sent.audio).toBe("QUJD");
    expect(sent.pace).toHaveLength(2);
    expect(state.added).toHaveLength(1);
  });

  it("does not take a decimal point for the end of a sentence", () => {
    const plan = evenPace(
      said([
        ["The value of pi is about 3.14 and it never ends at all.", 17],
        ["A circle of radius 2.5 has an area close to 19.6 square units.", 14],
      ])
    );
    expect(plan).toHaveLength(2);
  });

  it("charges nothing for a male reading that came back without sound", async () => {
    voice.mockResolvedValueOnce(
      new Response(JSON.stringify({ alignment: null }), { status: 200 })
    );
    const before = state.added.length;
    const res = makeResponse();
    await handler(
      { ...ask("Read this."), body: { text: "Read this.", voice: "male" } },
      res
    );
    expect(res.statusCode).toBe(502);
    expect(state.added).toHaveLength(before);
  });
});
