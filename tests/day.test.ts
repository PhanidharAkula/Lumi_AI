/**
 * Whose day it is: the date a call is counted under, and when that date
 * ends. This is what makes "one allowance a day" mean a day, so it is tested
 * against real time zones, on the nights that go wrong.
 */
import { describe, expect, it } from "vitest";
import { DATE_LIVES_SEC, dayFor, weekFor, zoneOf } from "../api/_day";

const at = (iso: string) => Date.parse(iso);
/** The date in a zone at an instant, asked of the platform directly. */
const dateIn = (zone: string, ms: number) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: zone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ms);

describe("the date a call is counted under", () => {
  it("is the date on the person's own clock, not the server's", () => {
    // One instant, three people, three dates.
    const now = at("2026-11-28T11:00:00Z");
    expect(dayFor("Etc/GMT+12", now).day).toBe("2026-11-27"); // 11 pm
    expect(dayFor("Europe/London", now).day).toBe("2026-11-28"); // 11 am
    expect(dayFor("Pacific/Kiritimati", now).day).toBe("2026-11-29"); // 1 am
  });

  it("handles zones that are not a whole number of hours from UTC", () => {
    const now = at("2026-11-28T18:29:59Z");
    expect(dayFor("Asia/Kolkata", now).day).toBe("2026-11-28"); // 11:59:59 pm
    expect(dayFor("Asia/Kolkata", now + 1000).day).toBe("2026-11-29");
    expect(dayFor("Asia/Kathmandu", at("2026-11-28T18:14:59Z")).day).toBe(
      "2026-11-28"
    );
    expect(dayFor("Asia/Kathmandu", at("2026-11-28T18:15:00Z")).day).toBe(
      "2026-11-29"
    );
  });

  it("takes the older names browsers still report", () => {
    const now = at("2026-11-28T20:00:00Z");
    expect(dayFor("Asia/Calcutta", now).day).toBe("2026-11-29");
    expect(dayFor("America/Argentina/Buenos_Aires", now).day).toBe(
      "2026-11-28"
    );
  });

  it("is UTC's date when no zone is named, or the name is not a zone", () => {
    const now = at("2026-11-28T20:00:00Z"); // already the 29th in Kolkata
    for (const zone of [
      undefined,
      null,
      "",
      "Not/AZone",
      "Asia/Kolkata; DROP TABLE",
      "x".repeat(65),
      42,
      { zone: "Asia/Kolkata" },
      ["Asia/Kolkata"],
    ]) {
      expect(dayFor(zone, now).day).toBe("2026-11-28");
    }
  });

  it("does not take a bare offset for a zone", () => {
    // Newer versions of Node accept these as time zones. Taken, they would
    // let a caller reach dates a full day either side of UTC, where named
    // zones stop at 12 hours behind and 14 ahead.
    const now = at("2026-11-28T12:00:00Z");
    for (const zone of ["+23:59", "-23:59", "+2359", "-2359", "+14", "+0530"]) {
      expect(dayFor(zone, now).day).toBe("2026-11-28");
    }
  });

  it("is always a date written the same way, whatever the server's own settings", () => {
    const now = at("2026-11-28T12:00:00Z");
    for (const zone of Intl.supportedValuesOf("timeZone")) {
      expect(dayFor(zone, now).day).toMatch(/^2026-11-2[789]$/);
    }
  });
});

