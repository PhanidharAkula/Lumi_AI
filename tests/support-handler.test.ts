import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  allowed: true,
  ticket: null as Record<string, unknown> | null,
  brevoStatus: 201,
  sent: [] as any[],
  asked: [] as string[],
}));

vi.mock("../api/_auth.js", () => ({
  getAuthedUser: async (req: any) =>
    req.headers?.authorization
      ? { ok: true, userId: "user-1", token: "their-token" }
      : { ok: false, status: 401 },
}));
vi.mock("../api/_ratelimit.js", () => ({
  supportMailAllowed: async () => state.allowed,
}));

const ID = "11111111-2222-4333-8444-555555555555";

function makeResponse() {
  const res: any = { statusCode: 200, headers: {}, body: "" };
  res.setHeader = (k: string, v: string) => (res.headers[k.toLowerCase()] = v);
  res.end = (c?: string) => {
    if (c) res.body = c;
  };
  return res;
}
const ask = (id = ID, signedIn = true) => ({
  method: "POST",
  headers: signedIn ? { authorization: "Bearer their-token" } : {},
  body: { id },
});
const json = (res: any) => JSON.parse(res.body);

let handler: (req: any, res: any) => Promise<void>;

beforeEach(async () => {
  state.allowed = true;
  state.brevoStatus = 201;
  state.sent = [];
  state.asked = [];
  state.ticket = {
    id: ID,
    user_id: "user-1",
    email: "aarna@example.test",
    category: "bug",
    subject: "Cards missing after a PDF",
    message: "I added Chapter 4 <b>and</b> nothing came.",
    created_at: new Date().toISOString(),
  };
  vi.stubEnv("BREVO_API_KEY", "brevo-key");
  vi.stubEnv("VITE_SUPABASE_URL", "https://db.example");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "anon");
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: any) => {
      state.asked.push(String(url));
      if (String(url).includes("api.brevo.com")) {
        state.sent.push({ headers: init.headers, ...JSON.parse(init.body) });
        return { ok: state.brevoStatus < 300, status: state.brevoStatus };
      }
      if (String(url).includes("/support_tickets"))
        return {
          ok: true,
          json: async () => (state.ticket ? [state.ticket] : []),
        };
      if (String(url).includes("/profiles"))
        return { ok: true, json: async () => [{ full_name: "Aarna Vinay" }] };
      throw new Error(`unexpected ${url}`);
    })
  );
  vi.resetModules();
  handler = (await import("../api/support")).default;
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a Help message, emailed to the support inbox", () => {
  it("sends the person's own message from help@ to support, with Reply-To set to them", async () => {
    const res = makeResponse();
    await handler(ask(), res);
    expect(json(res)).toEqual({ sent: true });
    const mail = state.sent[0];
    expect(mail.headers["api-key"]).toBe("brevo-key");
    // Not from the inbox's own address: Brevo leaves those out of
    // Conversations.
    expect(mail.sender).toEqual({
      name: "Aarna Vinay via Lumi",
      email: "help@studywithlumi.com",
    });
    expect(mail.to).toEqual([
      { email: "support@studywithlumi.com", name: "Lumi AI" },
    ]);
    expect(mail.replyTo).toEqual({
      email: "aarna@example.test",
      name: "Aarna Vinay",
    });
    expect(mail.subject).toBe("Problem: Cards missing after a PDF");
    // Their words, as words: nothing they wrote becomes markup.
    expect(mail.htmlContent).toContain("&lt;b&gt;and&lt;/b&gt;");
    expect(mail.textContent).toBe("I added Chapter 4 <b>and</b> nothing came.");
    // Nothing meant for us, since it is quoted back to them under the reply.
    expect(mail.htmlContent).not.toMatch(/admin|Reply to answer/i);
    // Read with their own sign-in, and only theirs.
    expect(state.asked[0]).toContain(`id=eq.${ID}&user_id=eq.user-1`);
  });

  it("sends nothing for someone signed out, or for an id that is not one", async () => {
    const out = makeResponse();
    await handler(ask(ID, false), out);
    expect(out.statusCode).toBe(401);
    const bad = makeResponse();
    await handler(ask("not-an-id"), bad);
    expect(bad.statusCode).toBe(400);
    expect(state.sent).toHaveLength(0);
  });

  it("sends nothing for a message that is not theirs, or not new", async () => {
    state.ticket = null;
    const other = makeResponse();
    await handler(ask(), other);
    expect(other.statusCode).toBe(404);
    state.ticket = {
      ...(state.ticket ?? {}),
      id: ID,
      user_id: "user-1",
      email: "a@example.test",
      category: "general",
      subject: "Old",
      message: "x",
      created_at: new Date(Date.now() - 60 * 60_000).toISOString(),
    };
    const old = makeResponse();
    await handler(ask(), old);
    expect(json(old)).toEqual({ sent: false, reason: "too_old" });
    expect(state.sent).toHaveLength(0);
  });

  it("sends a message once, and not past the day's limit", async () => {
    state.allowed = false;
    const res = makeResponse();
    await handler(ask(), res);
    expect(json(res)).toEqual({ sent: false, reason: "already_or_limit" });
    expect(state.sent).toHaveLength(0);
  });

  it("without a Brevo key, sends nothing and says so; the message is saved all the same", async () => {
    vi.stubEnv("BREVO_API_KEY", "");
    const res = makeResponse();
    await handler(ask(), res);
    expect(json(res)).toEqual({ sent: false, reason: "not_configured" });
    expect(state.asked).toHaveLength(0);
  });

  it("keeps the subject to one line", async () => {
    state.ticket = { ...state.ticket!, subject: "Two\nlines\r\n here" };
    await handler(ask(), makeResponse());
    expect(state.sent[0].subject).toBe("Problem: Two lines here");
  });

  it("says when Brevo refuses", async () => {
    state.brevoStatus = 401;
    vi.spyOn(console, "error").mockImplementation(() => {});
    const res = makeResponse();
    await handler(ask(), res);
    expect(res.statusCode).toBe(502);
  });
});
