/**
 * Who the day's allowance is counted for: the person, not the account. An
 * account can be deleted and made again in a minute, with a new id.
 */
import { describe, expect, it } from "vitest";
import { meterIdOf } from "../api/_auth";

/** The user record the sign-in service returns, cut down to what matters. */
const signedInWith = (identities: unknown) => ({
  id: "2f1c0f0e-0000-4000-8000-000000000001",
  email: "someone@example.test",
  // What the person can edit about themselves. Never read.
  user_metadata: { sub: "999", full_name: "Someone" },
  identities,
});

describe("who the allowance is counted for", () => {
  it("is the identity Google gave the person", () => {
    expect(
      meterIdOf(
        signedInWith([
          {
            identity_id: "8f0e0000-0000-4000-8000-00000000000a",
            id: "104512345678901234567",
            provider: "google",
            identity_data: {
              sub: "104512345678901234567",
              email: "someone@example.test",
            },
          },
        ])
      )
    ).toBe("g-104512345678901234567");
  });

  it("is the same for an account made again after it was deleted", () => {
    const google = {
      provider: "google",
      identity_data: { sub: "104512345678901234567" },
    };
    const first = { ...signedInWith([google]), id: "account-one" };
    const again = { ...signedInWith([google]), id: "account-two" };
    expect(meterIdOf(first)).toBe(meterIdOf(again));
  });

  it("is left to the account's id when there is no such identity", () => {
    for (const user of [
      null,
      undefined,
      {},
      signedInWith(undefined),
      signedInWith([]),
      signedInWith("google"),
      signedInWith([{ provider: "github", identity_data: { sub: "42" } }]),
      signedInWith([{ provider: "google" }]),
      signedInWith([{ provider: "google", identity_data: {} }]),
      signedInWith([{ provider: "google", identity_data: { sub: 42 } }]),
    ]) {
      expect(meterIdOf(user)).toBeUndefined();
    }
  });

  it("takes nothing that could change the name of a key in the store", () => {
    for (const sub of [
      "",
      "a:b",
      "tok:someone-else",
      "a b",
      "x".repeat(65),
      "é",
    ]) {
      expect(
        meterIdOf(
          signedInWith([{ provider: "google", identity_data: { sub } }])
        )
      ).toBeUndefined();
    }
  });

  it("does not read what the person can edit about themselves", () => {
    expect(
      meterIdOf({
        id: "account",
        user_metadata: { sub: "104512345678901234567", provider: "google" },
        app_metadata: { provider: "google" },
      })
    ).toBeUndefined();
  });
});
