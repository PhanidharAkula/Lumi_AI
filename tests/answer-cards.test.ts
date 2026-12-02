/**
 * Cards from an answer in a conversation: what is sent, and what comes back
 * as cards. The session and the network are replaced; no request leaves the
 * test.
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

import { GenerationError, generateCardsFromAnswer } from "@data/generate";
import { MAX_ANSWER_CARDS } from "@data/cardPrompt";

const encoder = new TextEncoder();
const frame = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;
const DONE = "data: [DONE]\n\n";

/** A reply that arrives in the given pieces of text, then ends. */
function streamed(pieces: string[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const piece of pieces)
        controller.enqueue(encoder.encode(frame({ text: piece })));
      controller.enqueue(encoder.encode(DONE));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
}

const reply = (n: number) =>
  JSON.stringify({
    cards: Array.from({ length: n }, (_, i) => ({
      front: `Question ${i + 1}?`,
      back: `Answer ${i + 1}.`,
      category: "Transport",
    })),
  });

const ANSWER =
  "The sodium-potassium pump moves three Na+ out and two K+ in for each ATP, so every cycle moves one net positive charge out of the cell.";

const request = {
  className: "Cell Biology",
  question: "Why 3 sodium out but only 2 potassium in?",
  answer: ANSWER,
};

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

describe("generateCardsFromAnswer", () => {
  it("turns the reply into cards", async () => {
    fetchMock.mockResolvedValue(streamed([reply(4)]));
    const cards = await generateCardsFromAnswer(request);
    expect(cards).toHaveLength(4);
    expect(cards[0]).toEqual({
      id: 1,
      front: "Question 1?",
      back: "Answer 1.",
      category: "Transport",
    });
  });

  it("sends the answer and the question as facts, and no instructions", async () => {
    fetchMock.mockResolvedValue(streamed([reply(3)]));
    await generateCardsFromAnswer({
      ...request,
      existing: ["Define osmosis."],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url] = fetchMock.mock.calls[0]!;
    expect(url).toBe("/api/chat");
    // What Lumi is told about writing a card is the server's to say.
    expect(sentBody()).toEqual({
      job: "answer_cards",
      className: "Cell Biology",
      question: "Why 3 sodium out but only 2 potassium in?",
      answer: ANSWER,
      sampled: false,
      existing: ["Define osmosis."],
    });
  });

  it("sends a very long answer as excerpts, and says so", async () => {
    fetchMock.mockResolvedValue(streamed([reply(3)]));
    await generateCardsFromAnswer({
      ...request,
      answer: Array.from(
        { length: 900 },
        (_, i) => `Idea ${i} in a line.`
      ).join("\n"),
    });
    const body = sentBody();
    expect(body.sampled).toBe(true);
    expect(body.answer).toContain("[...]");
    expect(body.answer.length).toBeLessThan(17_000);
  });

  it("keeps no more cards than one answer is allowed", async () => {
    fetchMock.mockResolvedValue(streamed([reply(14)]));
    const cards = await generateCardsFromAnswer(request);
    expect(cards).toHaveLength(MAX_ANSWER_CARDS);
    expect(cards.at(-1)!.id).toBe(MAX_ANSWER_CARDS);
  });

  it("reports progress as cards arrive, never past the limit", async () => {
    const whole = reply(10);
    const third = Math.ceil(whole.length / 3);
    fetchMock.mockResolvedValue(
      streamed([
        whole.slice(0, third),
        whole.slice(third, 2 * third),
        whole.slice(2 * third),
      ])
    );
    const seen: number[] = [];
    await generateCardsFromAnswer({
      ...request,
      onCount: (n) => seen.push(n),
    });
    expect(seen.length).toBe(3);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
    expect(Math.max(...seen)).toBe(MAX_ANSWER_CARDS);
  });

  it("says so plainly when the answer holds nothing new", async () => {
    fetchMock.mockResolvedValue(streamed(['{"cards":[]}']));
    await expect(generateCardsFromAnswer(request)).rejects.toMatchObject({
      kind: "failed",
      message:
        "Lumi found nothing to add from that answer. It may be too short, or your cards already cover it.",
    });
  });

  it("treats a reply that isn't cards the same way", async () => {
    fetchMock.mockResolvedValue(
      streamed(["I don't think there is anything worth a card here."])
    );
    const error = await generateCardsFromAnswer(request).catch((e) => e);
    expect(error).toBeInstanceOf(GenerationError);
    expect(error.kind).toBe("failed");
  });

  it("passes on the server's own message when the request is refused", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "budget_exhausted",
          error: "You've used today's limit for Lumi.",
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      )
    );
    await expect(generateCardsFromAnswer(request)).rejects.toMatchObject({
      kind: "failed",
      message: "You've used today's limit for Lumi.",
    });
  });

  it("reports a stop as a stop, not as a failure", async () => {
    fetchMock.mockRejectedValue(
      Object.assign(new Error("The user aborted a request."), {
        name: "AbortError",
      })
    );
    const ac = new AbortController();
    ac.abort();
    await expect(
      generateCardsFromAnswer({ ...request, signal: ac.signal })
    ).rejects.toMatchObject({ kind: "cancelled" });
  });
});
