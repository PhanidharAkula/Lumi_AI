/**
 * From a request to the call that is made. The browser sends facts; what the
 * model is told, which model it is, and how long it may answer are decided on
 * the server, and these pin that decision down for every job.
 */
import { describe, expect, it, vi } from "vitest";

// The app's image limit is compared with the server's below. It lives beside
// code that opens a session store when it loads, which nothing here uses.
vi.mock("@shared/lib/supabaseClient", () => ({ supabase: {} }));

import {
  BadRequest,
  MAX_ANSWER_CARDS,
  MAX_CARDS,
  MAX_CHAT_IMAGES,
  MAX_CHAT_TOKENS,
  MAX_QUESTIONS,
  NOTHING_FOR_CARDS,
  NOTHING_FOR_TEST,
  chatSystem,
  planFor,
  promptEstimate,
  type Plan,
} from "../api/_jobs";
import { MODEL, MODES } from "../api/_models";
import { estimateTokens } from "../api/_tokens";
import { IMAGE_COUNT } from "../src/features/ask/history";

const TODAY = "2026-11-26";
const plan = (body: unknown) => planFor(body, TODAY);
/** The text of the one message a single-shot job sends. */
const prompt = (p: Plan) => {
  const content = p.messages[0]!.content;
  return typeof content === "string"
    ? content
    : (content[0] as { text: string }).text;
};

describe("a request that can't be planned", () => {
  it("is refused with a message that is safe to show", () => {
    for (const body of [
      null,
      "chat",
      {},
      { job: "essay" },
      { job: "chat" },
      { job: "chat", messages: [{ role: "assistant", content: "Hello" }] },
      {
        job: "mark",
        items: [{ id: 1, question: "Q", expected: "A", answer: "" }],
      },
      { job: "title" },
      { job: "summary", turns: [] },
    ]) {
      expect(() => plan(body)).toThrow(BadRequest);
    }
  });
});