describe("when the day ends", () => {
  it("is midnight on the person's clock, to the second", () => {
    const now = at("2026-11-28T12:00:00Z"); // 5:30 pm in Kolkata
    const day = dayFor("Asia/Kolkata", now);
    expect(day.resetsAt).toBe("2026-11-28T18:30:00.000Z");
    expect(day.resetsIn).toBe(6.5 * 3600);
  });

  it("gives the same instant however often it is asked", () => {
    // It is found by halving. Found to the nearest moment instead, it came
    // out a little different on every request, and sometimes a second early:
    // the browser then asked again before the day had turned.
    const first = dayFor("America/New_York", at("2026-11-28T15:00:00.000Z"));
    const later = dayFor("America/New_York", at("2026-11-28T15:00:00.777Z"));
    const muchLater = dayFor(
      "America/New_York",
      at("2026-11-29T04:59:59.999Z")
    );
    expect(first.resetsAt).toBe("2026-11-29T05:00:00.000Z");
    expect(later.resetsAt).toBe(first.resetsAt);
    expect(muchLater.resetsAt).toBe(first.resetsAt);
    expect(muchLater.resetsIn).toBe(1);
  });

  it("is the first second of the next date in every zone there is", () => {
    const now = at("2026-11-28T12:00:00Z");
    for (const zone of Intl.supportedValuesOf("timeZone")) {
      const { day, resetsAt, resetsIn } = dayFor(zone, now);
      const end = Date.parse(resetsAt!);
      expect(end % 1000).toBe(0);
      expect(dateIn(zone, end - 1)).toBe(day);
      expect(dateIn(zone, end)).not.toBe(day);
      expect(end).toBeGreaterThan(now);
      expect(end - now).toBeLessThanOrEqual(24 * 3600 * 1000);
      expect(resetsIn).toBe((end - now) / 1000);
    }
  });

  it("is right on a night with no midnight", () => {
    // Chile puts its clocks forward at midnight: 11:59 pm is followed by
    // 1:00 am, and the new date starts there.
    const now = at("2026-09-06T02:00:00Z"); // 10 pm on the 5th in Santiago
    const day = dayFor("America/Santiago", now);
    expect(day.day).toBe("2026-09-05");
    expect(day.resetsAt).toBe("2026-09-06T04:00:00.000Z");
    expect(dateIn("America/Santiago", at(day.resetsAt!) - 1)).toBe(
      "2026-09-05"
    );
    expect(dateIn("America/Santiago", at(day.resetsAt!))).toBe("2026-09-06");
  });

  it("is right on days that are an hour short and an hour long", () => {
    // New York, spring: 23 hours. Autumn: 25.
    const spring = dayFor("America/New_York", at("2026-03-08T05:00:00Z"));
    expect(spring.day).toBe("2026-03-08");
    expect(spring.resetsAt).toBe("2026-03-09T04:00:00.000Z");
    expect(spring.resetsIn).toBe(23 * 3600);
    const autumn = dayFor("America/New_York", at("2026-11-01T04:00:00Z"));
    expect(autumn.day).toBe("2026-11-01");
    expect(autumn.resetsAt).toBe("2026-11-02T05:00:00.000Z");
    expect(autumn.resetsIn).toBe(25 * 3600);
  });

  it("finds an end even where the date once went forward and back", () => {
    // Newfoundland, 2010: the clocks went back at one minute past midnight,
    // so the 7th began, lasted a minute, and gave way to an hour more of the
    // 6th. Either beginning of the 7th is an answer; "no answer" is not.
    const now = at("2010-11-07T01:00:00Z"); // late evening on the 6th
    const day = dayFor("America/St_Johns", now);
    expect(day.day).toBe("2010-11-06");
    const end = at(day.resetsAt!);
    expect(end).toBeGreaterThan(now);
    expect(dateIn("America/St_Johns", end)).toBe("2010-11-07");
    expect(["2010-11-07T02:30:00.000Z", "2010-11-07T03:30:00.000Z"]).toContain(
      day.resetsAt
    );
  });

  it("looks further when a day is longer than a day", () => {
    // Samoa crossed the date line in 1892 and had the 4th of July twice:
    // one date, 48 hours long.
    const now = at("1892-07-03T12:00:00Z"); // half an hour into it
    const day = dayFor("Pacific/Apia", now);
    expect(day.resetsAt).toBe("1892-07-05T11:26:56.000Z");
    const end = at(day.resetsAt!);
    expect(dateIn("Pacific/Apia", end - 1)).toBe(day.day);
    expect(dateIn("Pacific/Apia", end)).not.toBe(day.day);
    expect(end - now).toBeGreaterThan(27 * 3600 * 1000);
  });

  it("is never further off than a day and an hour, through a whole year", () => {
    for (const zone of [
      "Asia/Kolkata",
      "America/Santiago",
      "Australia/Lord_Howe",
      "Pacific/Chatham",
      "Africa/Cairo",
      "Europe/London",
    ]) {
      let now = at("2026-01-01T00:00:00Z");
      for (let i = 0; i < 400; i++) {
        const { day, resetsAt } = dayFor(zone, now);
        const end = at(resetsAt!);
        expect(end - now).toBeLessThanOrEqual(25 * 3600 * 1000);
        expect(dateIn(zone, end - 1)).toBe(day);
        expect(dateIn(zone, end)).not.toBe(day);
        now = end + 5 * 3600 * 1000; // some hours into the next day
      }
    }
  });

  it("is still given when the day is UTC's", () => {
    const day = dayFor(undefined, at("2026-11-28T20:00:00Z"));
    expect(day).toEqual({
      day: "2026-11-28",
      resetsAt: "2026-11-29T00:00:00.000Z",
      resetsIn: 4 * 3600,
    });
  });

  it("does not throw for a clock reading that is not one", () => {
    expect(() => dayFor("Asia/Kolkata", Number.NaN)).not.toThrow();
    expect(() => dayFor("Asia/Kolkata", Infinity)).not.toThrow();
    expect(dayFor("Asia/Kolkata", Number.NaN).day).toMatch(
      /^\d{4}-\d{2}-\d{2}$/
    );
  });

  it("gives a date for any number at all, and for what is not a number", () => {
    // One millisecond past the last instant a date can hold threw "Invalid
    // time value", from the line that is there for when all else has
    // failed. No clock gives such a number; the promise is that nothing
    // sent in can turn a refusal into a crash.
    const now = Date.now();
    for (const reading of [
      8.64e15,
      8.64e15 + 1,
      -8.64e15,
      -8.64e15 - 1,
      1e300,
      -1e300,
      253_402_300_800_000, // the year 10000
      -62_135_596_800_001, // the year before the year 1
      Number.MAX_VALUE,
      -Infinity,
      "1764354600000" as unknown as number,
      null as unknown as number,
      undefined as unknown as number,
    ]) {
      for (const zone of ["Asia/Kolkata", "UTC", undefined, "Not/AZone"]) {
        const day = dayFor(zone, reading);
        expect(day.day).toMatch(/^\d{4}-\d{2}-\d{2}$/);
        // Read from the clock instead, so it is today's date, give or take
        // the zone.
        expect(Math.abs(Date.parse(day.day) - now)).toBeLessThan(
          2 * 86_400_000
        );
      }
    }
  });

  it("makes no difference how the zone's name is capitalised, or how often it is asked", () => {
    // Nothing is remembered between requests, so there is nothing to fill.
    const at = Date.parse("2026-11-28T12:00:00Z");
    const first = dayFor("Asia/Kolkata", at);
    for (let i = 0; i < 2000; i++) {
      const spelt = [..."asia/kolkata"]
        .map((c, bit) => ((i >> bit) & 1 ? c.toUpperCase() : c))
        .join("");
      expect(dayFor(spelt, at)).toEqual(first);
    }
  });
});

