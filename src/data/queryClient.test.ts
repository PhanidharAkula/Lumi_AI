import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_NOT_RENEWED } from "./errors";
import { queryClient, worthRetrying } from "./queryClient";

afterEach(() => vi.unstubAllGlobals());

describe("asking again for a read that failed", () => {
  it("is done twice for an ordinary failure", () => {
    const error = { message: "AbortError: The request got no answer in time." };
    expect(worthRetrying(0, error)).toBe(true);
    expect(worthRetrying(1, error)).toBe(true);
    expect(worthRetrying(2, error)).toBe(false);
  });

  it("is not done with no connection at all: the screen says so at once", () => {
    vi.stubGlobal("navigator", { onLine: false });
    expect(worthRetrying(0, { message: "AbortError: Failed to fetch" })).toBe(
      false
    );
  });

  it("is not done while the session waits to be renewed", () => {
    expect(
      worthRetrying(0, { message: `AbortError: ${SESSION_NOT_RENEWED}` })
    ).toBe(false);
  });
});

describe("the cache's settings", () => {
  const { queries, mutations } = queryClient.getDefaultOptions();

  it("asks even when the browser says it is offline, and again on reconnecting", () => {
    // Held back until the connection returns, a screen opened offline stayed
    // on its spinner for as long as that lasted.
    expect(queries?.networkMode).toBe("always");
    expect(queries?.refetchOnReconnect).toBe(true);
    expect(queries?.retry).toBe(worthRetrying);
  });

  it("fails a save made offline there and then", () => {
    expect(mutations?.networkMode).toBe("always");
    expect(mutations?.retry).toBe(0);
  });
});
