import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_NOT_RENEWED, sessionNotRenewed } from "@data/errors";
import {
  BODY_MS,
  FIRST_BYTE_MS,
  TRANSFER_TIMEOUT_MS,
  WRITE_FIRST_BYTE_MS,
  guardedFetch,
} from "./guardedFetch";

const KEY = "the-public-key";
const DB = "https://project.supabase.co";
const asUser = { headers: { Authorization: "Bearer a-persons-token" } };
const asNobody = { headers: { Authorization: `Bearer ${KEY}` } };

/** A stand-in for the network: it notes what it was sent, and answers (or
 *  does not) as the test says. */
function network() {
  const sent: { url: string; signal: AbortSignal }[] = [];
  let answer: (url: string) => Promise<Response> = async () =>
    new Response("[]", { status: 200 });
  const send = ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const signal = init!.signal as AbortSignal;
    sent.push({ url, signal });
    return new Promise<Response>((resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
      answer(url).then(resolve, reject);
    });
  }) as typeof fetch;
  return {
    sent,
    send,
    never: () => (answer = () => new Promise(() => {})),
    answers: (status: number, body = "{}") =>
      (answer = async () => new Response(body, { status })),
    fails: (error: unknown) => (answer = () => Promise.reject(error)),
  };
}

let net: ReturnType<typeof network>;
let signedIn: boolean;
let go: typeof fetch;