describe("what a false zone can buy", () => {
  it("at most three dates exist at one moment, and only for two hours a day", () => {
    // The reasoning the whole design rests on, counted.
    // Every named zone is one that dayFor takes (checked above), so the
    // platform is asked directly here: a day of minutes in every zone. The
    // two ends of the range are names the platform takes without listing.
    const calendars = [
      ...Intl.supportedValuesOf("timeZone"),
      "Etc/GMT+12",
      "Etc/GMT-14",
    ].map(
      (zone) =>
        new Intl.DateTimeFormat("en-CA", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        })
    );
    let most = 0;
    let minutesWithThree = 0;
    const start = at("2026-11-28T00:00:00Z");
    for (let minute = 0; minute < 24 * 60; minute++) {
      const now = start + minute * 60_000;
      const dates = new Set(calendars.map((calendar) => calendar.format(now)));
      most = Math.max(most, dates.size);
      if (dates.size === 3) minutesWithThree++;
    }
    expect(most).toBe(3);
    expect(minutesWithThree).toBe(120);
    // And the two ends of the range are zones dayFor takes by name.
    expect(dayFor("Etc/GMT+12", at("2026-11-28T11:00:00Z")).day).toBe(
      "2026-11-27"
    );
    expect(dayFor("Etc/GMT-14", at("2026-11-28T11:00:00Z")).day).toBe(
      "2026-11-29"
    );
  });

  it("a date can be claimed for fifty hours and no longer", () => {
    // From its first second furthest east to its last second furthest west.
    const first = at("2026-11-27T10:00:00Z"); // midnight on the 28th at UTC+14
    const last = at("2026-11-29T11:59:59Z"); // 11:59:59 pm on the 28th at UTC-12
    expect(dayFor("Pacific/Kiritimati", first).day).toBe("2026-11-28");
    expect(dayFor("Pacific/Kiritimati", first - 1000).day).toBe("2026-11-27");
    expect(dayFor("Etc/GMT+12", last).day).toBe("2026-11-28");
    expect(dayFor("Etc/GMT+12", last + 1000).day).toBe("2026-11-29");
    expect((last + 1000 - first) / 1000).toBe(DATE_LIVES_SEC);
    for (const zone of Intl.supportedValuesOf("timeZone")) {
      expect(dayFor(zone, first - 1000).day).not.toBe("2026-11-28");
      expect(dayFor(zone, last + 1000).day).not.toBe("2026-11-28");
    }
  });
});

