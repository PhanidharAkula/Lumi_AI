import { describe, expect, it } from "vitest";
import {
  LIMIT_USED,
  asOf,
  clockLabel,
  fromKept,
  fromServer,
  said,
  startsAgain,
  turned,
  usedUp,
  withTotal,
  withUnits,
} from "./budget";

const HOUR = 3_600_000;
/** An instant by this machine's own clock, on a fixed day. */
const local = (hours: number, minutes = 0) =>
  new Date(2026, 10, 30, hours, minutes, 0, 0).toISOString();

describe("a reading from the server", () => {
  it("is what was used, out of how much, and when the day ends", () => {
    const arrived = 1_000_000;
    expect(
      fromServer(
        {
          used: 12_000,
          limit: 200_000,
          remaining: 188_000,
          day: "2026-11-28",
          resetsAt: "2026-11-28T18:30:00.000Z",
          resetsIn: 6.5 * 3600,
        },
        arrived,
        "Asia/Kolkata"
      )
    ).toEqual({
      used: 12_000,
      limit: 200_000,
      remaining: 188_000,
      day: "2026-11-28",
      resetsAt: "2026-11-28T18:30:00.000Z",
      due: arrived + 6.5 * HOUR,
      zone: "Asia/Kolkata",
    });
  });

  it("is still a reading from a server that says nothing of the day", () => {
    // An older server, or one that could not work the day out.
    expect(fromServer({ used: 5, limit: 100 }, 0, null)).toEqual({
      used: 5,
      limit: 100,
      remaining: 95,
      zone: null,
    });
  });

  it("is nothing when the answer is not a reading", () => {
    for (const answer of [
      null,
      undefined,
      {},
      { used: 5 },
      { limit: "lots" },
      "ok",
    ]) {
      expect(fromServer(answer, 0, null)).toBeNull();
    }
  });

  it("leaves out a time it cannot make sense of", () => {
    const reading = fromServer(
      { used: 0, limit: 100, resetsAt: "soon", resetsIn: -5 },
      0,
      null
    );
    expect(reading).toEqual({
      used: 0,
      limit: 100,
      remaining: 100,
      zone: null,
    });
  });
});

describe("when the day turns", () => {
  const read = (arrived: number) =>
    fromServer(
      {
        used: 170_000,
        limit: 200_000,
        day: "2026-11-28",
        resetsAt: "2026-11-28T18:30:00.000Z",
        resetsIn: 2 * 3600,
      },
      arrived,
      "Asia/Kolkata"
    )!;

  it("is judged from when the reading arrived, not from the time on the device", () => {
    const arrived = 5_000_000;
    const reading = read(arrived);
    expect(turned(reading, arrived)).toBe(false);
    expect(turned(reading, arrived + 2 * HOUR - 1)).toBe(false);
    expect(turned(reading, arrived + 2 * HOUR)).toBe(true);
  });

  it("is right on a device whose clock is hours fast, or a month slow", () => {
    // The instant the day ends is the same for everyone. Compared with a
    // clock set an hour fast, every reading was past it the moment it
    // arrived: the screen went blank, or asked the server over and over,
    // for the last hour of every day.
    const truth = Date.parse("2026-11-28T16:30:00.000Z");
    for (const wrongBy of [HOUR, 3 * HOUR, -30 * 24 * HOUR]) {
      const deviceNow = truth + wrongBy;
      const reading = read(deviceNow);
      // Just arrived: never taken for yesterday's.
      expect(turned(reading, deviceNow)).toBe(false);
      expect(asOf(reading, deviceNow)).toBe(reading);
      // Two real hours later it has turned, by that same wrong clock.
      expect(turned(reading, deviceNow + 2 * HOUR)).toBe(true);
    }
  });

  it("makes the reading a new day's: the same limit, nothing used", () => {
    const reading = read(0);
    expect(asOf(reading, 2 * HOUR)).toEqual({
      used: 0,
      limit: 200_000,
      remaining: 200_000,
      zone: "Asia/Kolkata",
    });
    // And that says nothing of when it ends, until the server has.
    expect(startsAgain(asOf(reading, 2 * HOUR).resetsAt)).toBe("");
  });

  it("never turns a reading that came with no end", () => {
    const reading = fromServer({ used: 5, limit: 100 }, 0, null)!;
    expect(turned(reading, 10 * 24 * HOUR)).toBe(false);
  });
});

describe("a reading kept in the browser", () => {
  it("comes back as it was kept", () => {
    const kept = {
      used: 12_000,
      limit: 200_000,
      remaining: 188_000,
      day: "2026-11-28",
      resetsAt: "2026-11-28T18:30:00.000Z",
      due: 9_000,
      zone: "Asia/Kolkata",
    };
    expect(fromKept(JSON.parse(JSON.stringify(kept)))).toEqual(kept);
  });

  it("is still read when it was kept by an older version", () => {
    expect(fromKept({ used: 3, limit: 50, remaining: 47 })).toEqual({
      used: 3,
      limit: 50,
      remaining: 47,
    });
  });

  it("is nothing when what was kept is not a reading", () => {
    for (const kept of [null, {}, { used: 1 }, { used: 1, limit: 0 }, "x", 4]) {
      expect(fromKept(kept)).toBeNull();
    }
  });
});

