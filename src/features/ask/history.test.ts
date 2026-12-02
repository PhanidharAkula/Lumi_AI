import { describe, expect, it, vi } from "vitest";

// The formatter lives beside the code that talks to the server, which opens
// a session store when it loads. Nothing here uses it.
vi.mock("@shared/lib/supabaseClient", () => ({ supabase: {} }));

import { formatUserTurn, type ContentPart } from "@shared/services/aiService";
import { estimateTokens } from "@shared/lib/tokenEstimate";
import {
  COMPACT_AT,
  HISTORY_CEILING,
  IMAGE_COUNT,
  IMAGE_ROOM,
  KEEP_RECENT,
  MIN_FOLD,
  PINNED_MAX,
  answeredTurns,
  buildHistory,
  dialogue,
  estimatedPrompt,
  foldPoint,
  needsReading,
  picturesNote,
  pinnedMaterial,
  restoreMaterial,
  storedFiles,
  taggedOf,
  turnTokens,
  type Turn,
} from "./history";

let seq = 0;
const ask = (content: string, extra: Partial<Turn> = {}): Turn => ({
  id: `u${++seq}`,
  type: "user",
  content,
  ...extra,
});
const answer = (content: string, extra: Partial<Turn> = {}): Turn => ({
  id: `a${++seq}`,
  type: "assistant",
  content,
  ...extra,
});
/** About `tokens` tokens of text, as the app estimates them. */
const words = (tokens: number) =>
  "word ".repeat(
    Math.ceil(tokens / (estimateTokens("word ".repeat(100)) / 100))
  );
const image = (bytes: number): ContentPart => ({
  type: "image",
  dataUrl: `data:image/png;base64,${"A".repeat(bytes)}`,
});

describe("turnTokens", () => {
  it("counts what was said, the material and uploaded text", () => {
    const plain = turnTokens(ask("Why?"));
    const loaded = turnTokens(
      ask("Why?", {
        contextContent: "x".repeat(3200),
        files: [{ name: "a.txt", text: "y".repeat(3200) }, { name: "b.png" }],
      })
    );
    expect(loaded - plain).toBe(
      estimateTokens("x".repeat(3200)) + estimateTokens("y".repeat(3200))
    );
  });

  it("counts nothing for an error, which is never sent", () => {
    expect(turnTokens({ id: "e", type: "error", content: "It failed." })).toBe(
      0
    );
  });
});

