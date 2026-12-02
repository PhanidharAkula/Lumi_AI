/**
 * The browser side of a conversation with the model: what is sent to
 * `/api/chat`, and how the streamed reply is read back. The session and the
 * network are replaced; no request leaves the test.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@shared/lib/supabaseClient", () => ({
  supabase: {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: "session-token" } },
      }),
    },
  },
}));

import {
  STALL_MS,
  fetchStreamingResponse,
  formatUserTurn,
  generateConversationTitle,
  summarizeConversation,
  titleFromQuestion,
} from "@shared/services/aiService";

const encoder = new TextEncoder();

/** A reply whose bytes arrive in the given pieces, however awkwardly cut. */
function streamed(pieces: string[], status = 200): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces) controller.enqueue(encoder.encode(piece));
      controller.close();
    },
  });
  return new Response(body, {
    status,
    headers: { "Content-Type": "text/event-stream" },
  });
}

const frame = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;
const DONE = "data: [DONE]\n\n";

let fetchMock: ReturnType<typeof vi.fn>;
const sentBody = () => JSON.parse(fetchMock.mock.calls[0]![1].body as string);

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("reading a streamed reply", () => {
  it("puts the text together even when frames are cut mid-way", async () => {
    const all =
      frame({ text: "Osmosis " }) + frame({ text: "moves water." }) + DONE;
    // Cut inside the JSON of the first frame and inside "data:" of the second.
    fetchMock.mockResolvedValue(
      streamed([all.slice(0, 12), all.slice(12, 31), all.slice(31)])
    );
    const tokens: string[] = [];
    const result = await fetchStreamingResponse("What is osmosis?", "", (t) =>
      tokens.push(t)
    );
    expect(result).toMatchObject({ text: "Osmosis moves water.", error: null });
    expect(tokens).toEqual(["Osmosis ", "moves water."]);
  });

  it("hands back what the server said the turn used", async () => {
    fetchMock.mockResolvedValue(
      streamed([
        frame({ text: "A long derivation that stops mid-" }),
        frame({ done: { units: 412, prompt: 23_800, stop: "max_tokens" } }),
        DONE,
      ])
    );
    const heard: unknown[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (event: CustomEvent) => heard.push(event.detail),
    });
    const result = await fetchStreamingResponse("q", "", () => {});
    // The reply ran out of room, and the conversation is 23,800 tokens long.
    expect(result).toMatchObject({ stop: "max_tokens", prompt: 23_800 });
    // The usage readout is told what to add, so it need not ask the server.
    expect(heard).toEqual([{ units: 412 }]);
  });

  it("passes on the day's count when the server gives it, for the readout to show as it stands", async () => {
    fetchMock.mockResolvedValue(
      streamed([
        frame({ text: "Because." }),
        frame({
          done: { units: 5300, day: "2026-11-28", used: 45_300, prompt: 900 },
        }),
        DONE,
      ])
    );
    const heard: unknown[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (event: CustomEvent) => heard.push(event.detail),
    });
    await fetchStreamingResponse("q", "", () => {});
    expect(heard).toEqual([{ units: 5300, day: "2026-11-28", used: 45_300 }]);
  });

  it("drops text written before a web search", async () => {
    fetchMock.mockResolvedValue(
      streamed([
        frame({ text: "Let me look that up." }),
        frame({ clearPreamble: true }),
        frame({ text: "Here is the answer." }),
        DONE,
      ])
    );
    const resets: boolean[] = [];
    const result = await fetchStreamingResponse(
      "Who won?",
      "",
      (_t, opts) => resets.push(!!opts?.reset),
      undefined,
      [],
      [],
      { webSearch: true }
    );
    expect(result.text).toBe("Here is the answer.");
    expect(resets).toEqual([false, true, false]);
  });

  it("returns what arrived, with the error, when the server reports one", async () => {
    fetchMock.mockResolvedValue(
      streamed([
        frame({ text: "Half an ans" }),
        frame({ error: "Lumi is a little busy right now." }),
        DONE,
      ])
    );
    const result = await fetchStreamingResponse("q", "", () => {});
    expect(result).toEqual({
      text: "Half an ans",
      error: "Lumi is a little busy right now.",
      errorType: "api",
    });
  });

  it("treats a reply that ends without the closing marker as cut off", async () => {
    fetchMock.mockResolvedValue(streamed([frame({ text: "Trunca" })]));
    const result = await fetchStreamingResponse("q", "", () => {});
    expect(result.text).toBe("Trunca");
    expect(result.error).toBe("Lumi's reply was cut off. Please try again.");
  });
});

