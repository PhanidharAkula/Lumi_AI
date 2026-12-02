/**
 * Scripted stand-ins for card and test generation in the demo. They pace
 * themselves like the real thing so the progress states can be seen.
 */
import { supabase } from "@shared/lib/supabaseClient";
import { GenerationError } from "../errors";
import type {
  AnswerCardRequest,
  CardRequest,
  Grade,
  QuizRequest,
  WrittenAnswer,
} from "../generate";
import type { Card, QuizQuestion } from "../types";

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = window.setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      window.clearTimeout(t);
      reject(new GenerationError("cancelled", "Cancelled."));
    });
  });

// One card per row: question, answer, topic.
// prettier-ignore
const EXTRA: Record<string, [string, string, string][]> = {
  "Cell Biology": [
    ["Why does a plant cell not burst in a hypotonic solution?", "Its rigid cell wall pushes back as water enters. The cell becomes turgid instead of lysing.", "Transport"],
    ["What is the difference between a channel protein and a carrier protein?", "A channel is an open pore that lets specific molecules flow through. A carrier binds its molecule and changes shape to move it across.", "Transport"],
    ["How many ATP does oxidative phosphorylation yield per glucose, roughly?", "About 26 to 28 of the roughly 30 to 32 ATP made per glucose.", "Respiration"],
    ["What does the smooth ER do?", "It makes lipids, breaks down drugs and toxins, and stores calcium ions.", "Organelles"],
    ["Where does the citric acid cycle take place?", "In the mitochondrial matrix.", "Respiration"],
    ["What happens to pyruvate before it enters the citric acid cycle?", "It is converted to acetyl-CoA in the mitochondrial matrix, releasing one CO2 and making one NADH.", "Respiration"],
    ["How does fermentation keep glycolysis running without oxygen?", "It regenerates NAD+ by handing NADH's electrons to pyruvate or a product of it, making lactate or ethanol.", "Respiration"],
    ["What makes a membrane selectively permeable?", "Small nonpolar molecules cross the lipid bilayer freely. Ions and large polar molecules need a transport protein.", "Transport"],
    ["What does a peroxisome do?", "It breaks down fatty acids and neutralizes hydrogen peroxide with the enzyme catalase.", "Organelles"],
    ["Why are mitochondria thought to descend from free-living bacteria?", "They have their own circular DNA and ribosomes, a double membrane, and divide on their own. This is the endosymbiotic theory.", "Organelles"],
  ],
  Microeconomics: [
    ["What does a price floor above equilibrium cause?", "A surplus. At the higher price, quantity supplied exceeds quantity demanded.", "Welfare"],
    ["What is producer surplus?", "The gap between the price sellers receive and the lowest price they would accept: the area above the supply curve and below the price.", "Welfare"],
    ["How does a monopolist's output compare with the efficient level?", "It is lower. The monopolist restricts quantity to keep price above marginal cost, which creates deadweight loss.", "Firms"],
    ["What happens to total revenue when price rises along the inelastic part of demand?", "It rises. Quantity falls proportionally less than price increases.", "Elasticity"],
    ["What is a sunk cost?", "A cost already paid that can't be recovered, so it shouldn't affect the next decision.", "Foundations"],
    ["Who bears more of a tax, buyers or sellers?", "Whichever side is less elastic. The side that can't easily change its behavior absorbs more of the tax.", "Elasticity"],
    ["Why does marginal cost cross average total cost at its lowest point?", "A unit that costs less than the average pulls the average down, and one that costs more pulls it up. So the two meet where the average stops falling.", "Costs"],
    ["Accounting profit versus economic profit?", "Accounting profit subtracts only explicit costs. Economic profit also subtracts implicit costs, such as the salary the owner gave up.", "Costs"],
    ["What is a positive externality, and what does the market do with it?", "A benefit to people outside the transaction. The market produces too little of the good, because buyers don't count that benefit.", "Welfare"],
    ["What marks a Nash equilibrium?", "No player can do better by changing strategy alone, given what the others are doing.", "Firms"],
  ],
  "Data Structures": [
    ["What does a trie store efficiently?", "Strings by shared prefix. Looking up a word of length k takes O(k), regardless of how many words are stored.", "Trees"],
    ["When is an adjacency list better than an adjacency matrix?", "For sparse graphs. A list uses O(V + E) space, a matrix always uses O(V^2).", "Graphs"],
    ["What is the load factor of a hash table?", "The number of stored entries divided by the number of buckets. Tables resize when it gets too high.", "Hashing"],
    ["What is the height of a complete binary tree with n nodes?", "Floor of log2(n). That is why heap operations are O(log n).", "Trees"],
    ["Why is insertion sort good on nearly sorted input?", "It runs in O(n + d) where d is the number of inversions, so a nearly sorted array takes close to linear time.", "Sorting"],
    ["What are the two common ways to handle hash collisions?", "Chaining, where each bucket holds a list of entries, and open addressing, where a colliding key probes for another empty slot.", "Hashing"],
    ["Why can't a comparison sort beat O(n log n)?", "There are n! possible orderings and each comparison at best halves them, so it needs at least log2(n!) comparisons, which grows like n log n.", "Sorting"],
    ["Min-heap versus binary search tree?", "A heap only keeps each parent no larger than its children, so the minimum is on top. A BST keeps a full left-to-right order, so it can search for any key.", "Trees"],
    ["When would you pick a deque over a stack or a queue?", "When you need to add and remove at both ends in O(1), for example in a sliding window.", "Linear structures"],
    ["What does a union-find structure answer quickly?", "Whether two items are in the same set, and it merges sets. With path compression and union by rank, each operation is close to O(1).", "Graphs"],
  ],
};