describe("a conversation", () => {
  const chat = (extra: Record<string, unknown> = {}) =>
    plan({
      job: "chat",
      messages: [{ role: "user", content: "Why is the sky blue?" }],
      ...extra,
    });

  it("is an ordinary answer unless more care is asked for", () => {
    expect(chat()).toMatchObject({
      model: MODEL.small,
      effort: "medium",
      maxTokens: MODES.quick.maxTokens,
      stream: true,
    });
    expect(chat({ mode: "careful" })).toMatchObject({
      model: MODEL.medium,
      maxTokens: MODES.careful.maxTokens,
    });
    expect(chat({ mode: "nonsense" }).model).toBe(MODEL.small);
  });

  it("gives both the same instructions", () => {
    expect(chat({ mode: "careful" }).system).toBe(chat().system);
  });

  it("writes the same instructions every time, so they stay cached", () => {
    expect(chatSystem(false, TODAY)).toBe(chatSystem(false, "2031-01-01"));
    // Only a conversation that can search is told the date.
    expect(chatSystem(true, TODAY)).toContain("2026-11-26");
    expect(chatSystem(true, TODAY)).not.toBe(chatSystem(true, "2026-11-27"));
  });

  it("asks for an answer the size of the question", () => {
    const system = chat().system;
    expect(system).toContain("Size the answer to the question");
    expect(system).toContain("one to three sentences");
    expect(system).toContain("<study_material>");
    expect(system).toContain("<conversation_notes>");
    // The house rule on dashes is stated without breaking it.
    expect(system).not.toContain("—");
  });

  it("drops empty turns and anything before the student's first message", () => {
    const p = chat({
      messages: [
        { role: "assistant", content: "A stray opening line" },
        { role: "user", content: "   " },
        { role: "user", content: "First" },
        { role: "assistant", content: "Answer" },
        { role: "user", content: [{ type: "text", text: "Second" }] },
      ],
    });
    expect(p.messages).toEqual([
      { role: "user", content: "First" },
      { role: "assistant", content: "Answer" },
      { role: "user", content: [{ type: "text", text: "Second" }] },
    ]);
  });

  it("refuses a conversation too long to be an honest one", () => {
    // The app folds a long conversation into notes long before this. A
    // request this size is a faulty client or someone using the endpoint as
    // a free model, and it would be charged at the small model's higher rate.
    const sentence = "The membrane is selectively permeable. ";
    const each = estimateTokens(sentence.repeat(1000)) / 1000;
    const within = sentence.repeat(Math.floor((MAX_CHAT_TOKENS - 50) / each));
    expect(estimateTokens(within)).toBeLessThanOrEqual(MAX_CHAT_TOKENS);
    expect(() =>
      chat({ messages: [{ role: "user", content: within }] })
    ).not.toThrow();
    expect(() =>
      chat({
        messages: [
          { role: "user", content: within },
          { role: "assistant", content: "Noted." },
          { role: "user", content: sentence.repeat(10) },
        ],
      })
    ).toThrow(/too long to send/);
  });

  it("measures that limit in tokens, so it holds in any script", () => {
    // A third of the characters, and already over: in Chinese a character is
    // about a token. Counted by characters this went through, at a price
    // five times the usual once it passed the small model's step.
    const chinese = "细胞膜具有选择透过性。".repeat(9_000);
    expect(chinese.length).toBeLessThan(100_000);
    expect(() =>
      chat({ messages: [{ role: "user", content: chinese }] })
    ).toThrow(/too long to send/);
  });

  it("keeps the newest turns when a conversation has more than it can take", () => {
    // Three hundred turns is the most. Taking the first three hundred would
    // leave out the question being asked.
    const messages = Array.from({ length: 401 }, (_, i) => ({
      role: i % 2 ? "assistant" : "user",
      content: i % 2 ? `Answer ${i}` : `Question ${i}`,
    }));
    const p = chat({ messages });
    expect(p.messages.at(-1)).toEqual({
      role: "user",
      content: "Question 400",
    });
    expect(p.messages.length).toBeLessThanOrEqual(300);
    expect(p.messages[0]!.role).toBe("user");
  });

  it("mends text that was cut through the middle of a character", () => {
    const half = "f(𝑥) = 𝑥".slice(0, -1);
    const p = chat({
      messages: [
        { role: "user", content: half },
        { role: "assistant", content: "Go on." },
        { role: "user", content: [{ type: "text", text: half }] },
      ],
    });
    expect(JSON.stringify(p.messages)).not.toMatch(/\\ud835(?!\\udc65)/i);
    expect(p.messages[0]!.content).toBe("f(𝑥) = \uFFFD");
  });

  it("allows as many images as the app will send, and no more", () => {
    expect(MAX_CHAT_IMAGES).toBe(IMAGE_COUNT);
  });

  it("refuses more images than a conversation can carry", () => {
    const pictures = (count: number) => ({
      role: "user",
      content: [
        { type: "text", text: "Look" },
        ...Array.from({ length: count }, () => ({
          type: "image",
          dataUrl: "data:image/png;base64,AAAA",
        })),
      ],
    });
    expect(() =>
      chat({ messages: [pictures(12), pictures(12)] })
    ).not.toThrow();
    expect(() =>
      chat({ messages: [pictures(12), pictures(12), pictures(1)] })
    ).toThrow(BadRequest);
  });

  it("turns web search on only when asked", () => {
    expect(chat().webSearch).toBe(false);
    expect(chat({ webSearch: "yes" }).webSearch).toBe(false);
    expect(chat({ webSearch: true }).webSearch).toBe(true);
  });
});

