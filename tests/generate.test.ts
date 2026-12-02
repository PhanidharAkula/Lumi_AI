/**
 * Cards, tests and marking, from the browser's side: what is sent for each
 * job, and how a reply is turned into cards, questions and grades. The
 * session and the network are replaced; no request leaves the test.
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
  generateCards,
  generateQuiz,
  gradeWritten,
  optionNamed,
  questionsFromReply,
  UNMARKED,
} from "@data/generate";

const encoder = new TextEncoder();
const frame = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;

/** A reply that streams the given object as JSON, then ends. */
function streamed(reply: unknown): Response {
  const text = typeof reply === "string" ? reply : JSON.stringify(reply);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(frame({ text })));
      controller.enqueue(encoder.encode("data: [DONE]\n\n"));
      controller.close();
    },
  });
  return new Response(body, { status: 200 });
}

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

const card = (n: number) => ({
  front: `Question ${n}?`,
  back: `Answer ${n}.`,
  category: "Topic",
});

describe("generateCards", () => {
  it("asks for cards on a topic the student named when there are no files", async () => {
    fetchMock.mockResolvedValue(streamed({ cards: [card(1), card(2)] }));
    const cards = await generateCards({
      className: "Cell Biology",
      files: [],
      count: 2,
      focus: "  membrane transport ",
      existing: ["Define osmosis."],
    });
    expect(cards).toHaveLength(2);
    expect(sentBody()).toEqual({
      job: "cards",
      className: "Cell Biology",
      count: 2,
      focus: "membrane transport",
      existing: ["Define osmosis."],
      material: "",
      sampled: false,
      images: [],
    });
  });

  it("keeps no more cards than were asked for", async () => {
    fetchMock.mockResolvedValue(
      streamed({ cards: Array.from({ length: 14 }, (_, i) => card(i + 1)) })
    );
    const cards = await generateCards({
      className: "Cell Biology",
      files: [],
      count: 10,
      focus: "osmosis",
    });
    expect(cards).toHaveLength(10);
  });

  it("asks for nothing when there is neither material nor a topic", async () => {
    // The class name alone is not something to write cards from.
    for (const focus of [undefined, "", "   "]) {
      await expect(
        generateCards({ className: "hh", files: [], count: 12, focus })
      ).rejects.toMatchObject({
        kind: "failed",
        message: expect.stringContaining("name a topic"),
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("says the topic was unclear when Lumi declines to guess at it", async () => {
    fetchMock.mockResolvedValue(streamed({ cards: [] }));
    await expect(
      generateCards({ className: "hh", files: [], count: 5, focus: "hh" })
    ).rejects.toMatchObject({
      kind: "failed",
      message: expect.stringContaining('what "hh" covers'),
    });
  });
});

describe("generateQuiz", () => {
  it("draws a test from the student's cards when there is nothing to read", async () => {
    fetchMock.mockResolvedValue(
      streamed({
        questions: [
          {
            type: "true-false",
            question: "The pump moves 3 Na+ out.",
            options: ["True", "False"],
            answer: "True",
            explanation: "3 out, 2 in.",
            points: 1,
          },
        ],
      })
    );
    const questions = await generateQuiz({
      className: "Cell Biology",
      files: [],
      count: 1,
      difficulty: "hard",
      cards: [
        { front: "What does the pump move?", back: "3 Na+ out, 2 K+ in." },
      ],
    });
    expect(questions).toEqual([
      {
        id: 1,
        type: "true-false",
        question: "The pump moves 3 Na+ out.",
        options: ["True", "False"],
        correctAnswer: 0,
        explanation: "3 out, 2 in.",
        points: 1,
      },
    ]);
    expect(sentBody()).toMatchObject({
      job: "test",
      className: "Cell Biology",
      count: 1,
      difficulty: "hard",
      cards: [
        { front: "What does the pump move?", back: "3 Na+ out, 2 K+ in." },
      ],
    });
  });
  it("asks for nothing when the class has neither material nor cards", async () => {
    for (const cards of [undefined, []]) {
      await expect(
        generateQuiz({
          className: "hh",
          files: [],
          count: 10,
          difficulty: "medium",
          cards,
        })
      ).rejects.toMatchObject({
        kind: "failed",
        message: expect.stringContaining("Add material or cards"),
      });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("questionsFromReply", () => {
  const choice = (extra: Record<string, unknown>) => ({
    type: "multiple-choice",
    question: "Which is right?",
    options: ["Alpha", "Beta", "Gamma", "Delta"],
    answer: "Gamma",
    explanation: "Because.",
    points: 2,
    ...extra,
  });
  const read = (questions: unknown[]) =>
    questionsFromReply(JSON.stringify({ questions }));

  it("finds the right option by its text", () => {
    expect(read([choice({})])[0]!.correctAnswer).toBe(2);
  });

  it("tells apart options that differ by a single symbol", () => {
    // Stripped of punctuation these are all the same text, and choosing the
    // first of them would key a wrong answer as right.
    const ohm = choice({
      options: ["V = I / R", "V = R / I", "V = I R", "V = I + R"],
      answer: "V = I R",
    });
    const constant = choice({
      options: ["- C", "+ C", "C^2", "0"],
      answer: "+ C",
    });
    const [a, b] = read([ohm, constant]);
    expect(a!.correctAnswer).toBe(2);
    expect(b!.correctAnswer).toBe(1);
  });

  it("drops a question whose answer names none of its options", () => {
    expect(read([choice({ answer: "Epsilon" })])).toEqual([]);
  });

  it("drops a question whose answer could mean two of its options", () => {
    expect(
      read([choice({ options: ["x + 1", "x - 1", "2x", "x"], answer: "x 1" })])
    ).toEqual([]);
  });

  it("still reads a position, as older replies gave it", () => {
    expect(
      read([choice({ answer: undefined, correct_option: 3 })])[0]
    ).toMatchObject({
      correctAnswer: 3,
    });
    expect(read([choice({ answer: "1" })])[0]).toMatchObject({
      correctAnswer: 1,
    });
  });

  it("drops a position that points past the options", () => {
    expect(read([choice({ answer: undefined, correct_option: 7 })])).toEqual(
      []
    );
  });

  it("gives true or false its two options whatever the reply sent", () => {
    const [q] = read([
      {
        type: "true-false",
        question: "Is it?",
        options: [],
        answer: "False",
        explanation: "",
        points: 1,
      },
    ]);
    expect(q).toMatchObject({ options: ["True", "False"], correctAnswer: 1 });
  });

  it("keeps a written question's model answer as text", () => {
    const [q] = read([
      {
        type: "short-answer",
        question: "Why?",
        options: [],
        answer: " Because of X. ",
        explanation: "",
        points: 9,
      },
    ]);
    expect(q).toMatchObject({
      type: "short-answer",
      options: [],
      correctAnswer: "Because of X.",
      points: 3,
    });
  });

  it("keeps the questions that arrived whole when the reply was cut off", () => {
    const whole = JSON.stringify({
      questions: [choice({}), choice({ question: "Second?" })],
    });
    const cut = whole.slice(0, whole.length - 40);
    const questions = questionsFromReply(cut);
    expect(questions).toHaveLength(1);
    expect(questions[0]!.question).toBe("Which is right?");
  });

  it("numbers the questions it keeps, and stops at the limit", () => {
    const questions = questionsFromReply(
      JSON.stringify({
        questions: [
          choice({ answer: "nope" }),
          choice({}),
          choice({}),
          choice({}),
        ],
      }),
      2
    );
    expect(questions.map((q) => q.id)).toEqual([1, 2]);
  });
});

describe("optionNamed", () => {
  it("ignores case and spacing", () => {
    expect(
      optionNamed(
        ["Rayleigh scattering", "Refraction"],
        " rayleigh  scattering "
      )
    ).toBe(0);
  });
  it("ignores punctuation only when that leaves one candidate", () => {
    expect(
      optionNamed(["It's the pump.", "It is the channel."], "Its the pump")
    ).toBe(0);
    expect(optionNamed(["a + b", "a - b"], "a b")).toBe(-1);
  });
});

describe("gradeWritten", () => {
  const items = [
    { id: 1, question: "Q1", expected: "Three sodium out", answer: "3 Na out" },
    { id: 2, question: "Q2", expected: "Plasmolysis", answer: "plasmolysis" },
    { id: 3, question: "Q3", expected: "Anything", answer: "   " },
  ];

  it("sends only the answers that were written", async () => {
    fetchMock.mockResolvedValue(
      streamed({
        grades: [
          { id: 1, correct: true, feedback: "Right." },
          { id: 2, correct: true, feedback: "Yes." },
        ],
      })
    );
    const grades = await gradeWritten(items);
    expect(sentBody()).toEqual({ job: "mark", items: items.slice(0, 2) });
    expect(grades[1]).toEqual({ correct: true, feedback: "Right." });
    // A blank answer is wrong without asking anyone.
    expect(grades[3]).toEqual({ correct: false, feedback: "" });
  });

  it("compares strictly whatever Lumi left unmarked", async () => {
    fetchMock.mockResolvedValue(
      streamed({ grades: [{ id: 1, correct: false, feedback: "Not quite." }] })
    );
    const grades = await gradeWritten(items);
    expect(grades[1]).toEqual({ correct: false, feedback: "Not quite." });
    expect(grades[2]).toEqual({ correct: true, feedback: "" });
  });

  it("still marks the test when Lumi can't be reached, and says how", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const grades = await gradeWritten(items);
    // "3 Na out" is right, but not word for word. The student is told why it
    // was not counted instead of just being marked wrong.
    expect(grades[1]).toEqual({ correct: false, feedback: UNMARKED });
    expect(grades[2]).toEqual({ correct: true, feedback: "" });
    // An answer left blank needs no explaining.
    expect(grades[3]).toEqual({ correct: false, feedback: "" });
  });

  it("says it is the day's limit when that is why Lumi did not mark it", async () => {
    // "Couldn't mark this one just now" reads as a passing fault: someone
    // would sit the test again and get the same.
    // A midnight on this machine's clock, on a date when every zone has
    // one (see tomorrowAt in ai-client.test.ts).
    const midnight = new Date(2026, 10, 30, 0, 0, 0, 0);
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "budget_exhausted",
          error: "You've used this week's limit for Lumi.",
          resetsAt: midnight.toISOString(),
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      )
    );
    const grades = await gradeWritten(items);
    expect(grades[1]).toEqual({
      correct: false,
      feedback:
        "You've used this week's limit for Lumi, so this one was checked word for word against the answer above. It starts again on Monday.",
    });
    expect(grades[2]).toEqual({ correct: true, feedback: "" });
  });
});