describe("a reply that goes quiet", () => {
  /** A reply that sends its pieces and then nothing, without ever closing. */
  const hanging = (pieces: string[], signal?: AbortSignal) =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const piece of pieces) controller.enqueue(encoder.encode(piece));
          signal?.addEventListener("abort", () =>
            controller.error(new DOMException("aborted", "AbortError"))
          );
        },
      }),
      { status: 200 }
    );

  afterEach(() => vi.useRealTimers());

  it("is given up on, keeping what had arrived, instead of waiting for ever", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(async (_url, init) =>
      hanging([frame({ text: "Osmosis is" })], init.signal)
    );
    const pending = fetchStreamingResponse("What is osmosis?", "", () => {});
    await vi.advanceTimersByTimeAsync(STALL_MS - 1_000);
    let settled = false;
    void pending.then(() => (settled = true));
    await vi.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false);

    await vi.advanceTimersByTimeAsync(2_000);
    expect(await pending).toEqual({
      text: "Osmosis is",
      error: "Lumi stopped responding. Check your connection and try again.",
      errorType: "api",
    });
  });

  it("is given up on when not even a first byte comes", async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init.signal.addEventListener("abort", () =>
            reject(new DOMException("aborted", "AbortError"))
          )
        )
    );
    const pending = fetchStreamingResponse("q", "", () => {});
    await vi.advanceTimersByTimeAsync(STALL_MS + 1_000);
    expect((await pending).error).toMatch(/stopped responding/);
  });

  it("is not given up on while it keeps arriving, however long it takes", async () => {
    vi.useFakeTimers();
    let push!: (piece: string | null) => void;
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            push = (piece) =>
              piece === null
                ? controller.close()
                : controller.enqueue(encoder.encode(piece));
          },
        }),
        { status: 200 }
      )
    );
    const pending = fetchStreamingResponse("q", "", () => {});
    // Four minutes in all, never silent for longer than the limit.
    for (let i = 0; i < 4; i++) {
      await vi.advanceTimersByTimeAsync(STALL_MS - 30_000);
      push(frame({ text: `part ${i} ` }));
    }
    push(DONE);
    push(null);
    await vi.advanceTimersByTimeAsync(0);
    expect(await pending).toMatchObject({
      text: "part 0 part 1 part 2 part 3 ",
      error: null,
    });
  });

  it("still reports a stop by the person as a stop", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    fetchMock.mockImplementation(async (_url, init) =>
      hanging([frame({ text: "Half an ans" })], init.signal)
    );
    const pending = fetchStreamingResponse(
      "q",
      "",
      () => {},
      controller.signal
    );
    await vi.advanceTimersByTimeAsync(1_000);
    controller.abort();
    expect(await pending).toEqual({
      text: "Half an ans",
      error: "aborted",
      errorType: "aborted",
    });
  });
});