export async function demoCards(req: CardRequest): Promise<Card[]> {
  const extra = EXTRA[req.className];
  req.onStage?.("reading");
  await wait(900, req.signal);
  if (!extra) {
    throw new GenerationError(
      "demo",
      "The demo can't write new cards. Sign in and Lumi will make them from your own notes."
    );
  }
  req.onStage?.("writing");
  const have = new Set(req.existing ?? []);
  const fresh = extra.filter(([front]) => !have.has(front));
  if (fresh.length === 0) {
    throw new GenerationError(
      "demo",
      "That's every sample card in the demo. Sign in to make cards from your own notes."
    );
  }
  const cards: Card[] = [];
  for (const [front, back, category] of fresh.slice(0, req.count)) {
    await wait(220, req.signal);
    cards.push({ id: cards.length + 1, front, back, category });
    req.onCount?.(cards.length);
  }
  return cards;
}

// Cards for the three sample answers, written from what each answer says.
// prettier-ignore
const FROM_ANSWERS: { about: RegExp; cards: [string, string, string][] }[] = [
  {
    about: /pump|na\+|sodium|potassium/i,
    cards: [
      ["What are the four steps of one sodium-potassium pump cycle?", "Three Na+ bind inside. ATP phosphorylates the pump, which changes shape and releases them outside. Two K+ bind outside. The phosphate leaves, the pump flips back and releases the K+ inside.", "Transport"],
      ["How does the pump's 3 Na+ out, 2 K+ in trade affect the membrane potential?", "Every cycle moves one net positive charge out of the cell, which adds a few millivolts directly to the negative membrane potential.", "Transport"],
      ["Where does most of the resting potential come from, if not from the sodium-potassium pump itself?", "From K+ leaking back out through channels. The pump's main job is to keep Na+ low and K+ high inside the cell, so that leak can go on.", "Transport"],
      ["What does the Na+ gradient made by the sodium-potassium pump power, besides nerve signals?", "Secondary active transport, such as glucose uptake in the gut.", "Transport"],
    ],
  },
  {
    about: /quicksort|pivot|n log n/i,
    cards: [
      ["Why does a random pivot give quicksort O(n log n) on average?", "Any pivot from the middle half of the array splits it no worse than 25/75, and a random pivot lands there half the time. The problem still shrinks by a constant factor, so the depth stays O(log n) with O(n) work per level.", "Sorting"],
      ["What has to go wrong for quicksort to take O(n^2)?", "The pivot has to be the smallest or largest element every time, so each partition removes only one element. A random pivot makes that vanishingly unlikely.", "Sorting"],
      ["What is quicksort's recurrence when the pivot lands at position k?", "T(n) = T(k) + T(n - k - 1) + (n - 1). Partitioning n elements costs n - 1 comparisons.", "Sorting"],
      ["About how many comparisons does randomized quicksort make on average?", "About 2n ln n, which is roughly 1.39 n log2 n.", "Sorting"],
    ],
  },
  {
    about: /elastic|revenue/i,
    cards: [
      ["Why does raising the price of an elastic good lower total revenue?", "Buyers leave faster than the price rises. Quantity falls by a larger percentage than the price went up, so price times quantity shrinks.", "Elasticity"],
      ["What happens to total revenue after a price rise when demand is unit elastic?", "Nothing. Quantity falls by exactly the same percentage as the price rose, so revenue is unchanged.", "Elasticity"],
      ["A cafe sells 100 coffees at $4 and raises the price 10%. What is its revenue if elasticity is 2?", "$352, down from $400. Quantity falls 20% to 80 cups, and 80 x $4.40 = $352.", "Elasticity"],
      ["What four things make demand for a good more elastic?", "Close substitutes, taking a large share of the buyer's budget, being a luxury, and time to adjust.", "Elasticity"],
    ],
  },
];