describe("cards from material", () => {
  const NOTES = "=== notes.md ===\nThe pump moves 3 Na+ out.";
  const cards = (extra: Record<string, unknown> = {}) =>
    plan({
      job: "cards",
      className: "Cell Biology",
      count: 12,
      material: NOTES,
      ...extra,
    });

  it("puts the material first and the request after it", () => {
    const text = prompt(
      cards({ material: "=== notes.md ===\nThe pump moves 3 Na+ out." })
    );
    expect(text.indexOf("<material>")).toBe(0);
    expect(text.indexOf("</material>")).toBeLessThan(
      text.indexOf("Write 12 flashcards")
    );
    expect(text).toContain('a student taking "Cell Biology"');
    expect(text).toContain("That material is the source.");
  });

  it("says so when the material is a sample of something longer", () => {
    expect(prompt(cards({ material: "text" }))).not.toContain("excerpts");
    expect(prompt(cards({ material: "text", sampled: true }))).toContain(
      "shown as excerpts taken from across it"
    );
  });

  it("refuses to write cards from a class name alone", () => {
    // A class called "hh" once came back with a deck on the Hodgkin-Huxley
    // model: nobody had asked for it and no file had mentioned it.
    for (const nothing of [
      { material: undefined },
      { material: "   " },
      { material: "", focus: "  " },
      { material: "", images: [{ dataUrl: "not an image" }] },
    ]) {
      expect(() => cards(nothing)).toThrow(BadRequest);
      expect(() => cards(nothing)).toThrow(NOTHING_FOR_CARDS);
    }
    // A page image is something to read.
    expect(() =>
      cards({
        material: "",
        images: [{ dataUrl: "data:image/png;base64,AAAA" }],
      })
    ).not.toThrow();
  });

  it("writes on a topic the student named, and is told not to guess at one", () => {
    const text = prompt(cards({ material: "", focus: "the sodium pump" }));
    expect(text).not.toContain("<material>");
    expect(
      text.indexOf("Write 12 flashcards on this topic: the sodium pump")
    ).toBe(0);
    // The class name is there as context, after the topic, never as the topic.
    expect(text).toContain('a class called "Cell Biology"');
    expect(text).toContain("well-established facts only");
    expect(text).toContain("do not guess at it. Return an empty list.");
    expect(text).not.toContain("standard course");
    expect(text).not.toContain("focus on:");
  });

  it("carries the focus and the cards that already exist", () => {
    const text = prompt(
      cards({ focus: "the pump", existing: ["Define osmosis.", "  "] })
    );
    expect(text).toContain("focus on: the pump");
    expect(text).toContain("- Define osmosis.");
    expect(text.match(/^- /gm)).toHaveLength(1);
  });

  it("keeps the count and the lists within bounds", () => {
    expect(prompt(cards({ count: 5000 }))).toContain(
      `Write ${MAX_CARDS} flashcards`
    );
    expect(prompt(cards({ count: -3 }))).toContain("Write 1 flashcards");
    expect(prompt(cards({ count: "many" }))).toContain("Write 10 flashcards");
    const many = Array.from({ length: 400 }, (_, i) => `Card ${i}`);
    expect(prompt(cards({ existing: many })).match(/^- Card/gm)).toHaveLength(
      150
    );
  });

  it("sends page images after the text", () => {
    const p = cards({
      material: "text",
      images: [
        { dataUrl: "data:image/png;base64,AAAA" },
        { dataUrl: "not an image" },
      ],
    });
    const content = p.messages[0]!.content as Record<string, unknown>[];
    expect(content).toHaveLength(2);
    expect(content[0]!.type).toBe("text");
    expect(content[1]).toMatchObject({ type: "image" });
    expect(prompt(p)).toContain("and the attached images");
  });

  it("runs on the small model and must reply with cards", () => {
    const p = cards();
    expect(p).toMatchObject({
      model: MODEL.small,
      effort: "low",
      stream: true,
    });
    expect(p.schema).toMatchObject({ required: ["cards"] });
    expect(p.system).toContain("One idea per card");
    expect(p.system).toContain("Keep to the source");
  });
});