describe("what an answer used", () => {
  const reading = {
    used: 1_000,
    limit: 200_000,
    remaining: 199_000,
    day: "2026-11-28",
  };

  it("is added to the day it was charged to", () => {
    expect(withUnits(reading, 500, "2026-11-28")).toEqual({
      ...reading,
      used: 1_500,
      remaining: 198_500,
    });
    // An older server names no day: it is added as before.
    expect(withUnits(reading, 500)?.used).toBe(1_500);
    expect(withUnits({ used: 0, limit: 10, remaining: 10 }, 4)).toEqual({
      used: 4,
      limit: 10,
      remaining: 6,
    });
  });

  it("is not added to a reading that does not say which day it is for", () => {
    // The stand-in for a new day, shown while the server is asked. An
    // answer let in at 23:59:50 finishes thirty seconds after midnight,
    // charged to yesterday: added here it was 3,000 used on a day when
    // nothing had been, in a reading that never turned again.
    const yesterday = {
      ...reading,
      used: 170_000,
      remaining: 30_000,
      due: 2 * HOUR,
      resetsAt: "2026-11-28T18:30:00.000Z",
    };
    const today = asOf(yesterday, 2 * HOUR + 30_000);
    expect(today.day).toBeUndefined();
    expect(withUnits(today, 3_000, "2026-11-28")).toBeNull();
    // Nor is one charged to the new day itself: it is not known to be.
    expect(withUnits(today, 3_000, "2026-11-29")).toBeNull();
  });

  it("is not added to another day's count", () => {
    // Let in a moment before midnight and charged to yesterday, while the
    // count on screen is already today's: the server is asked instead.
    expect(withUnits(reading, 500, "2026-11-27")).toBeNull();
    expect(withUnits(reading, 500, "2026-11-29")).toBeNull();
  });

  it("never leaves less than nothing", () => {
    expect(withUnits(reading, 500_000)?.remaining).toBe(0);
  });
});

describe("the day's count as the server had it after an answer", () => {
  const reading = {
    used: 45_000,
    limit: 200_000,
    remaining: 155_000,
    day: "2026-11-28",
    due: 9 * HOUR,
    resetsAt: "2026-11-28T18:30:00.000Z",
    zone: "Asia/Kolkata",
  };

  it("is shown as it stands, with nothing added to it", () => {
    // The count was read while an answer was being written, so it already
    // had the 5,000 its prompt cost. The answer ends having cost 5,300 in
    // all, and the server's count is 45,300. Adding the 5,300 here made
    // 50,300.
    expect(withTotal(reading, 45_300, "2026-11-28")).toEqual({
      ...reading,
      used: 45_300,
      remaining: 154_700,
    });
    // A lower count is taken too: a search that was charged and failed is
    // given back.
    expect(withTotal(reading, 40_000, "2026-11-28")?.used).toBe(40_000);
  });

  it("is not taken for another day's reading, or one that names no day", () => {
    expect(withTotal(reading, 45_300, "2026-11-27")).toBeNull();
    expect(withTotal(reading, 45_300)).toBeNull();
    // The stand-in for a new day, shown while the server is asked.
    expect(
      withTotal(asOf(reading, 10 * HOUR), 45_300, "2026-11-28")
    ).toBeNull();
  });

  it("never leaves less than nothing, and is not taken from what is not a count", () => {
    expect(withTotal(reading, 500_000, "2026-11-28")?.remaining).toBe(0);
    expect(withTotal(reading, -5, "2026-11-28")?.used).toBe(0);
    expect(withTotal(reading, Number.NaN, "2026-11-28")).toBeNull();
  });
});

describe("is the day used up", () => {
  it("is when what was used reaches the limit", () => {
    expect(usedUp({ used: 199_999, limit: 200_000, remaining: 1 })).toBe(false);
    expect(usedUp({ used: 200_000, limit: 200_000, remaining: 0 })).toBe(true);
    expect(usedUp({ used: 250_000, limit: 200_000, remaining: 0 })).toBe(true);
    expect(usedUp(null)).toBe(false);
    expect(usedUp(undefined)).toBe(false);
  });
});

describe("when it starts again, as it is said", () => {
  it("is midnight, for nearly everyone, nearly every night", () => {
    expect(clockLabel(local(0))).toBe("at midnight");
    expect(startsAgain(local(0))).toBe("It starts again on Monday.");
  });

  it("is the time on this device's clock when it is not midnight", () => {
    // Where the clocks go forward at midnight the day starts at 1 am. Where
    // the server could not tell the zone, the day is UTC's.
    expect(clockLabel(local(1))).toBe("at 1 am");
    expect(clockLabel(local(5, 30))).toBe("at 5:30 am");
    expect(clockLabel(local(11, 59))).toBe("at 11:59 am");
    expect(clockLabel(local(12))).toBe("at noon");
    expect(clockLabel(local(12, 5))).toBe("at 12:05 pm");
    expect(clockLabel(local(16))).toBe("at 4 pm");
    expect(clockLabel(local(19, 30))).toBe("at 7:30 pm");
    expect(clockLabel(local(0, 30))).toBe("at 12:30 am");
    expect(startsAgain(local(5, 30))).toBe(
      "It starts again on Monday at 5:30 am."
    );
  });

  it("is not said at all when it is not known", () => {
    for (const instant of [undefined, null, "", "not a time"]) {
      expect(clockLabel(instant)).toBeNull();
      expect(startsAgain(instant)).toBe("");
    }
  });

  it("is not read from something that is not a written instant", () => {
    // A refusal's body is whatever arrived. `true` and a bare number are
    // dates as far as Date is concerned, each with a time of day to say.
    for (const instant of [true, 1_795_939_200_000, {}, ["2026-11-29"]]) {
      expect(clockLabel(instant as unknown as string)).toBeNull();
      expect(startsAgain(instant as unknown as string)).toBe("");
    }
  });

  it("makes one line of the sentences there are", () => {
    expect(said(LIMIT_USED, startsAgain(local(0)))).toBe(
      "You've used this week's limit for Lumi. It starts again on Monday."
    );
    expect(said(LIMIT_USED, startsAgain(undefined))).toBe(
      "You've used this week's limit for Lumi."
    );
  });
});