describe("the zone a request names", () => {
  it("is read from the header as Node delivers it", () => {
    expect(zoneOf({ headers: { "x-lumi-zone": "Asia/Kolkata" } })).toBe(
      "Asia/Kolkata"
    );
    expect(
      zoneOf({ headers: { "x-lumi-zone": ["Asia/Kolkata", "UTC"] } })
    ).toBe("Asia/Kolkata");
    expect(zoneOf({ headers: {} })).toBeUndefined();
    expect(zoneOf({})).toBeUndefined();
  });
});

describe("a week is the person's own, Monday to Sunday", () => {
  const when = (iso: string) => Date.parse(iso);

  it("is named by its Monday, whichever day it is", () => {
    // 23 November 2026 is a Monday.
    for (const day of ["23", "24", "25", "26", "27", "28", "29"]) {
      expect(weekFor("UTC", when(`2026-11-${day}T12:00:00Z`)).day).toBe(
        "2026-11-23"
      );
    }
    expect(weekFor("UTC", when("2026-11-30T00:00:00Z")).day).toBe("2026-11-30");
    // Across a month and a year.
    expect(weekFor("UTC", when("2027-01-01T12:00:00Z")).day).toBe("2026-12-28");
  });

  it("ends at the person's midnight between Sunday and Monday", () => {
    const week = weekFor("Asia/Kolkata", when("2026-11-28T12:00:00Z"));
    expect(week).toEqual({
      day: "2026-11-23",
      resetsAt: "2026-11-29T18:30:00.000Z",
      resetsIn: 30.5 * 3600,
    });
    // One second before it ends, and the first second of the next.
    expect(weekFor("Asia/Kolkata", when("2026-11-29T18:29:59Z"))).toMatchObject(
      {
        day: "2026-11-23",
        resetsIn: 1,
      }
    );
    expect(weekFor("Asia/Kolkata", when("2026-11-29T18:30:00Z"))).toMatchObject(
      {
        day: "2026-11-30",
        resetsAt: "2026-12-06T18:30:00.000Z",
      }
    );
  });

  it("is a different week for people on either side of the date line", () => {
    const now = when("2026-11-30T05:00:00Z");
    expect(weekFor("Pacific/Kiritimati", now).day).toBe("2026-11-30");
    expect(weekFor("Pacific/Pago_Pago", now).day).toBe("2026-11-23");
  });

  it("is seven days long even when the clocks change in it", () => {
    // The clocks go back in New York on Sunday 1 November 2026: that week
    // is an hour longer, and still ends at their Monday midnight.
    const week = weekFor("America/New_York", when("2026-10-28T12:00:00Z"));
    expect(week.day).toBe("2026-10-26");
    expect(week.resetsAt).toBe("2026-11-02T05:00:00.000Z");
  });

  it("is UTC's week for a zone that is not one, and never throws", () => {
    for (const zone of [undefined, "", "Not/AZone", "+23:59", 7, null]) {
      expect(weekFor(zone, when("2026-11-28T20:00:00Z")).day).toBe(
        "2026-11-23"
      );
    }
    expect(() => weekFor("Asia/Kolkata", Number.NaN)).not.toThrow();
    expect(weekFor("Asia/Kolkata", Infinity).day).toMatch(
      /^\d{4}-\d{2}-\d{2}$/
    );
  });
});