describe("when the request does not go through", () => {
  /** The refusal for a used-up day, as the server sends it: no clock time,
   *  and the instant the person's day ends. */
  const usedUpUntil = (resetsAt?: string) =>
    new Response(
      JSON.stringify({
        code: "budget_exhausted",
        error: "You've used this week's limit for Lumi.",
        resetsAt,
        resetsIn: resetsAt ? 3600 : undefined,
      }),
      { status: 429, headers: { "Content-Type": "application/json" } }
    );
  /**
   * An instant by this machine's own clock. On a fixed date, not tomorrow:
   * the sentence is read off the instant alone, and in six zones (Santiago,
   * Havana, Beirut, Cairo, the Azores, Asuncion) there is one night a year
   * with no midnight, when "tomorrow at 0:00" is 1 am and this test failed
   * for whoever ran it there the day before. Every zone has these times on
   * 29 November 2026.
   */
  const tomorrowAt = (hours: number, minutes = 0) =>
    new Date(2026, 10, 30, hours, minutes, 0, 0).toISOString();

  it("says when a used-up day starts again, read off this device's clock", async () => {
    // The server cannot know what the person's clock says, so it sends the
    // instant and the sentence is finished here: one sentence, for every
    // screen that shows a refusal.
    fetchMock.mockResolvedValueOnce(usedUpUntil(tomorrowAt(0)));
    expect(await fetchStreamingResponse("q", "", () => {})).toEqual({
      text: null,
      error:
        "You've used this week's limit for Lumi. It starts again on Monday.",
      errorType: "quota",
    });
    // Not midnight: the clocks go forward at midnight there, or the server
    // could not tell the zone and counted in UTC. The time is then said.
    fetchMock.mockResolvedValueOnce(usedUpUntil(tomorrowAt(5, 30)));
    expect((await fetchStreamingResponse("q", "", () => {})).error).toBe(
      "You've used this week's limit for Lumi. It starts again on Monday at 5:30 am."
    );
    fetchMock.mockResolvedValueOnce(usedUpUntil(tomorrowAt(13)));
    expect((await fetchStreamingResponse("q", "", () => {})).error).toBe(
      "You've used this week's limit for Lumi. It starts again on Monday at 1 pm."
    );
  });

  it("says only that the day is used up when it is not told when it ends", async () => {
    for (const resetsAt of [undefined, "not a time"]) {
      fetchMock.mockResolvedValueOnce(usedUpUntil(resetsAt));
      expect(await fetchStreamingResponse("q", "", () => {})).toEqual({
        text: null,
        error: "You've used this week's limit for Lumi.",
        errorType: "quota",
      });
    }
  });

  it("tells the day's limit from a refusal that passes in a moment", async () => {
    // All three are refused with the same status. Only the first cannot be
    // helped by asking again, and only it is marked so (the screen then
    // offers no "Try again" under "it resets tomorrow").
    const refused = (body: Record<string, unknown>) =>
      new Response(JSON.stringify(body), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      });
    fetchMock.mockResolvedValueOnce(
      refused({ code: "too_fast", error: "You're going a little fast." })
    );
    expect(await fetchStreamingResponse("q", "", () => {})).toMatchObject({
      error: "You're going a little fast.",
      errorType: "api",
    });
    fetchMock.mockResolvedValueOnce(
      refused({ code: "busy", error: "Lumi is still working on something." })
    );
    expect(await fetchStreamingResponse("q", "", () => {})).toMatchObject({
      errorType: "api",
    });
    // With no reason given it is not taken for the limit. It need not be
    // this server's refusal at all (the host turns away a burst of requests
    // with the same status), and "You've used this week's limit" would send
    // someone away until midnight who had only to try again.
    fetchMock.mockResolvedValueOnce(refused({ error: "Too many requests." }));
    expect(await fetchStreamingResponse("q", "", () => {})).toMatchObject({
      error: "Too many requests.",
      errorType: "api",
    });
    fetchMock.mockResolvedValueOnce(
      new Response("<html>429</html>", { status: 429 })
    );
    expect(await fetchStreamingResponse("q", "", () => {})).toEqual({
      text: null,
      error: "Lumi couldn't respond just now. Please try again in a moment.",
      errorType: "api",
    });
  });

  it("refuses to send more than the host accepts, and says what to do", async () => {
    const result = await fetchStreamingResponse(
      "What is on these pages?",
      "",
      () => {},
      undefined,
      [],
      [
        {
          name: "scan.png",
          type: "image/png",
          base64: `data:image/png;base64,${"A".repeat(4_400_000)}`,
        },
      ]
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.error).toBe(
      "That's too much material for one message. Attach fewer files or pages and try again."
    );
  });

  it("counts that size in bytes, so text in other scripts is not let through", async () => {
    // 1.6 million Chinese characters is 4.8 MB on the wire, over what the
    // host accepts, though its length alone looks well under.
    const result = await fetchStreamingResponse(
      "细".repeat(1_600_000),
      "",
      () => {}
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.error).toMatch(/too much material for one message/);
  });

  it("asks for the day's count again after a refusal, since the one on screen is behind", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ code: "busy", error: "Still working." }), {
        status: 429,
      })
    );
    const heard: Event[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (event: Event) => heard.push(event),
    });
    await fetchStreamingResponse("q", "", () => {});
    expect(heard).toHaveLength(1);
    // No amount with it: that means "ask the server".
    expect((heard[0] as CustomEvent).detail ?? null).toBeNull();
  });

  it("reports a stop as a stop, not as a failure", async () => {
    fetchMock.mockRejectedValue(
      Object.assign(new Error("The user aborted a request."), {
        name: "AbortError",
      })
    );
    const result = await fetchStreamingResponse("q", "", () => {});
    expect(result).toMatchObject({ error: "aborted", errorType: "aborted" });
  });

  it("explains a network failure in plain words", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const result = await fetchStreamingResponse("q", "", () => {});
    expect(result.error).toBe(
      "Couldn't reach Lumi. Please check your connection and try again."
    );
  });
});

