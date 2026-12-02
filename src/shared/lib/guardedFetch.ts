/**
 * The `fetch` the database client is given: every request it makes goes
 * through here.
 *
 * Three things are decided here, each of them a way the app used to get
 * stuck or go wrong on a poor connection, or on coming back to a tab that
 * had been left open:
 *
 *  1. How long a request may take. Without a limit, a connection that has
 *     gone dead (typically the first request on a phone tab reopened after a
 *     long while) gives a fetch that never answers and never fails, and the
 *     screen waiting on it stays on its spinner until the page is reloaded
 *     by hand.
 *  2. That nothing is asked for as nobody while someone is signed in.
 *  3. That a server error while the session is being renewed does not sign
 *     anyone out.
 */
import { SESSION_NOT_RENEWED } from "@data/errors";

// An answer has to START within a few seconds, and then has to FINISH. The
// second limit was missing: the first was cleared the moment the answer
// began, so one that stopped half-way was waited for without end.
export const FIRST_BYTE_MS = 10_000;
// A write is given longer to be acknowledged: cutting it short does not undo
// it on the server, it only hides whether it happened.
export const WRITE_FIRST_BYTE_MS = 20_000;
export const BODY_MS = 30_000;
// Storage transfers (uploads/downloads) need far more headroom than a query
// and don't gate any loader, so they get a generous ceiling instead.
export const TRANSFER_TIMEOUT_MS = 300_000;

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === "string") return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

/**
 * A failure the database client will not retry by itself. Left to itself it
 * retries a failed read three more times, a second and more apart, and the
 * query cache then retries the whole of that twice: on a dead connection the
 * two together kept a first load on its spinner for four and a half minutes
 * before any screen said something was wrong (267 seconds, measured). One of
 * the two is enough, and the cache's is the one the screens can see (see
 * queryClient.ts).
 */
const stopped = (message: string) => new DOMException(message, "AbortError");

/** Statuses the auth SDK already treats as "the server is having trouble,
 *  keep the session and try again". */
const RETRIED_BY_AUTH = [502, 503, 504, 520, 521, 522, 523, 524, 530];

/**
 * A server error while renewing the session is not the person's doing, and
 * must not sign them out. The SDK keeps the session for the statuses above
 * and removes it for any other, a plain 500 among them: one bad moment on
 * the auth server and everyone whose session came up for renewal in it was
 * sent to the sign-in screen (reproduced). Every 5xx is passed on as the
 * one the SDK waits out.
 */
function asTemporary(response: Response): Response {
  if (response.status < 500 || RETRIED_BY_AUTH.includes(response.status)) {
    return response;
  }
  return new Response(response.body, {
    status: 503,
    statusText: "Service Unavailable",
    headers: response.headers,
  });
}

export interface Guard {
  /** The app's public key: what a request carries when it has no sign-in. */
  publicKey: string;
  /** Whether someone is signed in on this browser at this moment. */
  signedIn: () => boolean;
  /** The real thing, or a stand-in under test. */
  fetch?: typeof fetch;
}

// AbortController + setTimeout (not AbortSignal.timeout/any) for universal mobile
// support. Forwards any upstream signal so callers can still cancel early.
export function guardedFetch(guard: Guard): typeof fetch {
  const send = guard.fetch ?? ((input, init) => fetch(input, init));

  /**
   * True for a request that carries only the public key although someone is
   * signed in on this browser.
   *
   * It happens when the session has run out and cannot be renewed just then
   * (the auth server gives no answer, or there is no connection for that one
   * request): the SDK then sends the request anyway, as nobody. The database
   * answers nobody with no rows and no error, so every list came back empty
   * and the app drew an empty account: someone returning to the tab after
   * an hour was shown "what are you studying?", the screen for a brand-new
   * person, with all their classes apparently gone (reproduced). Stopped
   * here, the request fails instead, what was on screen stays, and it is
   * asked for again once the session has been renewed.
   */
  const withoutItsSignIn = (init: RequestInit | undefined) =>
    new Headers(init?.headers).get("authorization") ===
      `Bearer ${guard.publicKey}` && guard.signedIn();

  return (input, init) => {
    const url = requestUrl(input);
    const transfer = url.includes("/storage/v1/");
    const session = url.includes("/auth/v1/");
    const method = (
      init?.method ??
      (typeof Request !== "undefined" && input instanceof Request
        ? input.method
        : "GET")
    ).toUpperCase();
    const read = method === "GET" || method === "HEAD";

    if (!session && withoutItsSignIn(init)) {
      return Promise.reject(stopped(SESSION_NOT_RENEWED));
    }

    const controller = new AbortController();
    let timer = setTimeout(
      () => controller.abort(stopped("The request got no answer in time.")),
      transfer
        ? TRANSFER_TIMEOUT_MS
        : read || session
          ? FIRST_BYTE_MS
          : WRITE_FIRST_BYTE_MS
    );
    const upstream = init?.signal;
    if (upstream) {
      if (upstream.aborted) controller.abort(upstream.reason);
      else
        upstream.addEventListener(
          "abort",
          () => controller.abort(upstream.reason),
          { once: true }
        );
    }
    return send(input, { ...init, signal: controller.signal }).then(
      (response) => {
        clearTimeout(timer);
        // (Firing after the answer has been read in full does nothing.)
        timer = setTimeout(
          () => controller.abort(stopped("The answer stopped part-way.")),
          transfer ? TRANSFER_TIMEOUT_MS : BODY_MS
        );
        return url.includes("/auth/v1/token")
          ? asTemporary(response)
          : response;
      },
      (error: unknown) => {
        clearTimeout(timer);
        // The session's own requests are left as they are: the auth SDK
        // decides what to do about each kind of failure.
        if (
          session ||
          (error as { name?: string } | null)?.name === "AbortError"
        ) {
          throw error;
        }
        throw stopped(String((error as Error | null)?.message ?? error));
      }
    );
  };
}