/** Cards from one of the demo's scripted answers. */
export async function demoAnswerCards(req: AnswerCardRequest): Promise<Card[]> {
  await wait(800, req.signal);
  const set = FROM_ANSWERS.find((s) =>
    s.about.test(`${req.question ?? ""} ${req.answer}`)
  );
  if (!set) {
    throw new GenerationError(
      "demo",
      "The demo can only make cards from its three sample answers. Sign in and Lumi will do it for any answer."
    );
  }
  const have = new Set(req.existing ?? []);
  const fresh = set.cards.filter(([front]) => !have.has(front));
  if (fresh.length === 0) {
    throw new GenerationError(
      "demo",
      "Lumi found nothing to add from that answer. Your cards already cover it."
    );
  }
  const cards: Card[] = [];
  for (const [front, back, category] of fresh) {
    await wait(260, req.signal);
    cards.push({ id: cards.length + 1, front, back, category });
    req.onCount?.(cards.length);
  }
  return cards;
}

/** Build a multiple-choice test out of the class's own sample cards. */
export async function demoQuiz(req: QuizRequest): Promise<QuizQuestion[]> {
  req.onStage?.("reading");
  await wait(800, req.signal);
  req.onStage?.("writing");
  await wait(1100, req.signal);

  let pool = req.cards ?? [];
  if (pool.length === 0) {
    const { data } = await supabase
      .from("flashcard_history")
      .select("cards")
      .order("created_at", { ascending: true });
    pool = ((data ?? []) as unknown as { cards: Card[] }[]).flatMap(
      (d) => d.cards
    );
  }
  if (pool.length < 4) {
    throw new GenerationError(
      "demo",
      "The demo builds tests from sample cards, and this class doesn't have enough for one."
    );
  }

  // Ask first about material the class has no cards for yet, as a real test
  // does. Asked straight off the class's own cards, every missed question
  // was a card already, and turning it into a card made a second copy.
  const have = new Set(pool.map((c) => c.front));
  const unseen = (EXTRA[req.className] ?? [])
    .filter(([front]) => !have.has(front))
    .map(([front, back]) => ({ front, back }));
  pool = [...unseen, ...pool];

  const picks = pool.slice(0, Math.min(req.count, pool.length));
  return picks.map((card, i): QuizQuestion => {
    if (i % 4 === 3) {
      return {
        id: i + 1,
        type: "short-answer",
        question: card.front,
        correctAnswer: card.back,
        explanation: card.back,
        points: 3,
      };
    }
    // Three wrong answers borrowed from other cards, right answer rotated in.
    const others = pool.filter((c) => c !== card);
    const distractors = [1, 2, 3].map(
      (k) => others[(i * 3 + k * 5) % others.length]!.back
    );
    const slot = i % 4;
    const options = [...distractors];
    options.splice(slot, 0, card.back);
    return {
      id: i + 1,
      type: "multiple-choice",
      question: card.front,
      options,
      correctAnswer: slot,
      explanation: card.back,
      points: 2,
    };
  });
}

/** Lenient keyword match: enough of the model answer's words must appear. */
export function demoGrades(items: WrittenAnswer[]): Record<number, Grade> {
  const words = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, " ")
        .split(/\s+/)
        .filter((w) => w.length > 3)
    );
  const out: Record<number, Grade> = {};
  for (const item of items) {
    const expected = words(item.expected);
    const given = words(item.answer);
    let hits = 0;
    for (const w of given) if (expected.has(w)) hits++;
    const correct = expected.size > 0 && hits / expected.size >= 0.3;
    out[item.id] = {
      correct,
      feedback: correct
        ? "That covers the key idea."
        : "The demo marks written answers by keyword only. Compare yours with the model answer.",
    };
  }
  return out;
}