beforeEach(() => {
  vi.useFakeTimers();
  net = network();
  signedIn = true;
  go = guardedFetch({
    publicKey: KEY,
    signedIn: () => signedIn,
    fetch: net.send,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("a request with no sign-in on it", () => {
  it("is not sent while someone is signed in", async () => {
    // The session could not be renewed, so the SDK fell back to the public
    // key. Sent like that, the database answers with no rows and no error,
    // and the account looks empty.
    for (const url of [
      `${DB}/rest/v1/classes?select=*`,
      `${DB}/storage/v1/object/files/a.pdf`,
      `${DB}/rest/v1/rpc/set_my_region`,
    ]) {
      const error = await go(url, asNobody).catch((e) => e);
      expect(error.message).toBe(SESSION_NOT_RENEWED);
      // Named so that the database client does not try it again at once.
      expect(error.name).toBe("AbortError");
    }
    expect(net.sent).toHaveLength(0);
  });

  it("is recognised by the screens after the database client has wrapped it", () => {
    // The client reports a failed fetch as "<name>: <message>".
    expect(
      sessionNotRenewed({ message: `AbortError: ${SESSION_NOT_RENEWED}` })
    ).toBe(true);
    expect(sessionNotRenewed(new Error(SESSION_NOT_RENEWED))).toBe(true);
    expect(sessionNotRenewed({ message: "TypeError: Failed to fetch" })).toBe(
      false
    );
    expect(sessionNotRenewed(null)).toBe(false);
  });

  it("is sent when nobody is signed in, and when it carries a sign-in", async () => {
    signedIn = false;
    await go(`${DB}/rest/v1/classes`, asNobody);
    signedIn = true;
    await go(`${DB}/rest/v1/classes`, asUser);
    expect(net.sent).toHaveLength(2);
  });

  it("never holds back the session's own requests", async () => {
    // Renewing a session is done with the public key, by design.
    await go(`${DB}/auth/v1/token?grant_type=refresh_token`, {
      ...asNobody,
      method: "POST",
    });
    expect(net.sent).toHaveLength(1);
  });
});

describe("a request that gets no answer", () => {
  const outcome = (promise: Promise<unknown>) => {
    let state = "waiting";
    promise.then(
      () => (state = "answered"),
      (e) => (state = `stopped: ${e.name}`)
    );
    return () => state;
  };

  it("is stopped after ten seconds for a read, twenty for a write", async () => {
    net.never();
    const read = outcome(go(`${DB}/rest/v1/classes`, asUser));
    const write = outcome(
      go(`${DB}/rest/v1/classes`, { ...asUser, method: "POST" })
    );
    await vi.advanceTimersByTimeAsync(FIRST_BYTE_MS - 1);
    expect(read()).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    // Stopped in a way the database client does not retry by itself: the
    // query cache's retries are the only ones.
    expect(read()).toBe("stopped: AbortError");
    expect(write()).toBe("waiting");
    await vi.advanceTimersByTimeAsync(WRITE_FIRST_BYTE_MS - FIRST_BYTE_MS);
    expect(write()).toBe("stopped: AbortError");
  });

  it("gives the session's own requests the short limit too", async () => {
    net.never();
    const renew = outcome(
      go(`${DB}/auth/v1/token?grant_type=refresh_token`, { method: "POST" })
    );
    await vi.advanceTimersByTimeAsync(FIRST_BYTE_MS);
    expect(renew()).toBe("stopped: AbortError");
  });

  it("leaves an upload or a download alone for minutes", async () => {
    net.never();
    const upload = outcome(
      go(`${DB}/storage/v1/object/files/lecture.pdf`, {
        ...asUser,
        method: "POST",
      })
    );
    await vi.advanceTimersByTimeAsync(TRANSFER_TIMEOUT_MS - 1);
    expect(upload()).toBe("waiting");
    await vi.advanceTimersByTimeAsync(1);
    expect(upload()).toBe("stopped: AbortError");
  });

  it("is also stopped when the answer starts and then stops part-way", async () => {
    await go(`${DB}/rest/v1/flashcard_history`, asUser);
    const { signal } = net.sent[0]!;
    // The answer has begun, so the first limit no longer applies...
    await vi.advanceTimersByTimeAsync(FIRST_BYTE_MS + 5_000);
    expect(signal.aborted).toBe(false);
    // ...but it still has to finish.
    await vi.advanceTimersByTimeAsync(BODY_MS);
    expect(signal.aborted).toBe(true);
  });

  it("stops at once when whoever asked gives up", async () => {
    net.never();
    const asker = new AbortController();
    const request = outcome(
      go(`${DB}/rest/v1/classes`, { ...asUser, signal: asker.signal })
    );
    asker.abort(new DOMException("gone", "AbortError"));
    await vi.advanceTimersByTimeAsync(0);
    expect(request()).toBe("stopped: AbortError");
  });
});

describe("a request that fails", () => {
  it("is passed on as a failure the database client will not retry", async () => {
    net.fails(new TypeError("Failed to fetch"));
    const error = await go(`${DB}/rest/v1/classes`, asUser).catch((e) => e);
    expect(error.name).toBe("AbortError");
    expect(error.message).toBe("Failed to fetch");
  });

  it("is left as it is for the session's own requests", async () => {
    // The auth SDK decides what each kind of failure means.
    const failure = new TypeError("Failed to fetch");
    net.fails(failure);
    await expect(
      go(`${DB}/auth/v1/token?grant_type=refresh_token`, { method: "POST" })
    ).rejects.toBe(failure);
  });
});

describe("a server error while the session is renewed", () => {
  const renew = () =>
    go(`${DB}/auth/v1/token?grant_type=refresh_token`, { method: "POST" });

  it("is passed on as one the SDK waits out, so nobody is signed out", async () => {
    for (const status of [500, 501, 507, 529]) {
      net.answers(status);
      expect((await renew()).status).toBe(503);
    }
  });

  it("leaves alone what the SDK already handles, and every real answer", async () => {
    for (const status of [200, 400, 401, 429, 502, 503, 504, 522]) {
      net.answers(status);
      expect((await renew()).status).toBe(status);
    }
    // A refused renewal (signed out elsewhere) still signs out here.
    net.answers(400, '{"error_code":"refresh_token_not_found"}');
    expect(await (await renew()).json()).toEqual({
      error_code: "refresh_token_not_found",
    });
  });

  it("is not touched anywhere else", async () => {
    net.answers(500);
    expect((await go(`${DB}/rest/v1/classes`, asUser)).status).toBe(500);
    expect((await go(`${DB}/auth/v1/user`, asUser)).status).toBe(500);
  });
});
