import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  PRO_STORAGE_BYTES,
  PRO_STORAGE_LABEL,
  ANY_FILE,
  MAX_STORAGE_BYTES,
  MAX_STORAGE_LABEL,
  MAX_UPLOAD_LABEL,
  PLAN,
  PROJECT_STORAGE_BYTES,
  PROJECT_STORAGE_LABEL,
  noRoom,
  noRoomFor,
  overTheLimit,
  sizeLabel,
  storageLine,
  storageSummary,
  usedLabel,
  weighs,
  setTrimDate,
  trimDay,
} from "./plan";

const MB = 1024 * 1024;

describe("what one account gets", () => {
  it("is 50 MB a file and 100 MB in all, and says so in those words", () => {
    expect(PLAN.fileBytes).toBe(50 * MB);
    expect(PLAN.storageBytes).toBe(100 * MB);
    expect(MAX_UPLOAD_LABEL).toBe("50 MB");
    expect(MAX_STORAGE_LABEL).toBe("100 MB");
    expect(ANY_FILE).toBe("Any file, up to 50 MB each.");
    expect(overTheLimit("notes.pdf")).toBe('"notes.pdf" is over 50 MB.');
  });

  it("is the same figure the database holds", () => {
    // The app refuses before it sends; the database refuses whatever is
    // sent some other way. Two limits that disagree are worse than one.
    const script = readFileSync(
      new URL("../scripts/33_storage_limit_per_person.sql", import.meta.url),
      "utf8"
    );
    // Read as numbers and compared whole. Looked for as text, a figure with
    // a digit too many still "contains" the right one: 1048576000 passed.
    const figure = (before: RegExp) =>
      Number(new RegExp(`${before.source}(\\d+)\\b`).exec(script)?.[1]);
    expect(figure(/public\.storage_used\(\) < /)).toBe(PLAN.storageBytes);
    expect(figure(/sum\(size\) > /)).toBe(PLAN.storageBytes);
    // And there is no other count of bytes in it to disagree.
    const counts = script.match(/\b\d{7,}\b/g) ?? [];
    expect(counts.length).toBe(3);
    expect(counts.map(Number)).toEqual(counts.map(() => PLAN.storageBytes));
    expect(script).toContain(
      `Each person may keep ${MAX_STORAGE_LABEL} of files in all.`
    );
    expect(script).toContain(
      `${PLAN.storageBytes} bytes is ${MAX_STORAGE_LABEL}:`
    );
  });

  it("is the same figure, by plan, in the script that replaces that rule", () => {
    const script = readFileSync(
      new URL(
        "../scripts/36_profiles_lock_and_pro_storage.sql",
        import.meta.url
      ),
      "utf8"
    );
    const figure = (before: RegExp) =>
      Number(new RegExp(`${before.source}(\\d+)::BIGINT`).exec(script)?.[1]);
    expect(figure(/THEN /)).toBe(PRO_STORAGE_BYTES);
    expect(figure(/ELSE /)).toBe(PLAN.storageBytes);
    expect(script).toContain(
      `${PLAN.storageBytes} is ${MAX_STORAGE_LABEL} and ${PRO_STORAGE_BYTES} is ${PRO_STORAGE_LABEL}`
    );
  });

  it("knows what the storage plan holds for everyone together", () => {
    expect(PROJECT_STORAGE_BYTES).toBe(1024 * MB);
    expect(PROJECT_STORAGE_LABEL).toBe("1 GB");
  });
});

describe("what someone's files weigh", () => {
  it("adds the sizes, and counts a missing one as nothing", () => {
    expect(weighs([])).toBe(0);
    expect(weighs([{ size: 1200 }, { size: 5 * MB }, { size: null }, {}])).toBe(
      5 * MB + 1200
    );
  });

  it("does not let a size below nothing make room", () => {
    // The row is the person's own to write. One of minus 100 MB, with no
    // file behind it, would have been room for a hundred more.
    expect(weighs([{ size: 90 * MB }, { size: -100 * MB }])).toBe(90 * MB);
    expect(
      noRoom(weighs([{ size: 90 * MB }, { size: -100 * MB }]), 20 * MB)
    ).toBe(true);
    // Nor one that is not a size at all.
    expect(
      weighs([
        { size: "abc" as unknown as number },
        { size: Number.NaN },
        { size: "1048576" as unknown as number },
      ])
    ).toBe(MB);
  });

  it("holds the same in the database's own count", () => {
    const script = readFileSync(
      new URL("../scripts/33_storage_limit_per_person.sql", import.meta.url),
      "utf8"
    );
    expect(script).toContain("GREATEST(");
  });
});

