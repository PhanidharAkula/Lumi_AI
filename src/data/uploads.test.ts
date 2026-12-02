import { describe, expect, it } from "vitest";
import { forgetUpload, localCopy, rememberUpload } from "./uploads";

const notes = (text: string) => new Blob([text], { type: "text/plain" });

describe("files added during this visit", () => {
  it("hands back the copy that was added", async () => {
    rememberUpload("file-a", notes("Osmosis moves water."));
    const copy = await localCopy("file-a");
    expect(await copy?.text()).toBe("Osmosis moves water.");
  });

  it("has nothing for a file it never saw, or for no id at all", async () => {
    expect(await localCopy("never-added")).toBeNull();
    expect(await localCopy(undefined)).toBeNull();
  });

  it("forgets a file when asked", async () => {
    rememberUpload("file-b", notes("Enzymes lower activation energy."));
    forgetUpload("file-b");
    expect(await localCopy("file-b")).toBeNull();
  });

  // A file on disk can be moved or deleted after it was picked. Reading the
  // handle then fails, and the caller must fall back to downloading.
  it("gives up on a copy that can no longer be read, and stays given up", async () => {
    const gone = {
      slice: () => ({
        arrayBuffer: () => Promise.reject(new Error("NotFoundError")),
      }),
    } as unknown as Blob;
    rememberUpload("file-c", gone);
    expect(await localCopy("file-c")).toBeNull();
    expect(await localCopy("file-c")).toBeNull();
  });

  it("keeps the 40 most recent files and lets the older ones go", async () => {
    for (let i = 0; i < 80; i++) rememberUpload(`many-${i}`, notes(`n${i}`));
    expect(await localCopy("many-0")).toBeNull();
    expect(await localCopy("many-39")).toBeNull();
    expect(await (await localCopy("many-40"))?.text()).toBe("n40");
    expect(await (await localCopy("many-79"))?.text()).toBe("n79");
  });

  it("counts a file added again as recent", async () => {
    rememberUpload("again", notes("first"));
    for (let i = 0; i < 39; i++) rememberUpload(`fill-${i}`, notes("x"));
    rememberUpload("again", notes("second"));
    rememberUpload("one-more", notes("y"));
    expect(await (await localCopy("again"))?.text()).toBe("second");
  });
});
