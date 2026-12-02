import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { FileRow } from "@data/types";

const sign = vi.fn();
const direct = vi.fn();
vi.mock("@shared/lib/supabaseClient", () => ({
  supabase: {
    storage: {
      from: () => ({
        createSignedUrl: (path: string, seconds: number) => sign(path, seconds),
        download: (path: string) => direct(path),
      }),
    },
  },
}));
const readyPdf = vi.fn();
vi.mock("@shared/lib/pdf", () => ({ readyPdf: () => readyPdf() }));

import { addressOf, bytesOf, forget, warm } from "./fileSource";

const MB = 1024 * 1024;
let made = 0;
/** A file nothing has been asked about yet. */
const file = (more: Partial<FileRow> = {}) => {
  made += 1;
  return {
    id: `file-${made}`,
    class_id: "class-1",
    user_id: "user-1",
    name: `notes-${made}.txt`,
    path: `class-1/notes-${made}.txt`,
    size: 2000,
    type: "text/plain",
    created_at: null,
    ...more,
  } as unknown as FileRow;
};
const signed = (url: string) => ({ data: { signedUrl: url }, error: null });
const refused = () => ({ data: null, error: new Error("offline") });
const body = (text: string) => ({
  ok: true,
  status: 200,
  arrayBuffer: async () => new TextEncoder().encode(text).buffer,
});
/** Storage's answer to a file asked for with the person's own sign-in. */
const handed = (text: string) => ({
  data: { arrayBuffer: async () => new TextEncoder().encode(text).buffer },
  error: null,
});
/** Storage answered, and said no. */
const turnedAway = (status: number) => ({
  data: null,
  error: Object.assign(new Error("refused"), { status }),
});
/** No answer at all: the connection is down. */
const unreachable = () => ({
  data: null,
  error: new Error("Failed to fetch"),
});
const fetched = vi.fn();
/** Let the cache's own handlers run after a failure. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  sign.mockReset();
  direct.mockReset();
  readyPdf.mockReset();
  fetched.mockReset();
  vi.stubGlobal("fetch", fetched);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("a stored file's address", () => {
  it("is asked for once while it is good", async () => {
    sign.mockResolvedValue(signed("https://store/a?token=1"));
    const f = file();
    expect(await addressOf(f)).toBe("https://store/a?token=1");
    expect(await addressOf(f)).toBe("https://store/a?token=1");
    expect(sign).toHaveBeenCalledTimes(1);
    expect(sign).toHaveBeenCalledWith(f.path, 3600);
  });

  it("is not kept when it could not be made, so the next ask tries again", async () => {
    // It used to come back as a public address that cannot work for a
    // private store, and that was kept for most of an hour.
    sign
      .mockResolvedValueOnce(refused())
      .mockResolvedValueOnce(signed("https://store/b?token=2"));
    const f = file();
    await expect(addressOf(f)).rejects.toThrow("offline");
    await settle();
    expect(await addressOf(f)).toBe("https://store/b?token=2");
    expect(sign).toHaveBeenCalledTimes(2);
  });

  it("counts an answer with no address in it as a failure", async () => {
    sign.mockResolvedValue({ data: { signedUrl: "" }, error: null });
    await expect(addressOf(file())).rejects.toThrow();
  });

  it("is asked for afresh once the file is forgotten", async () => {
    sign
      .mockResolvedValueOnce(signed("https://store/c?token=1"))
      .mockResolvedValueOnce(signed("https://store/c?token=2"));
    const f = file();
    await addressOf(f);
    forget(f.id);
    expect(await addressOf(f)).toBe("https://store/c?token=2");
  });
});

describe("a stored file itself", () => {
  it("is fetched in one trip, with no address asked for first", async () => {
    // Asking for a signed address and then for the file was two trips, one
    // after the other, before anything could be shown.
    direct.mockResolvedValue(handed("the notes"));
    const f = file();
    expect(new TextDecoder().decode(await bytesOf(f))).toBe("the notes");
    expect(direct).toHaveBeenCalledTimes(1);
    expect(direct).toHaveBeenCalledWith(f.path);
    expect(sign).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("is fetched once and handed over again from what is held", async () => {
    direct.mockResolvedValue(handed("the notes"));
    const f = file();
    const first = await bytesOf(f);
    const second = await bytesOf(f);
    expect(second).toBe(first);
    expect(direct).toHaveBeenCalledTimes(1);
  });

  it("is asked for by a signed address when storage turns the first way down", async () => {
    direct.mockResolvedValue(turnedAway(400));
    sign.mockResolvedValue(signed("https://store/d?token=1"));
    fetched.mockResolvedValue(body("by the other way"));
    const f = file();
    expect(new TextDecoder().decode(await bytesOf(f))).toBe("by the other way");
    expect(fetched).toHaveBeenCalledWith("https://store/d?token=1");
  });

  it("is not asked for twice over a connection that gave no answer", async () => {
    direct.mockResolvedValue(unreachable());
    const f = file();
    await expect(bytesOf(f)).rejects.toThrow("Failed to fetch");
    expect(sign).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("is not kept when it could not be fetched, nor is the address it failed at", async () => {
    direct
      .mockResolvedValueOnce(turnedAway(400))
      .mockResolvedValueOnce(handed("there now"));
    sign.mockResolvedValue(signed("https://store/e?token=stale"));
    fetched.mockResolvedValue({ ok: false, status: 400 });
    const f = file();
    await expect(bytesOf(f)).rejects.toThrow("400");
    await settle();
    expect(new TextDecoder().decode(await bytesOf(f))).toBe("there now");
    expect(direct).toHaveBeenCalledTimes(2);
    // The address that failed was dropped with it.
    sign.mockClear();
    sign.mockResolvedValue(signed("https://store/e?token=fresh"));
    expect(await addressOf(f)).toBe("https://store/e?token=fresh");
    expect(sign).toHaveBeenCalledTimes(1);
  });

  it("is not kept when it is a large one", async () => {
    direct.mockResolvedValue(handed("a long recording"));
    const f = file({ size: 30 * MB });
    await bytesOf(f);
    await bytesOf(f);
    expect(direct).toHaveBeenCalledTimes(2);
  });
});

describe("getting ready for a file that may be opened", () => {
  it("fetches nothing of the file", async () => {
    // The keyboard passing over a row, or a finger starting a scroll on it.
    warm(file());
    await settle();
    expect(direct).not.toHaveBeenCalled();
    expect(sign).not.toHaveBeenCalled();
    expect(fetched).not.toHaveBeenCalled();
  });

  it("fetches the file when told to, if it is a small one", async () => {
    // A mouse that has come to rest on the row, or been pressed on it.
    direct.mockResolvedValue(handed("small"));
    warm(file(), true);
    await settle();
    expect(direct).toHaveBeenCalledTimes(1);

    direct.mockClear();
    warm(file({ size: 9 * MB }), true);
    await settle();
    expect(direct).not.toHaveBeenCalled();
  });

  it("starts the code that draws PDFs for a PDF, and for nothing else", async () => {
    warm(file({ name: "slides.pdf", type: "application/pdf" }));
    await settle();
    expect(readyPdf).toHaveBeenCalledTimes(1);
    readyPdf.mockClear();
    warm(file());
    await settle();
    expect(readyPdf).not.toHaveBeenCalled();
  });

  it("says nothing when the file cannot be had", async () => {
    direct.mockResolvedValue(unreachable());
    expect(() => warm(file(), true)).not.toThrow();
    await settle();
  });
});
