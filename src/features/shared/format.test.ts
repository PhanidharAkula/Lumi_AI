import { describe, expect, it } from "vitest";
import {
  count,
  datesFor,
  fileSize,
  greeting,
  LOCALE,
  plural,
  quizSources,
  sameName,
  sessionTally,
  shortDate,
  sourceNames,
  uploadOutcome,
  whenLabel,
} from "./format";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

describe("plural", () => {
  it("picks the singular only for exactly one", () => {
    expect(plural(1, "card", "cards")).toBe("card");
    expect(plural(0, "card", "cards")).toBe("cards");
    expect(plural(7, "card", "cards")).toBe("cards");
  });
});

describe("whenLabel", () => {
  const now = new Date(2026, 10, 26, 10, 0).getTime();

  it("says now for anything already due", () => {
    expect(whenLabel(now - HOUR, now)).toBe("now");
    expect(whenLabel(now, now)).toBe("now");
  });

  it("counts minutes, then hours, within today", () => {
    expect(whenLabel(now + 20 * 1000, now)).toBe("in 1 min");
    expect(whenLabel(now + 30 * MINUTE, now)).toBe("in 30 min");
    expect(whenLabel(now + HOUR, now)).toBe("in 1 hour");
    expect(whenLabel(now + 5 * HOUR, now)).toBe("in 5 hours");
  });

  it("says tomorrow by the calendar, not by 24 hours", () => {
    // 10:00 today to 00:30 tomorrow is 14.5 hours, and still "tomorrow".
    const justAfterMidnight = new Date(2026, 10, 27, 0, 30).getTime();
    expect(whenLabel(justAfterMidnight, now)).toBe("tomorrow");
    const tomorrowNight = new Date(2026, 10, 27, 23, 0).getTime();
    expect(whenLabel(tomorrowNight, now)).toBe("tomorrow");
  });

  it("names a day for anything further out", () => {
    const inThreeDays = new Date(2026, 10, 29, 9, 0).getTime();
    const inThreeWeeks = new Date(2026, 11, 17, 9, 0).getTime();
    expect(whenLabel(inThreeDays, now)).toMatch(/^on \S+/);
    expect(whenLabel(inThreeWeeks, now)).toMatch(/^on .*17/);
  });
});

describe("shortDate", () => {
  it("is empty for a missing date", () => {
    expect(shortDate(null)).toBe("");
    expect(shortDate(undefined)).toBe("");
  });

  it("adds the year only when it isn't this year", () => {
    const thisYear = new Date().getFullYear();
    expect(shortDate(new Date(thisYear, 5, 4).getTime())).not.toMatch(/\d{4}/);
    expect(shortDate(new Date(thisYear - 2, 5, 4).getTime())).toContain(
      String(thisYear - 2)
    );
  });
});

describe("datesFor", () => {
  const year = new Date().getFullYear();
  const now = new Date(year, 1, 3).getTime();
  const old = new Date(year - 1, 9, 26).getTime();

  it("writes a list of this year's dates short", () => {
    const date = datesFor([now, now]);
    expect(date(now)).not.toMatch(/\d{4}/);
  });

  it("gives every date its year once one is from another year", () => {
    // "Nov 29" beside "Oct 26, 2025" read as two kinds of date.
    const date = datesFor([now, old, null]);
    expect(date(now)).toContain(String(year));
    expect(date(old)).toContain(String(year - 1));
  });
});

describe("fileSize", () => {
  it("shows kilobytes, then megabytes", () => {
    expect(fileSize(0)).toBe("0 KB");
    expect(fileSize(null)).toBe("0 KB");
    expect(fileSize(300)).toBe("1 KB");
    expect(fileSize(45_655)).toBe("45 KB");
    expect(fileSize(5 * 1024 * 1024)).toBe("5.0 MB");
  });
});

describe("two class names a person would read as the same", () => {
  it("ignores case and stray spaces", () => {
    expect(sameName("Cell Biology", "cell biology")).toBe(true);
    expect(sameName("  Cell   Biology ", "Cell Biology")).toBe(true);
  });

  it("keeps different names apart", () => {
    expect(sameName("Cell Biology", "Cell Biology II")).toBe(false);
    expect(sameName("ggg", "gg")).toBe(false);
  });
});

