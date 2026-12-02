import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetKept, openChatKey, questionDraftKey } from "./kept";

function fakeStorage() {
  const items = new Map<string, string>();
  return {
    items,
    get length() {
      return items.size;
    },
    key: (i: number) => [...items.keys()][i] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

let local: ReturnType<typeof fakeStorage>;
let tab: ReturnType<typeof fakeStorage>;

beforeEach(() => {
  local = fakeStorage();
  tab = fakeStorage();
  vi.stubGlobal("localStorage", local);
  vi.stubGlobal("sessionStorage", tab);
  local.setItem(openChatKey("ana"), "ana's open chat");
  local.setItem(questionDraftKey("ana"), "ana's half-written question");
  local.setItem(openChatKey("ben"), "ben's open chat");
  // As earlier versions kept them: under names with no person in them.
  local.setItem("lumiAI_chat_global", "somebody's chat");
  local.setItem("lumiAI_chat_class-1", "somebody's chat about a class");
  local.setItem("lumiAI_draft_message", "somebody's question");
  // Not a person's: a setting of this browser.
  local.setItem("lumi:reminder-time", "19:00");
  tab.setItem("lumi:help-draft", "a message to support, half written");
});

afterEach(() => vi.unstubAllGlobals());

describe("what a person leaves in the browser", () => {
  it("is kept under their own id", () => {
    expect(openChatKey("ana")).not.toBe(openChatKey("ben"));
    expect(questionDraftKey("ana")).not.toBe(questionDraftKey("ben"));
  });

  it("is all removed on signing out, and nothing else is", () => {
    forgetKept();
    expect([...local.items.keys()]).toEqual(["lumi:reminder-time"]);
    expect(tab.items.size).toBe(0);
  });

  it("is removed for everyone else when someone signs in", () => {
    forgetKept("ana");
    expect([...local.items.keys()].sort()).toEqual(
      [openChatKey("ana"), questionDraftKey("ana"), "lumi:reminder-time"].sort()
    );
    // Their own message to support, in this tab, is theirs to finish.
    expect(tab.items.size).toBe(1);
  });

  it("does nothing, quietly, where storage is blocked", () => {
    vi.stubGlobal("localStorage", {
      get length(): number {
        throw new Error("blocked");
      },
    });
    expect(() => forgetKept()).not.toThrow();
  });
});