describe("cards from an answer", () => {
  const from = (extra: Record<string, unknown> = {}) =>
    plan({
      job: "answer_cards",
      className: "Cell Biology",
      question: "Why 3 sodium out?",
      answer: "Each cycle moves one net positive charge out.",
      ...extra,
    });

  it("carries the question and the whole answer, and limits the cards", () => {
    const text = prompt(from());
    expect(text).toContain("<question>\nWhy 3 sodium out?\n</question>");
    expect(text).toContain(
      "<answer>\nEach cycle moves one net positive charge out.\n</answer>"
    );
    expect(text).toContain(`never more than ${MAX_ANSWER_CARDS}`);
    expect(text).toContain("The answer is the source.");
  });

  it("leaves the question out when it isn't known", () => {
    const text = prompt(from({ question: undefined }));
    expect(text).not.toContain("<question>");
    expect(text).toContain("got the answer above");
  });

  it("lists the cards the class already has, so they aren't repeated", () => {
    expect(prompt(from())).not.toContain("already has these cards");
    const text = prompt(from({ existing: ["Define osmosis."] }));
    expect(text).toContain("already has these cards");
    expect(text).toContain("return an empty list");
    expect(text).toContain("- Define osmosis.");
  });

  it("uses the same card rules and reply shape as cards from material", () => {
    const material = plan({
      job: "cards",
      className: "X",
      count: 3,
      material: "notes",
    });
    expect(from().system).toBe(material.system);
    expect(from().schema).toEqual(material.schema);
  });
});

describe("a practice test", () => {
  const test = (extra: Record<string, unknown> = {}) =>
    plan({
      job: "test",
      className: "Statistics",
      count: 10,
      material: "notes",
      ...extra,
    });

  it("states the difficulty, defaulting to medium", () => {
    expect(prompt(test({ difficulty: "hard" }))).toContain("Hard: mostly");
    expect(prompt(test({ difficulty: "impossible" }))).toContain("Medium:");
    expect(prompt(test())).toContain("Medium:");
  });

  it("is drawn from the material, or failing that the cards", () => {
    expect(prompt(test({ material: "notes" }))).toContain("<material>");
    const cards = prompt(
      test({
        material: "",
        cards: [{ front: "What is a p-value?", back: "A probability." }],
      })
    );
    expect(cards).toContain(
      "<flashcards>\nQ: What is a p-value?\nA: A probability."
    );
    expect(cards).toContain("not the cards' exact wording");
    // Material wins when both are sent.
    expect(
      prompt(test({ material: "notes", cards: [{ front: "Q", back: "A" }] }))
    ).not.toContain("<flashcards>");
  });

  it("refuses to write a test from a class name alone", () => {
    for (const nothing of [
      { material: "" },
      { material: " ", cards: [] },
      // A card with no answer is not something to test.
      { material: "", cards: [{ front: "Q", back: "  " }] },
    ]) {
      expect(() => test(nothing)).toThrow(BadRequest);
      expect(() => test(nothing)).toThrow(NOTHING_FOR_TEST);
    }
  });

  it("asks for the right answer as text, which must match an option", () => {
    const p = test();
    expect(p.system).toContain(
      "copy the full text of the right option exactly"
    );
    expect(p.system).toContain('It must agree with "answer"');
    const question = (p.schema as any).properties.questions.items;
    expect(question.required).toEqual([
      "type",
      "question",
      "options",
      "answer",
      "explanation",
      "points",
    ]);
    expect(question.properties.type.enum).toEqual([
      "multiple-choice",
      "true-false",
      "short-answer",
    ]);
  });

  it("keeps the count within bounds", () => {
    expect(prompt(test({ count: 999 }))).toContain(
      `practice test of ${MAX_QUESTIONS} questions`
    );
  });
});

describe("marking", () => {
  it("lists each answer with its question and model answer", () => {
    const p = plan({
      job: "mark",
      items: [
        {
          id: 4,
          question: "What is osmosis?",
          expected: "Water moving.",
          answer: "water moves",
        },
        { id: 5, question: "Skipped", expected: "X", answer: "  " },
      ],
    });
    const text = prompt(p);
    expect(text).toContain(
      "id: 4\nQuestion: What is osmosis?\nModel answer: Water moving.\nStudent's answer: water moves"
    );
    expect(text).not.toContain("id: 5");
    expect(p.system).toContain("Judge the meaning, not the wording");
    expect(p.schema).toMatchObject({ required: ["grades"] });
  });

  it("leaves room in the reply for every answer", () => {
    const one = plan({
      job: "mark",
      items: [{ id: 1, question: "Q", expected: "A", answer: "a" }],
    });
    const many = plan({
      job: "mark",
      items: Array.from({ length: 20 }, (_, i) => ({
        id: i,
        question: "Q",
        expected: "A",
        answer: "a",
      })),
    });
    expect(many.maxTokens).toBeGreaterThan(one.maxTokens);
  });
});