describe("what is sent", () => {
  beforeEach(() => {
    fetchMock.mockImplementation(async () =>
      streamed([frame({ text: "ok" }), DONE])
    );
  });

  it("signs the request with the session", async () => {
    await fetchStreamingResponse("q", "", () => {});
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/chat");
    expect(init.headers.Authorization).toBe("Bearer session-token");
  });

  it("says which time zone this device is in, so the day is the person's own", async () => {
    await fetchStreamingResponse("q", "", () => {});
    const [, init] = fetchMock.mock.calls[0]!;
    expect(init.headers["X-Lumi-Zone"]).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone
    );
  });

  it("names the job and the mode, and leaves the rest to the server", async () => {
    await fetchStreamingResponse("q", "", () => {}, undefined, [], [], {
      mode: "careful",
    });
    const body = sentBody();
    expect(body).toMatchObject({
      job: "chat",
      mode: "careful",
      webSearch: false,
    });
    // The instructions, the model and the length of the reply are the
    // server's to decide, so the browser does not send them at all.
    for (const key of ["system", "model", "maxTokens", "thinking", "tier"]) {
      expect(body).not.toHaveProperty(key);
    }
  });

  it("asks for web search only when it is switched on", async () => {
    await fetchStreamingResponse("q", "", () => {}, undefined, [], [], {
      webSearch: true,
    });
    expect(sentBody().webSearch).toBe(true);
  });

  it("sends earlier turns first and never opens with the assistant", async () => {
    await fetchStreamingResponse(
      "And the worst case?",
      "",
      () => {},
      undefined,
      [
        { role: "assistant", content: "(a stray opening line)" },
        { role: "user", content: "Why is quicksort fast?" },
        {
          role: "assistant",
          content: "A random pivot is usually good enough.",
        },
      ],
      []
    );
    expect(sentBody().messages).toEqual([
      { role: "user", content: "Why is quicksort fast?" },
      { role: "assistant", content: "A random pivot is usually good enough." },
      { role: "user", content: "And the worst case?" },
    ]);
  });

  it("sends images beside the text of the turn", async () => {
    await fetchStreamingResponse(
      "What does this graph show?",
      "",
      () => {},
      undefined,
      [],
      [
        {
          name: "photo.jpg",
          type: "image/jpeg",
          base64: "data:image/jpeg;base64,AAAA",
        },
        {
          name: "slides.pdf",
          text: "Slide text",
          images: [
            { type: "image/jpeg", base64: "data:image/jpeg;base64,BBBB" },
          ],
        },
      ]
    );
    const [turn] = sentBody().messages;
    expect(turn.content[0].type).toBe("text");
    expect(turn.content[0].text).toContain("Slide text");
    expect(turn.content.slice(1)).toEqual([
      { type: "image", dataUrl: "data:image/jpeg;base64,AAAA" },
      { type: "image", dataUrl: "data:image/jpeg;base64,BBBB" },
    ]);
  });
});

// The conversation is cached by the model on an exact match of everything
// sent so far. A turn has to be formatted the same way when it is first sent
// and when it is replayed as history, or every later turn re-reads the whole
// conversation at full price. These pin that format down.
describe("formatUserTurn", () => {
  it("is just the message when nothing is attached", () => {
    expect(formatUserTurn("  What is osmosis?  ")).toBe("What is osmosis?");
  });

  it("puts class material and uploads first, and the question last", () => {
    expect(
      formatUserTurn(
        "Summarize this.",
        "=== notes.md ===\nOsmosis moves water.",
        [
          { name: "extra.txt", text: "Diffusion is passive." },
          { name: "photo.jpg", text: null },
        ]
      )
    ).toBe(
      "<study_material>\n=== notes.md ===\nOsmosis moves water.\n</study_material>\n\n" +
        '<uploaded_document name="extra.txt">\nDiffusion is passive.\n</uploaded_document>\n\n' +
        "Summarize this."
    );
  });

  it("gives the same text for the same turn, however it is spaced", () => {
    // Sent with stray whitespace, replayed from storage without it.
    expect(formatUserTurn(" Why? \n", "\n\nnotes\n")).toBe(
      formatUserTurn("Why?", "notes")
    );
  });

  it("keeps a turn that is only an attachment", () => {
    expect(formatUserTurn("", "", [{ name: "a.txt", text: "Text" }])).toBe(
      '<uploaded_document name="a.txt">\nText\n</uploaded_document>'
    );
  });
});