describe("foldPoint", () => {
  const long = Array.from({ length: 20 }, (_, i) =>
    i % 2 ? answer(words(1000)) : ask(words(1000))
  );

  it("leaves a conversation alone until a request passes the limit", () => {
    expect(foldPoint(long, 0, COMPACT_AT)).toBe(0);
    expect(foldPoint(long, 4, COMPACT_AT - 1)).toBe(4);
  });

  it("keeps the newest turns word for word and folds the rest", () => {
    const at = foldPoint(long, 0, COMPACT_AT + 1);
    expect(at).toBeGreaterThan(0);
    // The first turn kept is a question, with its reply after it.
    expect(long[at]!.type).toBe("user");
    const kept = long.slice(at).reduce((sum, m) => sum + turnTokens(m), 0);
    // Everything after that question fits; the question is kept as well
    // only so that its reply does not stand alone.
    expect(kept - turnTokens(long[at]!)).toBeLessThanOrEqual(KEEP_RECENT);
    // One more turn would not have fitted.
    expect(kept + turnTokens(long[at - 1]!)).toBeGreaterThan(KEEP_RECENT);
  });

  it("never leaves a reply as the first turn kept", () => {
    // A question that carries class material is too large to be among the
    // newest turns; its reply is not. The boundary used to fall between
    // them: the question went into the notes, and the reply went out with
    // nothing before it and was dropped, since a request cannot begin with
    // one. Lumi no longer had the long answer it had just given.
    const thread = [
      ask(words(3_000)),
      answer(words(3_000)),
      ask("Explain chapter 5", { contextContent: words(15_000) }),
      answer(words(4_000)),
      ask("And the second point?"),
      answer(words(2_000)),
    ];
    const at = foldPoint(thread, 0, 40_000);
    expect(at).toBe(2);
    expect(thread[at]!.type).toBe("user");

    // Whatever the sizes, and wherever the boundary already stands.
    for (let size = 500; size <= 6_000; size += 500) {
      const mixed = Array.from({ length: 24 }, (_, i) =>
        i % 2 ? answer(words(size)) : ask(words(size / 5))
      );
      for (const from of [0, 2, 6]) {
        const to = foldPoint(mixed, from, 60_000);
        if (to > from) expect(mixed[to]!.type).toBe("user");
      }
    }
  });

  it("stays where it is when stepping back to the question leaves nothing to fold", () => {
    const thread = [
      ask("Explain chapter 5", { contextContent: words(15_000) }),
      answer(words(6_000)),
      ask("And the second point?"),
      answer(words(3_000)),
    ];
    expect(foldPoint(thread, 0, 40_000)).toBe(0);
  });

  it("always keeps the last two turns, however large they are", () => {
    const huge = [
      ask(words(3_000)),
      answer(words(3_000)),
      ask("Second", { contextContent: words(20_000) }),
      answer(words(9_000)),
    ];
    expect(foldPoint(huge, 0, 40_000)).toBe(2);
  });

  it("does not fold for the sake of a few words", () => {
    // Folding rewrites the start of the conversation, which the next question
    // then pays full price to read. Two short turns are not worth that.
    const short = [
      ask("First"),
      answer("One"),
      ask("Second", { contextContent: words(20_000) }),
      answer(words(9_000)),
    ];
    expect(foldPoint(short, 0, 40_000)).toBe(0);
  });

  it("counts only what was said as removed, since material is kept whole", () => {
    // The first turn is nearly all attached notes. Folding it would remove
    // almost nothing from the request, because the notes are still sent.
    const thread = [
      ask("What is this about?", { contextContent: words(15_000) }),
      answer("Membranes."),
      ask(words(4_000)),
      answer(words(4_000)),
    ];
    expect(foldPoint(thread, 0, 30_000)).toBe(0);
  });

  it("folds a long conversation in large steps, not at every question", () => {
    // Material that fills most of a request on its own: the request is over
    // the limit from the first question, and stays over it after a fold.
    const thread: Turn[] = [
      ask("Start", { contextContent: words(22_000) }),
      answer(words(200)),
    ];
    let folded = 0;
    const folds: number[] = [];
    for (let turn = 0; turn < 90; turn++) {
      thread.push(ask(words(60)), answer(words(240)));
      const next = foldPoint(thread, folded, 30_000);
      if (next !== folded) {
        folds.push(turn);
        // Every fold removes a worthwhile amount.
        const removed = thread
          .slice(folded, next)
          .reduce((sum, m) => sum + estimateTokens(m.content), 0);
        expect(removed).toBeGreaterThanOrEqual(MIN_FOLD);
        folded = next;
      }
    }
    // Ninety questions, a handful of folds: the cache holds in between.
    expect(folds.length).toBeGreaterThan(1);
    expect(folds.length).toBeLessThan(8);
  });

  it("never moves the boundary back", () => {
    expect(foldPoint(long, 18, 40_000)).toBe(18);
    expect(foldPoint(long, 99, 40_000)).toBe(long.length);
  });
});

describe("estimatedPrompt", () => {
  it("adds up the notes and the turns still being sent", () => {
    const thread = [ask(words(100)), answer(words(200)), ask(words(300))];
    const all = estimatedPrompt(thread, 0, "");
    const tail = estimatedPrompt(thread, 2, "x".repeat(320));
    expect(all).toBeGreaterThan(590);
    expect(all).toBeLessThan(620);
    expect(tail).toBe(turnTokens(thread[2]!) + estimateTokens("x".repeat(320)));
  });
});

