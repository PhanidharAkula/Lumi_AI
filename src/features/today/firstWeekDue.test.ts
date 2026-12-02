import { describe, expect, it } from "vitest";
import { guideIsDue } from "./firstWeekDue";

const DAY = 24 * 60 * 60 * 1000;
const now = Date.parse("2026-12-10T12:00:00Z");
const ago = (days: number) => new Date(now - days * DAY).toISOString();

describe("the first-week guide", () => {
  it("is for an account made within the week", () => {
    expect(guideIsDue(ago(0), undefined, now)).toBe(true);
    expect(guideIsDue(ago(6.9), undefined, now)).toBe(true);
  });

  it("is over once the week is, so nobody who was here before sees it", () => {
    expect(guideIsDue(ago(7), undefined, now)).toBe(false);
    expect(guideIsDue(ago(200), undefined, now)).toBe(false);
  });

  it("stays away once finished or put away", () => {
    expect(guideIsDue(ago(1), "done", now)).toBe(false);
  });

  it("is not shown when the account's age cannot be told", () => {
    expect(guideIsDue(null, undefined, now)).toBe(false);
    expect(guideIsDue("not a date", undefined, now)).toBe(false);
    // A clock that is behind the server's: not a week of guide from then.
    expect(guideIsDue(ago(-1), undefined, now)).toBe(false);
  });
});