describe("generateConversationTitle", () => {
  it("sends the first exchange and tidies the title that comes back", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          text: '"Why quicksort averages n log n."',
          units: 14,
        }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );
    const title = await generateConversationTitle(
      "Why is quicksort fast?",
      "Because..."
    );
    expect(title).toBe("Why quicksort averages n log n");
    expect(sentBody()).toEqual({
      job: "title",
      question: "Why is quicksort fast?",
      answer: "Because...",
    });
  });

  it("names the conversation after its question when Lumi can't be asked", async () => {
    // A dozen chats all called "New conversation" tell them apart from
    // nothing. The question itself is a better name than that.
    fetchMock.mockResolvedValue(new Response("{}", { status: 503 }));
    expect(
      await generateConversationTitle(
        "Why does the sodium-potassium pump move three sodium ions out but only two potassium ions in?",
        "a"
      )
    ).toBe("Why does the sodium-potassium pump move three...");
    fetchMock.mockRejectedValue(new Error("offline"));
    expect(await generateConversationTitle("What is osmosis?", "a")).toBe(
      "What is osmosis"
    );
  });

  it("has a plain name for a conversation with no words in it", () => {
    expect(titleFromQuestion("   ")).toBe("New conversation");
    expect(titleFromQuestion("Explain   this\n page")).toBe(
      "Explain this page"
    );
  });
});

describe("summarizeConversation", () => {
  it("sends what was said, with the notes so far, and returns the new notes", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ text: " Working on: osmosis. ", units: 90 }),
        {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }
      )
    );
    const notes = await summarizeConversation(
      [
        { role: "user", content: "What is osmosis?" },
        {
          role: "assistant",
          content: [
            { type: "text", text: "Water moving toward more solute." },
            { type: "image", dataUrl: "data:image/png;base64,AAAA" },
          ],
        },
      ],
      "Working on: membranes."
    );
    expect(notes).toBe("Working on: osmosis.");
    expect(sentBody()).toEqual({
      job: "summary",
      prior: "Working on: membranes.",
      turns: [
        { role: "user", text: "What is osmosis?" },
        {
          role: "assistant",
          text: "Water moving toward more solute.\n[image]",
        },
      ],
    });
  });

  it("drops a last line that was cut off part-way", async () => {
    // Notes that ran into their length limit end mid-sentence. Read back
    // later, half a line looks like a settled fact.
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          text: "Working on: the pump.\nEstablished: 3 Na+ out, 2 K+ in.\nTrouble: the student mixed up the direc",
          units: 400,
          stop: "max_tokens",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    expect(await summarizeConversation([{ role: "user", content: "Hi" }])).toBe(
      "Working on: the pump.\nEstablished: 3 Na+ out, 2 K+ in."
    );
  });

  it("returns nothing when the call fails, so the full thread keeps being sent", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 429 }));
    const declined = vi.fn();
    expect(
      await summarizeConversation(
        [{ role: "user", content: "Hi" }],
        "",
        declined
      )
    ).toBe("");
    // A failure is not the model's own no: it is tried again next time.
    expect(declined).not.toHaveBeenCalled();
  });

  it("says when the model itself would not write the notes, so it is not asked again", async () => {
    // The same turns would be sent after every question from then on,
    // declined each time and paid for each time, with nothing shown.
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "Lumi can't help with that particular request.",
          declined: true,
          units: 3000,
          day: "2026-11-28",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const declined = vi.fn();
    const heard: unknown[] = [];
    vi.stubGlobal("window", {
      dispatchEvent: (event: CustomEvent) => heard.push(event.detail),
    });
    expect(
      await summarizeConversation(
        [{ role: "user", content: "Hi" }],
        "",
        declined
      )
    ).toBe("");
    expect(declined).toHaveBeenCalledTimes(1);
    // It was paid for, and the count on screen is told so.
    expect(heard).toEqual([{ units: 3000, day: "2026-11-28" }]);
  });
});
