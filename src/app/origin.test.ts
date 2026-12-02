import { describe, expect, it } from "vitest";
import { noteMove, placeName, type Origin } from "./origin";

const place = (key: string, address: string) => ({
  key,
  pathname: address.split("?")[0]!,
  address,
});

describe("where a screen was opened from", () => {
  it("is the screen it was reached from, by moving forward", () => {
    const origins = noteMove(
      {},
      place("a", "/progress"),
      place("b", "/library/c1/test?attempt=9"),
      "PUSH"
    );
    // The example that started this: a past test opened from Progress closes
    // back onto Progress, one step back in history.
    expect(origins.b).toEqual({ from: "/progress", pushed: true });
  });

  it("keeps the query of the place it came from", () => {
    const origins = noteMove(
      {},
      place("a", "/admin?tab=people&role=admin"),
      place("b", "/today"),
      "PUSH"
    );
    expect(origins.b!.from).toBe("/admin?tab=people&role=admin");
  });

  it("is the screen it replaced, when one screen swaps itself for another", () => {
    // The first-run screen on Today swaps itself for the first review.
    const origins = noteMove(
      {},
      place("a", "/today"),
      place("b", "/review?class=c1"),
      "REPLACE"
    );
    expect(origins.b).toEqual({ from: "/today", pushed: false });
  });

  it("is nothing when the screen it replaced was only passing through", () => {
    // A test's address with no test to show sends the person to its class.
    // The class's way back must not lead to that address again.
    expect(
      noteMove(
        {},
        place("a", "/library/c1/test"),
        place("b", "/library/c1?tab=tests&new=test"),
        "REPLACE"
      )
    ).toEqual({});
    // A review opened by its address and then ended lands on its class.
    expect(
      noteMove(
        {},
        place("a", "/review?class=c1"),
        place("b", "/library/c1"),
        "REPLACE"
      )
    ).toEqual({});
    // An old address that redirects.
    expect(
      noteMove(
        {},
        place("a", "/dashboard?class=c1"),
        place("b", "/library/c1"),
        "REPLACE"
      )
    ).toEqual({});
    // Moving forward from the same screens still counts.
    expect(
      noteMove(
        {},
        place("a", "/library/c1/test"),
        place("b", "/library/c1"),
        "PUSH"
      ).b
    ).toEqual({ from: "/library/c1/test", pushed: true });
  });

  it("stays the same while only the query changes", () => {
    // Finishing a test gives its results an address; "take another" clears
    // it. Both are still the visit that was opened from the class.
    const opened: Record<string, Origin> = {
      b: { from: "/library/c1?tab=tests", pushed: true },
    };
    const finished = noteMove(
      opened,
      place("b", "/library/c1/test"),
      place("c", "/library/c1/test?attempt=9"),
      "REPLACE"
    );
    expect(finished.c).toEqual(opened.b);
    // Changing a tab on a screen opened directly gives it no origin either.
    expect(
      noteMove(
        {},
        place("x", "/admin"),
        place("y", "/admin?tab=people"),
        "REPLACE"
      )
    ).toEqual({});
  });

  it("is left alone by going back and forward through history", () => {
    const before = { b: { from: "/today", pushed: true } };
    expect(
      noteMove(before, place("c", "/library"), place("b", "/review"), "POP")
    ).toBe(before);
  });

  it("is not recorded for the first screen of a visit", () => {
    expect(noteMove({}, null, place("a", "/library/c1/test"), "PUSH")).toEqual(
      {}
    );
  });
});

describe("the name of the place a link leads back to", () => {
  it("names the main screens", () => {
    expect(placeName("/today")).toBe("Today");
    expect(placeName("/progress")).toBe("Progress");
    expect(placeName("/library")).toBe("Library");
    expect(placeName("/ask?class=c1")).toBe("Ask");
    expect(placeName("/admin?tab=people")).toBe("Admin");
  });

  it("has no name for anything else, so the link says where it leads by default", () => {
    expect(placeName("/library/c1")).toBeNull();
    expect(placeName("/review")).toBeNull();
    expect(placeName("")).toBeNull();
  });
});