describe("how long a reply may be", () => {
  const ceiling = (job: string, count: number) =>
    plan({ job, className: "Biology", count, material: "notes" }).maxTokens;

  it("grows with the number of cards or questions asked for", () => {
    // Measured on the evals: up to 330 tokens a card and 620 a question,
    // thinking included. One fixed ceiling sized for a dozen would cut the
    // largest deck or test the screens offer (30 cards, 30 questions) short.
    expect(ceiling("cards", 30)).toBeGreaterThanOrEqual(30 * 330 * 1.2);
    expect(ceiling("test", 20)).toBeGreaterThanOrEqual(20 * 620 * 1.2);
    expect(ceiling("cards", MAX_CARDS)).toBeGreaterThanOrEqual(MAX_CARDS * 330);
    expect(ceiling("test", MAX_QUESTIONS)).toBeGreaterThanOrEqual(
      MAX_QUESTIONS * 620
    );
    expect(ceiling("cards", 10)).toBeLessThan(ceiling("cards", 30));
    expect(ceiling("test", 5)).toBeLessThan(ceiling("test", 20));
  });

  it("leaves the notes of a long conversation room to finish", () => {
    const p = plan({
      job: "summary",
      turns: [{ role: "user", text: "What is osmosis?" }],
    });
    expect(p.maxTokens).toBeGreaterThanOrEqual(2_000);
  });

  it("is the same for an ordinary answer and a careful one", () => {
    expect(MODES.careful.maxTokens).toBe(MODES.quick.maxTokens);
  });
});

describe("material that is too long, or broken", () => {
  it("is cut to a size in tokens, whatever it is written in", () => {
    for (const passage of [
      "The membrane is selectively permeable. ",
      "细胞膜具有选择透过性，由磷脂双分子层构成。",
      "\\int_0^{\\pi} x\\sin x\\,dx = \\pi. ",
    ]) {
      const p = plan({
        job: "cards",
        className: "Biology",
        count: 10,
        material: passage.repeat(20_000),
      });
      const sent = estimateTokens(prompt(p));
      expect(sent).toBeLessThan(33_000);
      expect(sent).toBeGreaterThan(28_000);
    }
  });

  it("estimates a plan's size from its instructions, text and images", () => {
    const p = plan({
      job: "chat",
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: "What is on this page?" },
            { type: "image", dataUrl: "data:image/png;base64,AAAA" },
          ],
        },
      ],
    });
    const words =
      estimateTokens(p.system) + estimateTokens("What is on this page?");
    expect(promptEstimate(p)).toBeGreaterThan(words + 1_000);
    expect(promptEstimate(p)).toBeLessThan(words + 5_000);
  });
});

describe("naming and summarising", () => {
  it("names a conversation from the start of its first exchange", () => {
    const p = plan({
      job: "title",
      question: "Why is quicksort fast?",
      answer: "x".repeat(20_000),
    });
    expect(p).toMatchObject({
      model: MODEL.small,
      stream: false,
      noThinking: true,
    });
    expect(p.maxTokens).toBeLessThanOrEqual(100);
    // A title needs the gist, not the whole answer.
    expect(prompt(p).length).toBeLessThan(2_000);
  });

  it("folds new turns into the notes so far", () => {
    const fresh = plan({
      job: "summary",
      turns: [
        { role: "user", text: "What is osmosis?" },
        { role: "assistant", text: "Water moving toward more solute." },
      ],
    });
    expect(prompt(fresh)).toContain(
      "Student: What is osmosis?\n\nTutor: Water moving toward more solute."
    );
    expect(prompt(fresh)).not.toContain("<notes_so_far>");

    const again = plan({
      job: "summary",
      prior: "Working on: membranes.",
      turns: [{ role: "user", text: "And diffusion?" }],
    });
    expect(prompt(again)).toContain(
      "<notes_so_far>\nWorking on: membranes.\n</notes_so_far>"
    );
    expect(again.system).toContain("Established:");
    expect(again).toMatchObject({ stream: false, noThinking: true });
  });
});
