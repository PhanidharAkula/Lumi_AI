/**
 * How an answer is priced is described in two places: the server, which
 * decides what it runs on and charges for it, and the browser, which tells
 * the person what "Take more care" will cost them. These keep the two from
 * drifting.
 */
import { describe, expect, it } from "vitest";
import * as server from "../api/_models";
import { CAREFUL_WEIGHT, UNIT_USD, WEEKLY } from "@data/modes";

describe("taking more care", () => {
  it("is the one thing a person can switch on, and off by default", () => {
    expect(Object.keys(server.MODES)).toEqual(["quick", "careful"]);
    expect(server.DEFAULT_MODE).toBe("quick");
  });

  it("is described to people with the weight the server holds", () => {
    expect(CAREFUL_WEIGHT).toBe(server.MODES.careful.weight);
    expect(server.MODES.quick.weight).toBe(1);
  });
});

describe("the allowance", () => {
  it("is worth the same on both sides", () => {
    expect(UNIT_USD).toBe(server.UNIT_USD);
  });

  it("is 30,000 a week on the free plan and 150,000 on Pro, here and on the server", () => {
    expect(WEEKLY).toEqual({ free: 30_000, pro: 150_000 });
    expect(WEEKLY.free).toBe(server.FREE_WEEK);
    expect(WEEKLY.pro).toBe(server.PRO_WEEK);
    // The most one person can cost in a week on each.
    expect(WEEKLY.free * UNIT_USD).toBeCloseTo(0.06, 9);
    expect(WEEKLY.pro * UNIT_USD).toBeCloseTo(0.3, 9);
  });
});