describe("room for one more file", () => {
  it("is there up to the last byte, and not one past it", () => {
    expect(noRoom(90 * MB, 10 * MB)).toBe(false);
    expect(noRoom(90 * MB, 10 * MB + 1)).toBe(true);
    expect(noRoom(0, 50 * MB)).toBe(false);
    expect(noRoom(MAX_STORAGE_BYTES, 1)).toBe(true);
  });

  it("is said rounded down, so it never promises more than there is", () => {
    // 90 MB and one small file kept: just under 10 MB is left.
    expect(noRoomFor("week-9.pdf", 90 * MB + 1200)).toBe(
      'No room for "week-9.pdf": you have 9 MB left of your 100 MB.'
    );
    expect(noRoomFor("week-9.pdf", 90 * MB)).toBe(
      'No room for "week-9.pdf": you have 10 MB left of your 100 MB.'
    );
    expect(noRoomFor("week-9.pdf", 100 * MB - 4000)).toBe(
      'No room for "week-9.pdf": you have less than 1 MB left of your 100 MB.'
    );
  });

  it("says the storage is full when it is", () => {
    expect(noRoomFor("week-9.pdf", 100 * MB)).toBe(
      'No room for "week-9.pdf": your 100 MB of storage is full.'
    );
  });
});

describe("someone who is over the limit already", () => {
  // The limit came after their files did. Nothing of theirs is removed.
  it("is told how much they keep and that nothing is taken away", () => {
    expect(storageLine(179 * MB)).toBe(
      "You're keeping 179 MB, which is over your 100 MB of storage. Nothing is removed, but you can't add files until you're under it."
    );
    expect(storageSummary(179 * MB)).toBe(
      "You're keeping 179 MB, which is over your 100 MB. Nothing is removed, but you can't add files until you're under it."
    );
  });

  it("is told why a file was not added", () => {
    expect(noRoomFor("week-9.pdf", 179 * MB)).toBe(
      'No room for "week-9.pdf": you\'re keeping 179 MB, over your 100 MB.'
    );
    expect(noRoom(179 * MB, 1)).toBe(true);
  });

  it("is never told they keep the limit itself, however little they are over by", () => {
    // 100 MB and one small file. To the nearest megabyte this read "You're
    // keeping 100 MB, which is over your 100 MB of storage."
    for (const used of [100 * MB + 1, 100 * MB + 1200, 100 * MB + 600_000]) {
      expect(usedLabel(used)).toBe("101 MB");
      expect(storageLine(used)).toBe(
        "You're keeping 101 MB, which is over your 100 MB of storage. Nothing is removed, but you can't add files until you're under it."
      );
      expect(storageSummary(used)).toBe(
        "You're keeping 101 MB, which is over your 100 MB. Nothing is removed, but you can't add files until you're under it."
      );
      expect(noRoomFor("week-9.pdf", used)).toBe(
        'No room for "week-9.pdf": you\'re keeping 101 MB, over your 100 MB.'
      );
    }
    expect(usedLabel(100 * MB)).toBe("100 MB");
  });

  it("is told the nearest megabyte otherwise, not the next one up", () => {
    // 179 MB and one small file is 179 MB, not 180.
    expect(usedLabel(179 * MB + 1200)).toBe("179 MB");
    expect(usedLabel(179 * MB + 600_000)).toBe("180 MB");
    expect(storageLine(179 * MB + 1200)).toBe(
      "You're keeping 179 MB, which is over your 100 MB of storage. Nothing is removed, but you can't add files until you're under it."
    );
  });
});

