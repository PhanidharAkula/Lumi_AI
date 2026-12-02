import { beforeEach, describe, expect, it } from "vitest";
import { began, ended, forgetAll, onTheirWay } from "./onTheirWay";

/** Enough of a file for the list: its name and its size. */
const file = (name: string, size: number) => ({ name, size }) as File;
const names = (classId: string) => onTheirWay(classId).map((u) => u.name);

beforeEach(() => forgetAll());

describe("the files on their way into a class", () => {
  it("are listed from the moment they are added, each under its own number", () => {
    const lot = began("class-1", [
      file("notes.pdf", 10),
      file("notes.pdf", 10),
    ]);
    // Two of the same name are two.
    expect(lot.map((entry) => entry.id)).toEqual([1, 2]);
    expect(onTheirWay("class-1")).toEqual([
      { id: 1, classId: "class-1", name: "notes.pdf", size: 10 },
      { id: 2, classId: "class-1", name: "notes.pdf", size: 10 },
    ]);
  });

  it("are still listed when the tab that added them has gone", () => {
    // The list is not the tab's own. Leaving the Materials tab and coming
    // back used to show none of the files still going up, and dropping
    // them again stored each twice.
    began("class-1", [file("slides.pdf", 30)]);
    // (No tab is involved here at all: that is the point.)
    expect(names("class-1")).toEqual(["slides.pdf"]);
  });

  it("keeps a second lot beside the first, and each class to itself", () => {
    const first = began("class-1", [file("a.pdf", 1)]);
    began("class-1", [file("b.pdf", 2)]);
    began("class-2", [file("c.pdf", 3)]);
    expect(names("class-1")).toEqual(["a.pdf", "b.pdf"]);
    expect(names("class-2")).toEqual(["c.pdf"]);
    // One ending takes only itself off.
    ended(first[0]!.id);
    expect(names("class-1")).toEqual(["b.pdf"]);
    expect(names("class-2")).toEqual(["c.pdf"]);
  });

  it("takes off several at once, and nothing for nothing", () => {
    const lot = began("class-1", [file("a.pdf", 1), file("b.pdf", 2)]);
    began("class-1", [file("c.pdf", 3)]);
    ended();
    ended(99);
    expect(names("class-1")).toEqual(["a.pdf", "b.pdf", "c.pdf"]);
    ended(...lot.map((entry) => entry.id));
    expect(names("class-1")).toEqual(["c.pdf"]);
  });
});