describe("what is said after a lot of files has been gone through", () => {
  const noRoom =
    'No room for "week-9.pdf": you have less than 1 MB left of your 100 MB.';
  const tooBig = '"lecture.mp4" is over 50 MB.';
  const failed = 'Couldn\'t upload "notes.pdf".';

  it("counts what went in when all of it did", () => {
    expect(uploadOutcome(1, [])).toBe("1 file added");
    expect(uploadOutcome(4, [])).toBe("4 files added");
  });

  it("says what did not go in, and why, in the same line as what did", () => {
    // One message is on screen at a time. "3 files added" used to replace
    // the reason the fourth was turned away as soon as it was shown.
    expect(uploadOutcome(3, [noRoom])).toBe(
      `3 files added, 1 was not. ${noRoom}`
    );
  });

  it("gives two reasons when two files were turned away", () => {
    // The second used to be raised and replaced in the same moment: nobody
    // read why an 8 MB file had not gone in.
    expect(uploadOutcome(1, [tooBig, noRoom])).toBe(
      `1 file added, 2 were not. ${tooBig} ${noRoom}`
    );
    expect(uploadOutcome(0, [tooBig, noRoom])).toBe(
      `2 files were not added. ${tooBig} ${noRoom}`
    );
    // And counts the rest.
    expect(uploadOutcome(2, [tooBig, noRoom, failed])).toBe(
      `2 files added, 3 were not. ${tooBig} ${noRoom}`
    );
  });

  it("says how many were in the class already, last", () => {
    // "That file is already in this class." was replaced by "1 file added"
    // within a second of being shown.
    expect(uploadOutcome(1, [], 1)).toBe(
      "1 file added. 1 was already in this class."
    );
    expect(uploadOutcome(3, [], 2)).toBe(
      "3 files added. 2 were already in this class."
    );
    expect(uploadOutcome(2, [noRoom], 1)).toBe(
      `2 files added, 1 was not. ${noRoom} 1 was already in this class.`
    );
    expect(uploadOutcome(0, [tooBig], 1)).toBe(
      `${tooBig} 1 was already in this class.`
    );
    expect(uploadOutcome(0, [tooBig, noRoom], 2)).toBe(
      `2 files were not added. ${tooBig} ${noRoom} 2 were already in this class.`
    );
  });

  it("adds nothing to what was said as it happened", () => {
    // One file, turned away, and told why. Or nothing but files that were
    // there already, which the first message said.
    expect(uploadOutcome(0, [noRoom])).toBe("");
    expect(uploadOutcome(0, [])).toBe("");
    expect(uploadOutcome(0, [], 3)).toBe("");
  });
});

describe("numbers and dates are written in English, whatever the device's language", () => {
  it("writes a count with commas", () => {
    expect(count(12_000)).toBe("12,000");
    expect(count(200_000)).toBe("200,000");
    expect(count(999)).toBe("999");
    expect(count(1_499.6)).toBe("1,500");
    expect(LOCALE).toBe("en-US");
  });

  it("does not follow the language the tests happen to run in", () => {
    // Left to the device, these read "12.000" in German and "2,00,000" in
    // Indian English, in the middle of an English sentence.
    const german = (12_000).toLocaleString("de-DE");
    const indian = (200_000).toLocaleString("en-IN");
    expect(german).not.toBe(count(12_000));
    expect(indian).not.toBe(count(200_000));
  });
});

describe("what Today says first", () => {
  const at = (hour: number) => new Date(2026, 10, 29, hour, 30);

  it("goes by the clock on this device", () => {
    expect(greeting(at(5), "Maya")).toBe("Good morning, Maya.");
    expect(greeting(at(11), "Maya")).toBe("Good morning, Maya.");
    expect(greeting(at(12), "Maya")).toBe("Good afternoon, Maya.");
    expect(greeting(at(16), "Maya")).toBe("Good afternoon, Maya.");
    expect(greeting(at(17), "Maya")).toBe("Good evening, Maya.");
    expect(greeting(at(23), "Maya")).toBe("Good evening, Maya.");
    // Before five in the morning it is still last night.
    expect(greeting(at(2), "Maya")).toBe("Good evening, Maya.");
  });

  it("does without a name when there is none", () => {
    expect(greeting(at(9))).toBe("Good morning.");
    expect(greeting(at(9), "  ")).toBe("Good morning.");
  });
});

describe("what a review came to", () => {
  it("says only what happened", () => {
    expect(sessionTally(["good", "good", "hard", "again", "good"])).toBe(
      "You got 3, found 1 hard and forgot 1."
    );
    expect(sessionTally(["good", "hard"])).toBe("You got 1 and found 1 hard.");
    expect(sessionTally(["hard", "again", "again"])).toBe(
      "You found 1 hard and forgot 2."
    );
    expect(sessionTally(["again"])).toBe("You forgot 1.");
  });

  it("says so when every card was got", () => {
    expect(sessionTally(["good", "good", "good"])).toBe("You got all 3.");
    expect(sessionTally(["good"])).toBe("You got it.");
  });

  it("says nothing of a session with no cards", () => {
    expect(sessionTally([])).toBe("");
  });
});

describe("the files something was written from", () => {
  it("names one or two in full, and counts the rest", () => {
    expect(sourceNames([])).toBe("");
    expect(sourceNames(["Lecture 4.md"])).toBe("Lecture 4.md");
    expect(sourceNames(["a.pdf", "b.pdf"])).toBe("a.pdf and b.pdf");
    expect(sourceNames(["a.pdf", "b.pdf", "c.pdf"])).toBe(
      "a.pdf, b.pdf and 1 more"
    );
    expect(sourceNames(["a", "b", "c", "d", "e"])).toBe("a, b and 3 more");
  });

  it("leaves out names that are empty", () => {
    expect(sourceNames(["", "  ", "notes.txt"])).toBe("notes.txt");
  });

  it("reads them from a saved test, and finds none in an older one", () => {
    expect(quizSources({ questions: [], sources: ["a.pdf", "b.pdf"] })).toEqual(
      ["a.pdf", "b.pdf"]
    );
    expect(quizSources({ questions: [] })).toEqual([]);
    expect(quizSources({ sources: "a.pdf" })).toEqual([]);
    expect(quizSources({ sources: ["a.pdf", 3, null, " "] })).toEqual([
      "a.pdf",
    ]);
    expect(quizSources(null)).toEqual([]);
  });
});
