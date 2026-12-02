import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  rows: [] as { key: string; value: unknown }[],
  profile: null as { is_admin?: boolean; is_pro?: boolean } | null,
  fail: false,
  calls: [] as string[],
}));

vi.mock("@shared/lib/supabaseClient", () => ({
  supabase: {
    from: (table: string) => {
      db.calls.push(table);
      const error = db.fail ? { message: "offline" } : null;
      if (table === "app_settings") {
        return {
          select: async () => ({ data: db.fail ? null : db.rows, error }),
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: async () => ({
              data: db.fail ? null : db.profile,
              error,
            }),
          }),
        }),
      };
    },
  },
}));

import {
  proQuery,
  readStoredPro,
  adminQuery,
  fetchAppSettings,
  forgetStoredAdmin,
  readStoredAdmin,
  readStoredSettings,
  settingsFrom,
  settingsQuery,
} from "./settings";

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  db.rows = [];
  db.profile = null;
  db.fail = false;
  db.calls = [];
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("the settings table, as the app reads it", () => {
  it("has sensible defaults for anything not saved", () => {
    expect(settingsFrom([])).toEqual({
      maintenance: false,
      deletion: true,
      announcement: "",
      aiPaused: false,
      signupsOpen: true,
    });
    expect(settingsFrom(null)).toEqual(settingsFrom([]));
  });

  it("reads each setting from its row", () => {
    expect(
      settingsFrom([
        { key: "maintenance_mode", value: true },
        { key: "account_deletion_enabled", value: false },
        { key: "announcement", value: "  Exams start Monday.  " },
        { key: "ai_paused", value: true },
        { key: "signups_open", value: false },
        { key: "daily_token_limit", value: 200000 },
        { key: "something_else", value: 1 },
      ])
    ).toEqual({
      maintenance: true,
      deletion: false,
      announcement: "Exams start Monday.",
      aiPaused: true,
      signupsOpen: false,
    });
  });

  it("does not take a broken value for a real one", () => {
    const settings = settingsFrom([
      { key: "maintenance_mode", value: "true" },
      { key: "announcement", value: 42 },
      { key: "daily_token_limit", value: "lots" },
    ]);
    expect(settings.maintenance).toBe(false);
    expect(settings.announcement).toBe("");
  });
});

describe("remembering the settings between visits", () => {
  it("has nothing to start from on a browser that has never read them", () => {
    expect(readStoredSettings()).toBeUndefined();
    expect(settingsQuery(true).initialData()).toBeUndefined();
  });

  it("starts the next visit from what the last one read", async () => {
    db.rows = [{ key: "account_deletion_enabled", value: false }];
    const read = await fetchAppSettings();
    expect(read.deletion).toBe(false);
    // The next visit: before any request has been made.
    expect(settingsQuery(true).initialData()).toEqual(read);
    // And it is marked as due for checking again straight away.
    expect(settingsQuery(true).initialDataUpdatedAt).toBe(0);
  });

  it("asks for every setting in one request", async () => {
    await fetchAppSettings();
    expect(db.calls).toEqual(["app_settings"]);
  });

  it("keeps what it had when a read fails", async () => {
    db.rows = [{ key: "announcement", value: "Hello" }];
    await fetchAppSettings();
    db.fail = true;
    await expect(fetchAppSettings()).rejects.toBeTruthy();
    expect(readStoredSettings()?.announcement).toBe("Hello");
  });

  it("ignores a stored copy that cannot be read", () => {
    store.set("lumi:app-settings", "{not json");
    expect(readStoredSettings()).toBeUndefined();
  });

  it("carries on when storage is blocked", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readStoredSettings()).toBeUndefined();
    await expect(fetchAppSettings()).resolves.toMatchObject({ deletion: true });
  });
});

describe("remembering who is an admin", () => {
  it("knows nothing about someone it has never asked about", () => {
    expect(readStoredAdmin("ana")).toBeUndefined();
    expect(readStoredAdmin(null)).toBeUndefined();
    expect(adminQuery(null).enabled).toBe(false);
  });

  it("remembers the answer for that person only", async () => {
    db.profile = { is_admin: true };
    expect(await adminQuery("ana").queryFn()).toBe(true);
    expect(adminQuery("ana").initialData()).toBe(true);
    // Someone else on the same browser starts from nothing.
    expect(adminQuery("ben").initialData()).toBeUndefined();
  });

  it("remembers a no as well as a yes", async () => {
    db.profile = { is_admin: false };
    expect(await adminQuery("ana").queryFn()).toBe(false);
    expect(readStoredAdmin("ana")).toBe(false);
    db.profile = null; // no profile row at all
    expect(await adminQuery("ana").queryFn()).toBe(false);
  });

  it("forgets on sign-out", async () => {
    db.profile = { is_admin: true };
    await adminQuery("ana").queryFn();
    forgetStoredAdmin();
    expect(readStoredAdmin("ana")).toBeUndefined();
  });

  it("does not turn a failed check into an answer", async () => {
    db.profile = { is_admin: true };
    await adminQuery("ana").queryFn();
    db.fail = true;
    await expect(adminQuery("ana").queryFn()).rejects.toBeTruthy();
    expect(readStoredAdmin("ana")).toBe(true);
  });
});

describe("whether the person is on Pro, as this browser remembers it", () => {
  it("remembers the answer, and opens on it the next time", async () => {
    db.profile = { is_pro: true };
    expect(await proQuery("ana").queryFn()).toBe(true);
    expect(proQuery("ana").initialData()).toBe(true);
  });

  it("does not turn a failed check into 'not on Pro'", async () => {
    // A refresh that cut the check off, or no connection, kept "not on Pro":
    // the next visit opened on the free plan and changed a moment later.
    db.profile = { is_pro: true };
    await proQuery("ana").queryFn();
    db.fail = true;
    await expect(proQuery("ana").queryFn()).rejects.toBeTruthy();
    expect(readStoredPro("ana")).toBe(true);
  });
});
