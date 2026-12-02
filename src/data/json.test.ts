import { describe, expect, it } from "vitest";
import { cardsFromReply, parseModelJson } from "./json";

interface Cards {
  cards: { front: string; back: string }[];
}

const card = (front: string, back: string) => ({ front, back });

describe("parseModelJson", () => {
  it("reads plain JSON", () => {
    expect(
      parseModelJson<Cards>('{"cards":[{"front":"a","back":"b"}]}')
    ).toEqual({ cards: [card("a", "b")] });
    expect(parseModelJson("[1,2,3]")).toEqual([1, 2, 3]);
  });

  it("ignores a code fence, a preamble and a trailing comma", () => {
    expect(
      parseModelJson<Cards>(
        '```json\n{"cards":[{"front":"a","back":"b"}]}\n```'
      )
    ).toEqual({ cards: [card("a", "b")] });
    expect(
      parseModelJson<Cards>(
        'Here you go:\n{"cards":[{"front":"a","back":"b"},]}'
      )
    ).toEqual({ cards: [card("a", "b")] });
  });

  it("keeps the complete items of a reply that was cut off", () => {
    const cut =
      '{"cards":[{"front":"a","back":"b"},{"front":"c","back":"d"},{"front":"unfin';
    expect(parseModelJson<Cards>(cut)).toEqual({
      cards: [card("a", "b"), card("c", "d")],
    });
  });

  it("steps back past a brace inside the unfinished item", () => {
    const cut =
      '{"cards":[{"front":"a","back":"b"},{"front":"x","back":"\\\\frac{1}{2';
    expect(parseModelJson<Cards>(cut)).toEqual({ cards: [card("a", "b")] });
  });

  it("keeps whole questions when a test is cut off mid-question", () => {
    const cut =
      '{"questions":[{"type":"multiple-choice","question":"q","options":["a","b","c","d"],"correctAnswer":1,"explanation":"e","points":2},{"type":"true-false","question":"t","options":["True","Fal';
    const parsed = parseModelJson<{ questions: { question: string }[] }>(cut);
    expect(parsed?.questions.map((q) => q.question)).toEqual(["q"]);
  });

  it("gives up on text with nothing usable in it", () => {
    expect(parseModelJson("")).toBeNull();
    expect(parseModelJson("no json here")).toBeNull();
    expect(parseModelJson('{"cards":[{"front":"never fin')).toBeNull();
  });
});

describe("cardsFromReply", () => {
  it("reads the cards and numbers them in order", () => {
    expect(
      cardsFromReply(
        '{"cards":[{"front":"What is osmosis?","back":"Water moving across a membrane.","category":"Transport"},{"front":"Define ATP.","back":"The energy currency of the cell.","category":"Energy"}]}'
      )
    ).toEqual([
      {
        id: 1,
        front: "What is osmosis?",
        back: "Water moving across a membrane.",
        category: "Transport",
      },
      {
        id: 2,
        front: "Define ATP.",
        back: "The energy currency of the cell.",
        category: "Energy",
      },
    ]);
  });

  it("drops a card missing either side, and numbers the rest without gaps", () => {
    const cards = cardsFromReply(
      '{"cards":[{"front":"Only a question"},{"front":"  ","back":"Only an answer"},{"front":"Whole","back":"Card"},null,"text",{"front":"Second whole","back":"Card"}]}'
    );
    expect(cards.map((c) => [c.id, c.front])).toEqual([
      [1, "Whole"],
      [2, "Second whole"],
    ]);
  });

  it("trims what it keeps and leaves a missing topic empty", () => {
    expect(
      cardsFromReply('{"cards":[{"front":"  Q  ","back":"  A  "}]}')
    ).toEqual([{ id: 1, front: "Q", back: "A", category: null }]);
    expect(
      cardsFromReply(
        '{"cards":[{"front":"Q","back":"A","category":"  Sorting "}]}'
      )[0]!.category
    ).toBe("Sorting");
  });

  it("stops at the limit it is given", () => {
    const reply = JSON.stringify({
      cards: Array.from({ length: 12 }, (_, i) => ({
        front: `Q${i}`,
        back: `A${i}`,
      })),
    });
    expect(cardsFromReply(reply)).toHaveLength(12);
    const capped = cardsFromReply(reply, 8);
    expect(capped).toHaveLength(8);
    expect(capped.at(-1)).toMatchObject({ id: 8, front: "Q7" });
  });

  // An incomplete card must not use up a place in the limit.
  it("counts only kept cards toward the limit", () => {
    const reply =
      '{"cards":[{"front":"no back"},{"front":"Q1","back":"A1"},{"front":"Q2","back":"A2"},{"front":"Q3","back":"A3"}]}';
    expect(cardsFromReply(reply, 2).map((c) => c.front)).toEqual(["Q1", "Q2"]);
  });

  it("keeps the whole cards from a reply that was cut off", () => {
    const cut =
      '{"cards":[{"front":"Q1","back":"A1","category":"T"},{"front":"Q2","back":"A2","category":"T"},{"front":"Q3","back":"unfinis';
    expect(cardsFromReply(cut).map((c) => c.front)).toEqual(["Q1", "Q2"]);
  });

  it("is empty for an empty list, another shape, or no JSON at all", () => {
    expect(cardsFromReply('{"cards":[]}')).toEqual([]);
    expect(cardsFromReply('{"questions":[{"front":"Q","back":"A"}]}')).toEqual(
      []
    );
    expect(cardsFromReply('{"cards":"none"}')).toEqual([]);
    expect(cardsFromReply("I couldn't find anything to add.")).toEqual([]);
    expect(cardsFromReply("")).toEqual([]);
  });
});