describe("the line where files are added", () => {
  it("says nothing until the room is nearly gone", () => {
    expect(storageLine(0)).toBe("");
    expect(storageLine(79 * MB)).toBe("");
  });

  it("says how much is used from four fifths on", () => {
    expect(storageLine(80 * MB)).toBe(
      "You've used 80 MB of your 100 MB of storage."
    );
    expect(storageLine(95 * MB + 1200)).toBe(
      "You've used 95 MB of your 100 MB of storage."
    );
  });

  it("says what to do when it is full", () => {
    expect(storageLine(100 * MB)).toBe(
      "Your 100 MB of storage is full. Delete files you no longer need to add more."
    );
  });

  it("does not say the limit is reached while a small file would still go in", () => {
    // 400 KB short of full. To the nearest megabyte this read "You've used
    // 100 MB of your 100 MB of storage."
    const used = 100 * MB - 400_000;
    expect(noRoom(used, 300_000)).toBe(false);
    expect(storageLine(used)).toBe(
      "You've used 99 MB of your 100 MB of storage."
    );
    expect(storageSummary(used)).toBe(
      "99 MB of 100 MB used. Every file you add to a class counts, and deleting one frees its room."
    );
  });
});

describe("how much is used, as it is read", () => {
  it("does not call a few small files nothing", () => {
    expect(usedLabel(0)).toBe("0 MB");
    expect(usedLabel(1200)).toBe("less than 1 MB");
    expect(usedLabel(12 * MB + 400_000)).toBe("12 MB");
    // To the nearest megabyte, as before.
    expect(usedLabel(12 * MB + 600_000)).toBe("13 MB");
    expect(usedLabel(MB)).toBe("1 MB");
  });

  it("is said in Settings with what counts and what frees room", () => {
    expect(storageSummary(45 * MB)).toBe(
      "45 MB of 100 MB used. Every file you add to a class counts, and deleting one frees its room."
    );
  });

  it("goes to gigabytes when everyone's files are added up", () => {
    expect(sizeLabel(512 * MB)).toBe("512 MB");
    expect(sizeLabel(1024 * MB)).toBe("1.0 GB");
    expect(sizeLabel(1434 * MB)).toBe("1.4 GB");
    expect(sizeLabel(900)).toBe("less than 1 MB");
    expect(sizeLabel(0)).toBe("0 MB");
  });

  it("is to the nearest megabyte for everyone's files, and never reads 1024 MB", () => {
    // The total is not measured against one person's limit, so it is not
    // rounded away from it.
    expect(sizeLabel(512 * MB + 600_000)).toBe("513 MB");
    expect(sizeLabel(512 * MB + 400_000)).toBe("512 MB");
    expect(sizeLabel(1024 * MB - 300_000)).toBe("1.0 GB");
    expect(sizeLabel(1023 * MB)).toBe("1023 MB");
  });

  it("says one person's gigabytes as gigabytes", () => {
    expect(usedLabel(1229 * MB)).toBe("1.2 GB");
  });
});

describe("thirty days to trim, after leaving Pro over the free limit", () => {
  const MB = 1024 * 1024;
  it("says the date to be under the limit by, and what happens after it", () => {
    setTrimDate("2027-01-04T12:00:00.000Z");
    try {
      expect(trimDay("2027-01-04T12:00:00.000Z")).toBe("January 4");
      expect(storageSummary(179 * MB)).toBe(
        "You're keeping 179 MB, which is over your 100 MB. You can't add files until you're under it. Delete down to it by January 4: after that, the newest files over the limit may be removed."
      );
      expect(storageLine(179 * MB)).toContain("by January 4");
      // Under the limit there is nothing to say about a date.
      expect(storageSummary(40 * MB)).not.toContain("January");
    } finally {
      setTrimDate(null);
    }
  });

  it("says nothing of a date when there is none, or it is not a date", () => {
    for (const date of [null, "", "not a date"]) {
      setTrimDate(date);
      expect(storageSummary(179 * MB)).toBe(
        "You're keeping 179 MB, which is over your 100 MB. Nothing is removed, but you can't add files until you're under it."
      );
    }
    setTrimDate(null);
  });
});