describe("answeredTurns", () => {
  it("marks a student's turn that got a reply before their next one", () => {
    expect(
      answeredTurns([
        ask("One?"),
        answer("Yes."),
        ask("Two?"),
        { id: "e", type: "error", content: "Couldn't reach Lumi." },
        ask("Three?"),
        answer("   "),
        answer("Stre", { isStreaming: true }),
        ask("Four?"),
        answer("Four."),
      ])
    ).toEqual([true, false, false, false, false, false, false, true, false]);
  });

  it("gives one reply to one question: the latest", () => {
    // Two questions in a row, then a reply: it is the second it answers.
    expect(answeredTurns([ask("A?"), ask("B?"), answer("B.")])).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("is all false for an empty or unanswered run", () => {
    expect(answeredTurns([])).toEqual([]);
    expect(answeredTurns([ask("Anyone?")])).toEqual([false]);
  });
});

describe("dialogue", () => {
  it("leaves out a question that got no answer, so the notes cannot bring it back", () => {
    expect(
      dialogue([
        ask("What is osmosis?"),
        answer("Water moving toward more solute."),
        ask("Translate that into Telugu"),
        { id: "e", type: "error", content: "Couldn't reach Lumi." },
        ask("And diffusion?"),
        answer("Particles spreading out."),
      ])
    ).toEqual([
      { role: "user", content: "What is osmosis?" },
      { role: "assistant", content: "Water moving toward more solute." },
      { role: "user", content: "And diffusion?" },
      { role: "assistant", content: "Particles spreading out." },
    ]);
  });

  it("keeps a question whose reply comes after the part being written up", () => {
    // The notes are written for a run of turns. A question at the end of
    // the run was answered if its reply is the next turn of the thread,
    // whether or not that reply is in the run.
    const thread = [
      ask("What is osmosis?"),
      answer("Water moving toward more solute."),
      ask("And diffusion?"),
      answer("Particles spreading out."),
      ask("Which is faster?"),
      { id: "e", type: "error", content: "Couldn't reach Lumi." },
    ];
    expect(dialogue(thread, 0, 3)).toEqual([
      { role: "user", content: "What is osmosis?" },
      { role: "assistant", content: "Water moving toward more solute." },
      { role: "user", content: "And diffusion?" },
    ]);
    // From a point on, and never past the end.
    expect(dialogue(thread, 3, 99)).toEqual([
      { role: "assistant", content: "Particles spreading out." },
    ]);
    expect(dialogue(thread, 4)).toEqual([]);
  });

  it("is what was said, without the material, errors or blanks", () => {
    expect(
      dialogue([
        ask("  What is osmosis? ", { contextContent: "a whole chapter" }),
        answer("Water moving toward more solute."),
        { id: "e", type: "error", content: "Lumi is busy." },
        ask("   "),
        answer("half an ans", { isStreaming: true }),
      ])
    ).toEqual([
      { role: "user", content: "What is osmosis?" },
      { role: "assistant", content: "Water moving toward more solute." },
    ]);
  });
});

describe("pinnedMaterial", () => {
  it("keeps the material of folded turns word for word, in order", () => {
    const text = pinnedMaterial([
      ask("One", { contextContent: "=== a.md ===\nAlpha" }),
      answer("..."),
      ask("Two", { files: [{ name: "b.txt", text: "Beta" }] }),
    ]);
    expect(text).toBe(
      "<study_material>\n=== a.md ===\nAlpha\n</study_material>\n\n" +
        '<uploaded_document name="b.txt">\nBeta\n</uploaded_document>'
    );
  });

  it("sends the same material once, however many turns attached it", () => {
    const notes = "=== a.md ===\nAlpha";
    const text = pinnedMaterial([
      ask("One", { contextContent: notes }),
      ask("Two", { contextContent: notes }),
    ]);
    expect(text.match(/<study_material>/g)).toHaveLength(1);
  });

  it("is empty when the folded turns carried nothing", () => {
    expect(pinnedMaterial([ask("Hi"), answer("Hello")])).toBe("");
  });

  it("keeps the newest material when there is too much", () => {
    const text = pinnedMaterial([
      ask("Old", { contextContent: `OLD ${words(PINNED_MAX - 1_000)}` }),
      ask("New", { contextContent: `NEW ${words(3_000)}` }),
    ]);
    expect(text).toContain("NEW ");
    expect(text).not.toContain("OLD ");
    expect(estimateTokens(text)).toBeLessThanOrEqual(PINNED_MAX);
  });

  it("never drops the newest material, even when it alone is over the limit", () => {
    // A full request's worth of class material plus its tags is a little
    // over any round number. Losing it at the first fold would leave Lumi
    // answering a long conversation about notes it can no longer see.
    const full = `=== chapter.pdf ===\n${words(PINNED_MAX + 2_000).trim()}`;
    const text = pinnedMaterial([
      ask("Older", { contextContent: "=== old.md ===\nOlder notes." }),
      ask("Newest", { contextContent: full }),
      answer("..."),
    ]);
    expect(text).toContain(full);
    expect(text).not.toContain("Older notes.");
  });
});

describe("buildHistory", () => {
  const notes = "=== Lecture 4.md ===\nThe pump moves 3 Na+ out and 2 K+ in.";
  const thread = (): Turn[] => [
    ask("Why 3 out and 2 in?", { contextContent: notes }),
    answer("One net positive charge leaves each cycle."),
    ask("Is that why it is electrogenic?"),
    answer("Yes."),
  ];

  it("replays each turn exactly as it was first sent", () => {
    const prior = thread();
    const { history, lead } = buildHistory({ prior, folded: 0, notes: "" });
    expect(lead).toBe("");
    expect(history).toEqual([
      // The same call the turn went out with: the cache reads it back only
      // if not one character differs.
      { role: "user", content: formatUserTurn("Why 3 out and 2 in?", notes) },
      {
        role: "assistant",
        content: "One net positive charge leaves each cycle.",
      },
      { role: "user", content: "Is that why it is electrogenic?" },
      { role: "assistant", content: "Yes." },
    ]);
  });

  it("gives the same bytes every time for the same conversation", () => {
    const first = buildHistory({ prior: thread(), folded: 2, notes: "Notes." });
    const again = buildHistory({ prior: thread(), folded: 2, notes: "Notes." });
    expect(JSON.stringify(again)).toBe(JSON.stringify(first));
  });

  it("leaves out errors, blanks and a reply still arriving", () => {
    const { history } = buildHistory({
      prior: [
        ask("Why?"),
        answer("Because."),
        { id: "e", type: "error", content: "Lumi is busy." },
        answer("  "),
        answer("Becau", { isStreaming: true }),
      ],
      folded: 0,
      notes: "",
    });
    expect(history).toEqual([
      { role: "user", content: "Why?" },
      { role: "assistant", content: "Because." },
    ]);
  });

  it("does not ask again a question that got no answer", () => {
    // As it happened: two questions could not reach Lumi, and the next one
    // went out with both in front of it. The one reply answered all three.
    const unreachable = {
      type: "error",
      content:
        "Couldn't reach Lumi. Please check your connection and try again.",
    };
    const { history } = buildHistory({
      prior: [
        ask("who are you?"),
        answer("I'm Lumi, a study partner inside the Lumi app."),
        ask("can you translate this in Telugu language"),
        { id: "e1", ...unreachable },
        ask("do you know any other languages"),
        { id: "e2", ...unreachable },
      ],
      folded: 0,
      notes: "",
    });
    expect(history).toEqual([
      { role: "user", content: "who are you?" },
      {
        role: "assistant",
        content: "I'm Lumi, a study partner inside the Lumi app.",
      },
    ]);
  });

  it("leaves out a question whose reply was stopped before a word of it", () => {
    // Stopped at once: the empty reply is dropped from the thread, and the
    // question stands alone.
    const { history } = buildHistory({
      prior: [
        ask("First?"),
        answer("Yes."),
        ask("No, wait"),
        ask("Second?"),
        answer("Also yes."),
      ],
      folded: 0,
      notes: "",
    });
    expect(history.map((m) => m.content)).toEqual([
      "First?",
      "Yes.",
      "Second?",
      "Also yes.",
    ]);
  });

  it("counts a reply that was cut off part-way as an answer", () => {
    const { history } = buildHistory({
      prior: [
        ask("Explain osmosis"),
        answer("Osmosis is the movement of"),
        { id: "e", type: "error", content: "Lumi's reply was cut off." },
      ],
      folded: 0,
      notes: "",
    });
    expect(history).toEqual([
      { role: "user", content: "Explain osmosis" },
      { role: "assistant", content: "Osmosis is the movement of" },
    ]);
  });

  it("still sends what an unanswered question carried, without its words", () => {
    // Its class material and what was uploaded with it belong to that one
    // message: the composer lets go of both once a question is sent, so
    // they are nowhere else, and the next question may be about them.
    const upload = { name: "problem-set.txt", text: "Question 4: find x." };
    const { history } = buildHistory({
      prior: [
        ask("Why 3 out?"),
        answer("One net charge leaves."),
        ask("Solve number 4", {
          contextContent: "Chapter 5 notes",
          files: [upload],
        }),
        { id: "e", type: "error", content: "Couldn't reach Lumi." },
      ],
      folded: 0,
      notes: "",
    });
    expect(history).toEqual([
      { role: "user", content: "Why 3 out?" },
      { role: "assistant", content: "One net charge leaves." },
      {
        role: "user",
        content: formatUserTurn("", "Chapter 5 notes", [upload]),
      },
    ]);
    expect(String(history[2]!.content)).not.toContain("Solve number 4");
    expect(String(history[2]!.content)).toContain("Chapter 5 notes");
    expect(String(history[2]!.content)).toContain("Question 4: find x.");
  });

  it("still sends the pictures of an unanswered question, on their own", () => {
    const prior = [ask("What is in this photo?")];
    const photo = image(800);
    const { history } = buildHistory({
      prior,
      folded: 0,
      notes: "",
      imagesOf: (id) => (id === prior[0]!.id ? [photo] : undefined),
    });
    expect(history).toEqual([{ role: "user", content: [photo] }]);
  });

  it("stands the folded turns' material and notes in front of the first turn still sent", () => {
    const { history, lead } = buildHistory({
      prior: thread(),
      folded: 2,
      notes: "Working on: the sodium-potassium pump.",
    });
    expect(lead).toBe("");
    expect(history).toHaveLength(2);
    expect(history[0]!.content).toBe(
      `<study_material>\n${notes}\n</study_material>\n\n` +
        "<conversation_notes>\nWorking on: the sodium-potassium pump.\n</conversation_notes>\n\n" +
        "Is that why it is electrogenic?"
    );
  });

  it("reads a boundary that stands on a reply as standing on its question", () => {
    // A conversation folded before a question was kept with its reply. The
    // reply went out first, which a request cannot begin with, so it was
    // dropped on the way.
    const { history, lead } = buildHistory({
      prior: thread(),
      folded: 3,
      notes: "Working on: the sodium-potassium pump.",
    });
    expect(lead).toBe("");
    expect(history.map((m) => m.role)).toEqual(["user", "assistant"]);
    expect(history[0]!.content).toBe(
      `<study_material>\n${notes}\n</study_material>\n\n` +
        "<conversation_notes>\nWorking on: the sodium-potassium pump.\n</conversation_notes>\n\n" +
        "Is that why it is electrogenic?"
    );
    expect(history[1]!.content).toBe("Yes.");
    // The same as a boundary on the question itself.
    expect(JSON.stringify(history)).toBe(
      JSON.stringify(
        buildHistory({
          prior: thread(),
          folded: 2,
          notes: "Working on: the sodium-potassium pump.",
        }).history
      )
    );
  });

  it("knows a question was answered when the boundary is in front of it", () => {
    // Answered or not is read from everything that came before, not only
    // from the turns still sent.
    const prior = [
      ask("One?"),
      answer("Yes."),
      ask("Two?"),
      { id: "e", type: "error", content: "Couldn't reach Lumi." },
      ask("Three?"),
      answer("Three."),
    ];
    const { history } = buildHistory({ prior, folded: 2, notes: "" });
    expect(history.map((m) => m.content)).toEqual(["Three?", "Three."]);
  });

  it("hands the lead back when no earlier turn is left to carry it", () => {
    const prior = thread();
    const { history, lead } = buildHistory({
      prior,
      folded: prior.length,
      notes: "Working on: the pump.",
    });
    expect(history).toEqual([]);
    expect(lead).toContain("<study_material>");
    expect(lead).toContain("<conversation_notes>\nWorking on: the pump.");
  });

  it("sends a turn's images again with it, text first", () => {
    const prior = thread();
    const pages = [image(1000), image(2000)];
    const { history } = buildHistory({
      prior,
      folded: 0,
      notes: "",
      imagesOf: (id) => (id === prior[0]!.id ? pages : undefined),
    });
    expect(history[0]!.content).toEqual([
      { type: "text", text: formatUserTurn("Why 3 out and 2 in?", notes) },
      ...pages,
    ]);
    // A turn with no images stays a plain string.
    expect(history[2]!.content).toBe("Is that why it is electrogenic?");
  });

  it("puts the lead inside the text of a turn that has images", () => {
    const prior = thread();
    const { history } = buildHistory({
      prior,
      folded: 2,
      notes: "Notes.",
      imagesOf: (id) => (id === prior[2]!.id ? [image(500)] : undefined),
    });
    const [text, picture] = history[0]!.content as ContentPart[];
    expect(text).toMatchObject({ type: "text" });
    expect((text as { text: string }).text).toMatch(
      /^<study_material>[\s\S]*<conversation_notes>\nNotes\.\n<\/conversation_notes>\n\nIs that why/
    );
    expect(picture!.type).toBe("image");
  });

  it("sends earlier images only while they fit in one request, newest first", () => {
    const prior = [
      ask("First photo"),
      answer("Seen."),
      ask("Second photo"),
      answer("Seen."),
    ];
    const big = Math.floor(IMAGE_ROOM * 0.6);
    const { history } = buildHistory({
      prior,
      folded: 0,
      notes: "",
      imagesOf: () => [image(big)],
    });
    // Two of them would be over the limit: the newer one goes, the older
    // turn is sent as text only.
    expect(history[0]!.content).toBe("First photo");
    expect(Array.isArray(history[2]!.content)).toBe(true);

    // And none at all when this turn's own images already fill the request.
    const full = buildHistory({
      prior,
      folded: 0,
      notes: "",
      imagesOf: () => [image(big)],
      imageBytes: IMAGE_ROOM,
    });
    expect(full.history.every((m) => typeof m.content === "string")).toBe(true);
  });

  it("sends earlier images only while the request has slots for them", () => {
    // Five photos with each of five questions is more than one request may
    // carry. Sent whole, the server would refuse the conversation outright.
    const prior = Array.from({ length: 10 }, (_, i) =>
      i % 2 ? answer("Seen.") : ask(`Photos ${i / 2}`)
    );
    const five = Array.from({ length: 5 }, () => image(1000));
    const { history } = buildHistory({
      prior,
      folded: 0,
      notes: "",
      imagesOf: () => five,
      imageCount: 5,
    });
    const sent = history.reduce(
      (sum, m) =>
        sum +
        (Array.isArray(m.content)
          ? m.content.filter((part) => part.type === "image").length
          : 0),
      0
    );
    expect(sent + 5).toBeLessThanOrEqual(IMAGE_COUNT);
    // The newest turns keep theirs; the oldest goes as text only.
    expect(history[0]!.content).toBe("Photos 0");
    expect(Array.isArray(history.at(-2)!.content)).toBe(true);
  });

  it("never sends more than the ceiling, dropping the oldest turns first", () => {
    const prior = Array.from({ length: 40 }, (_, i) =>
      i % 2 ? answer(words(2500)) : ask(`Question ${i} ${words(2500)}`)
    );
    const { history } = buildHistory({ prior, folded: 0, notes: "" });
    const tokens = history.reduce(
      (sum, m) => sum + estimateTokens(m.content as string),
      0
    );
    expect(tokens).toBeLessThanOrEqual(HISTORY_CEILING);
    expect(history.length).toBeLessThan(prior.length);
    expect(history.at(-1)!.content).toBe(prior.at(-1)!.content.trim());
  });
});

describe("what is saved of a turn's files", () => {
  const photo = {
    file: { lastModified: 1 },
    name: "board.jpg",
    size: 2_400_000,
    type: "image/jpeg",
    base64: `data:image/jpeg;base64,${"A".repeat(50_000)}`,
  };
  const scan = {
    name: "chapter.pdf",
    size: 900_000,
    type: "application/pdf",
    text: "The pump moves 3 Na+ out.",
    images: [{ type: "image/jpeg", base64: "B".repeat(50_000) }],
  };

  it("keeps what shows the file and its text, and none of the image data", () => {
    const kept = storedFiles([photo, scan]);
    expect(kept).toEqual([
      { name: "board.jpg", size: 2_400_000, type: "image/jpeg" },
      {
        name: "chapter.pdf",
        size: 900_000,
        type: "application/pdf",
        text: "The pump moves 3 Na+ out.",
      },
    ]);
    // A row that held 100 kB of image text for these two now holds a line.
    expect(JSON.stringify(kept).length).toBeLessThan(300);
  });

  it("can leave the text out too, for the small copy kept in the browser", () => {
    expect(storedFiles([scan], false)).toEqual([
      { name: "chapter.pdf", size: 900_000, type: "application/pdf" },
    ]);
  });

  it("is an empty list for anything that is not a list of files", () => {
    expect(storedFiles(undefined)).toEqual([]);
    expect(storedFiles("files")).toEqual([]);
    expect(storedFiles([null, "x"])).toEqual([]);
  });
});

describe("restoring a thread's material after a reload", () => {
  const notes = "=== Lecture 4.md ===\nThe pump moves 3 Na+ out and 2 K+ in.";
  const saved: Turn[] = [
    ask("Why 3 out and 2 in?", { contextContent: notes }),
    answer("One net positive charge leaves each cycle."),
    ask("And this chapter?", {
      files: [{ name: "chapter.pdf", text: "Chapter text." }],
    }),
    answer("It agrees."),
  ];
  // The browser's quick copy: the same thread without the material.
  const quick = (): Turn[] => [
    ask("Why 3 out and 2 in?", { contextContent: "" }),
    answer("One net positive charge leaves each cycle."),
    ask("And this chapter?", { files: [{ name: "chapter.pdf" }] }),
    answer("It agrees."),
  ];

  it("gives each turn back the notes and document text it was sent with", () => {
    const restored = restoreMaterial(quick(), saved);
    expect(restored[0]!.contextContent).toBe(notes);
    expect(restored[2]!.files).toEqual([
      { name: "chapter.pdf", text: "Chapter text." },
    ]);
    // So a follow-up question is sent with the notes again.
    const { history } = buildHistory({ prior: restored, folded: 0, notes: "" });
    expect(history[0]!.content).toBe(
      formatUserTurn("Why 3 out and 2 in?", notes)
    );
    expect(history[2]!.content).toContain("Chapter text.");
  });

  it("keeps the turns and their ids exactly as they were on screen", () => {
    const local = quick();
    const restored = restoreMaterial(local, saved);
    expect(restored.map((m) => m.id)).toEqual(local.map((m) => m.id));
    expect(restored.map((m) => m.content)).toEqual(local.map((m) => m.content));
  });

  it("leaves a newer turn that was not saved yet alone", () => {
    const local = [...quick(), ask("One more?", { contextContent: "" })];
    const restored = restoreMaterial(local, saved);
    expect(restored).toHaveLength(5);
    expect(restored[4]!.contextContent).toBe("");
    expect(restored[0]!.contextContent).toBe(notes);
  });

  it("stops at the first turn that differs, rather than guess", () => {
    const other: Turn[] = [
      ask("A different first question", { contextContent: "Other notes." }),
      answer("..."),
      ask("And this chapter?", {
        files: [{ name: "chapter.pdf", text: "Other text." }],
      }),
    ];
    const restored = restoreMaterial(quick(), other);
    expect(restored[0]!.contextContent).toBe("");
    expect(restored[2]!.files).toEqual([{ name: "chapter.pdf" }]);
  });

  it("does not overwrite material a turn still has", () => {
    const local = quick();
    local[0]!.contextContent = "Fresher notes.";
    expect(restoreMaterial(local, saved)[0]!.contextContent).toBe(
      "Fresher notes."
    );
  });
});

describe("a turn that is tried again", () => {
  const lecture = { id: "file-1", classId: "class-1" };
  const read = "Class: Cell Biology\n\n=== Lecture 1.txt ===\nThe pump.";

  it("knows its files from the lists it was sent with, or from their details", () => {
    expect(
      taggedOf({ selectedFiles: ["a", "b"], selectedClasses: ["c"] })
    ).toEqual({ files: ["a", "b"], classes: ["c"] });
    // Read back from a saved chat: the details only.
    expect(
      taggedOf({
        contextFiles: [lecture, { id: "file-2", classId: "class-1" }, {}],
      })
    ).toEqual({ files: ["file-1", "file-2"], classes: ["class-1"] });
    expect(taggedOf({})).toEqual({ files: [], classes: [] });
  });

  it("reuses what it read when all of it was read", () => {
    expect(
      needsReading({ contextFiles: [lecture], contextContent: read }, false)
    ).toBe(false);
    // Nothing was attached: nothing to read, now or then.
    expect(needsReading({ contextContent: "" }, false)).toBe(false);
    expect(needsReading({ unread: "all" }, false)).toBe(false);
  });

  it("reads again what could not be read the first time", () => {
    // As it happened: the connection was down, so neither the files nor
    // Lumi could be reached. Tried again, the question used to go out with
    // "[Could not fetch file]" where the notes should have been.
    expect(
      needsReading(
        {
          contextFiles: [lecture],
          contextContent:
            "=== Lecture 1.txt ===\n[Could not fetch file: HTTP 500]",
          unread: ["Lecture 1.txt"],
        },
        false
      )
    ).toBe(true);
    expect(
      needsReading(
        { contextFiles: [lecture], contextContent: "", unread: "all" },
        false
      )
    ).toBe(true);
    // Files were chosen and nothing of them is kept (an older saved turn).
    expect(needsReading({ contextFiles: [lecture] }, true)).toBe(true);
    expect(
      needsReading({ selectedFiles: ["file-1"], contextContent: "  " }, true)
    ).toBe(true);
  });

  it("reads again a turn whose pictures are no longer held", () => {
    const scanned = `=== scan.pdf ===\n${picturesNote(3, "scan.pdf")}`;
    const turn = { contextFiles: [lecture], contextContent: scanned };
    expect(needsReading(turn, false)).toBe(true);
    expect(needsReading(turn, true)).toBe(false);
    // Text only: there were never any pictures to hold.
    expect(
      needsReading({ contextFiles: [lecture], contextContent: read }, false)
    ).toBe(false);
  });
});
