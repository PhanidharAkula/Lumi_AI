/**
 * The demo workspace: three small classes with real study content and review
 * history, generated relative to "now" so the demo always opens on a believable
 * day (some cards due, some fading, a streak in progress).
 */
import { DAY } from "../memory";

export const DEMO_USER = {
  id: "demo-user",
  email: "demo@studywithlumi.com",
  user_metadata: { full_name: "Sam" },
  app_metadata: {},
  aud: "authenticated",
  created_at: new Date(0).toISOString(),
};

type Mark = "fresh" | "fading" | "due" | "new";
type CardSeed = [front: string, back: string, topic: string, mark: Mark];

// prettier-ignore
const BIO: CardSeed[] = [
  ["What does the fluid mosaic model describe?", "The plasma membrane as a fluid phospholipid bilayer with proteins embedded in it, free to drift sideways within the layer.", "Membranes", "fresh"],
  ["Why do phospholipids form a bilayer in water?", "They are amphipathic: a hydrophilic phosphate head and two hydrophobic fatty acid tails. In water the tails turn inward, away from it.", "Membranes", "fresh"],
  ["What does cholesterol do in an animal cell membrane?", "It buffers fluidity. It restrains phospholipid movement when warm and stops them packing tightly when cold.", "Membranes", "fading"],
  ["How do passive and active transport differ?", "Passive transport moves a substance down its concentration gradient with no energy input. Active transport moves it against the gradient and costs energy, usually ATP.", "Transport", "fresh"],
  ["Define osmosis.", "The diffusion of water across a selectively permeable membrane, from lower solute concentration to higher solute concentration.", "Transport", "due"],
  ["What does the sodium-potassium pump move for each ATP?", "3 Na+ out of the cell and 2 K+ in. The uneven exchange helps maintain the membrane potential.", "Transport", "due"],
  ["What happens to an animal cell in a hypotonic solution?", "Water enters by osmosis. The cell swells and can burst (lysis).", "Transport", "fading"],
  ["What is facilitated diffusion?", "Passive movement of molecules down their gradient through a transport protein, either a channel or a carrier.", "Transport", "fresh"],
  ["Where does glycolysis happen, and what is its net ATP yield?", "In the cytosol. Net 2 ATP and 2 NADH per glucose.", "Respiration", "due"],
  ["What does the electron transport chain do?", "It passes electrons from NADH and FADH2 to oxygen through protein complexes, pumping H+ across the inner mitochondrial membrane to build a gradient.", "Respiration", "fading"],
  ["What is chemiosmosis?", "H+ flowing back down its gradient through ATP synthase, which drives the phosphorylation of ADP to ATP.", "Respiration", "due"],
  ["What is the final electron acceptor in aerobic respiration?", "Oxygen. It combines with electrons and H+ to form water.", "Respiration", "fresh"],
  ["What is the rough ER for?", "Ribosomes on its surface build proteins bound for secretion or for membranes. They are folded and modified in its lumen.", "Organelles", "fresh"],
  ["What does the Golgi apparatus do?", "It modifies, sorts and packages proteins and lipids from the ER into vesicles for delivery.", "Organelles", "new"],
  ["What are lysosomes?", "Membrane-bound sacs of hydrolytic enzymes that digest macromolecules, worn-out organelles and engulfed particles.", "Organelles", "new"],
  ["Endocytosis versus exocytosis?", "Endocytosis brings material in by pinching vesicles off the plasma membrane. Exocytosis releases material when vesicles fuse with it.", "Transport", "new"],
];

// prettier-ignore
const ECON: CardSeed[] = [
  ["State the law of demand.", "Other things equal, when the price of a good rises, the quantity demanded falls.", "Demand", "fresh"],
  ["How is price elasticity of demand calculated?", "Percentage change in quantity demanded divided by percentage change in price.", "Elasticity", "fresh"],
  ["When is demand elastic, and what does a price rise do to revenue?", "When elasticity is greater than 1 in absolute value. Quantity falls proportionally more than price rises, so total revenue falls.", "Elasticity", "fading"],
  ["What is opportunity cost?", "The value of the next best alternative you give up when you make a choice.", "Foundations", "fresh"],
  ["What is marginal cost?", "The additional cost of producing one more unit of output.", "Costs", "fresh"],
  ["What shifts a demand curve, as opposed to moving along it?", "Income, prices of related goods, tastes, expectations and the number of buyers. A change in the good's own price is a movement along the curve.", "Demand", "due"],
  ["What is consumer surplus?", "The gap between what buyers are willing to pay and what they actually pay: the area under the demand curve and above the price.", "Welfare", "fresh"],
  ["What does a binding price ceiling cause?", "A shortage. At a price held below equilibrium, quantity demanded exceeds quantity supplied.", "Welfare", "fresh"],
  ["What is the profit-maximizing output rule?", "Produce the quantity where marginal revenue equals marginal cost.", "Firms", "due"],
  ["Why is long-run economic profit zero under perfect competition?", "Entry and exit move the price to the minimum of average total cost, so firms just cover all their costs.", "Firms", "fading"],
  ["What is deadweight loss?", "Total surplus lost when the market quantity differs from the efficient quantity, for example under a tax or a monopoly.", "Welfare", "fresh"],
  ["Normal good versus inferior good?", "Demand for a normal good rises with income. Demand for an inferior good falls as income rises.", "Demand", "fresh"],
  ["What sign does cross-price elasticity have for substitutes and for complements?", "Positive for substitutes, negative for complements.", "Elasticity", "fresh"],
  ["What is the law of diminishing marginal returns?", "As more of a variable input is added to fixed inputs, the extra output from each additional unit eventually falls.", "Costs", "new"],
];

// prettier-ignore
const CS: CardSeed[] = [
  ["What is the average cost of a hash table lookup, and the worst case?", "O(1) on average. O(n) in the worst case, when many keys collide into the same bucket.", "Hashing", "fresh"],
  ["What does binary search need, and how fast is it?", "A sorted array. It runs in O(log n) by halving the search range each step.", "Searching", "fresh"],
  ["Stack versus queue?", "A stack is last in, first out. A queue is first in, first out.", "Linear structures", "fresh"],
  ["What are quicksort's average and worst-case running times?", "O(n log n) on average. O(n^2) in the worst case, when pivots are consistently the smallest or largest element.", "Sorting", "due"],
  ["What property defines a binary search tree?", "For every node, all keys in its left subtree are smaller and all keys in its right subtree are larger.", "Trees", "due"],
  ["Which data structure does BFS use, and which does DFS use?", "BFS uses a queue and explores level by level. DFS uses a stack (or recursion) and goes deep first.", "Graphs", "due"],
  ["How fast are insert and extract-min on a binary min-heap?", "Both O(log n). Reading the minimum without removing it is O(1).", "Heaps", "new"],
  ["Why is merge sort stable, and what does it cost in space?", "When merging, ties are taken from the left run first, so equal elements keep their order. It needs O(n) extra space.", "Sorting", "new"],
  ["Inserting at the front: array versus linked list?", "O(n) for an array, since every element shifts. O(1) for a linked list.", "Linear structures", "new"],
  ["What does Dijkstra's algorithm compute, and when does it fail?", "Shortest paths from one source in a graph with non-negative edge weights. It can give wrong answers when an edge weight is negative.", "Graphs", "new"],
  ["What is the amortized cost of appending to a dynamic array?", "O(1). The occasional O(n) resize is spread across the many cheap appends before it.", "Linear structures", "new"],
  ["What does a balanced BST guarantee?", "O(log n) search, insert and delete, because the tree's height stays logarithmic (AVL and red-black trees, for example).", "Trees", "new"],
  ["What kind of graph can be topologically sorted?", "A directed acyclic graph. The order places every vertex before the vertices its edges point to.", "Graphs", "new"],
  ["How long does it take to build a heap from an unsorted array?", "O(n) with bottom-up heapify, not O(n log n).", "Heaps", "new"],
];

const iso = (ms: number) => new Date(ms).toISOString();

function deckAndSrs(
  deckId: string,
  classId: string,
  seeds: CardSeed[],
  sourceFile: string,
  createdAt: number,
  now: number
) {
  const cards = seeds.map(([front, back, category], i) => ({
    id: i + 1,
    front,
    back,
    category,
  }));

  // Fresh cards rotate through the last four days so the demo has a streak.
  const freshPlan = [
    { ago: 1, interval: 6, reps: 3 },
    { ago: 2, interval: 10, reps: 4 },
    { ago: 3, interval: 16, reps: 4 },
    { ago: 4, interval: 24, reps: 5 },
  ];
  let freshIndex = 0;
  const srs: Record<string, unknown>[] = [];
  seeds.forEach(([, , , mark], i) => {
    if (mark === "new") return;
    let interval: number;
    let reviewedAgoDays: number;
    let reps: number;
    if (mark === "fresh") {
      const p = freshPlan[freshIndex++ % freshPlan.length]!;
      interval = p.interval;
      reviewedAgoDays = p.ago + (i % 5) * 0.03;
      reps = p.reps;
    } else if (mark === "fading") {
      interval = 4;
      reviewedAgoDays = 3.5;
      reps = 3;
    } else {
      interval = 3;
      reviewedAgoDays = 3.3 + (i % 4) * 0.2;
      reps = 2;
    }
    const reviewedAt = now - reviewedAgoDays * DAY;
    srs.push({
      id: `${deckId}-srs-${i}`,
      user_id: DEMO_USER.id,
      deck_id: deckId,
      card_index: i,
      ease: 2.5,
      interval_days: interval,
      repetitions: reps,
      due_at: iso(reviewedAt + interval * DAY),
      last_reviewed_at: iso(reviewedAt),
      created_at: iso(createdAt),
    });
  });

  const deck = {
    id: deckId,
    user_id: DEMO_USER.id,
    class_id: classId,
    cards,
    num_cards: cards.length,
    card_style: "qa",
    source_files: [sourceFile],
    created_at: iso(createdAt),
    updated_at: iso(createdAt),
  };
  return { deck, srs };
}

const BIO_QUIZ = {
  questions: [
    {
      id: 1,
      type: "multiple-choice",
      question: "Which molecule buffers membrane fluidity in animal cells?",
      options: ["Cholesterol", "Glycogen", "Collagen", "Cellulose"],
      correctAnswer: 0,
      explanation:
        "Cholesterol sits between phospholipids and evens out fluidity across temperatures.",
      points: 2,
    },
    {
      id: 2,
      type: "true-false",
      question: "Facilitated diffusion requires ATP.",
      options: ["True", "False"],
      correctAnswer: 1,
      explanation:
        "It is passive. Molecules still move down their gradient; the protein only provides a path.",
      points: 2,
    },
    {
      id: 3,
      type: "multiple-choice",
      question: "The sodium-potassium pump moves, per ATP:",
      options: [
        "2 Na+ out, 3 K+ in",
        "3 Na+ out, 2 K+ in",
        "3 Na+ in, 2 K+ out",
        "1 Na+ out, 1 K+ in",
      ],
      correctAnswer: 1,
      explanation:
        "Three sodium ions leave and two potassium ions enter for each ATP hydrolyzed.",
      points: 3,
    },
    {
      id: 4,
      type: "multiple-choice",
      question: "Where does glycolysis take place?",
      options: [
        "Mitochondrial matrix",
        "Inner mitochondrial membrane",
        "Cytosol",
        "Nucleus",
      ],
      correctAnswer: 2,
      explanation: "Glycolysis runs in the cytosol and does not need oxygen.",
      points: 2,
    },
    {
      id: 5,
      type: "short-answer",
      question: "What is the final electron acceptor in aerobic respiration?",
      correctAnswer: "Oxygen",
      explanation:
        "Oxygen accepts the electrons at the end of the chain and forms water.",
      points: 3,
    },
  ],
  difficulty: "medium",
  numQuestions: 5,
  className: "Cell Biology",
};

function quizRow(now: number) {
  const answers: Record<string, unknown> = {
    1: 0,
    2: 1,
    3: 0,
    4: 2,
    5: "oxygen",
  };
  const results: Record<string, unknown> = {};
  let earned = 0;
  let total = 0;
  let correctCount = 0;
  for (const q of BIO_QUIZ.questions) {
    const user = answers[q.id];
    const isCorrect =
      q.type === "short-answer"
        ? String(user).toLowerCase() === String(q.correctAnswer).toLowerCase()
        : Number(user) === Number(q.correctAnswer);
    total += q.points;
    if (isCorrect) {
      earned += q.points;
      correctCount += 1;
    }
    results[q.id] = {
      userAnswer: user,
      isCorrect,
      correctAnswer: q.correctAnswer,
      explanation: q.explanation,
      question: q.question,
      type: q.type,
      options: (q as { options?: string[] }).options,
      points: q.points,
    };
  }
  return {
    id: "demo-quiz-bio-1",
    user_id: DEMO_USER.id,
    class_id: "demo-class-bio",
    quiz_data: { ...BIO_QUIZ, createdAt: iso(now - 2 * DAY) },
    user_answers: answers,
    score: {
      totalPoints: total,
      earnedPoints: earned,
      percentage: Math.round((earned / total) * 100),
      correctCount,
      totalQuestions: BIO_QUIZ.questions.length,
      results,
    },
    created_at: iso(now - 2 * DAY),
    updated_at: iso(now - 2 * DAY),
  };
}

const PUMP_ANSWER = `The 3-to-2 ratio is the whole point of the pump: it makes each cycle **electrogenic**.

## What one cycle does

1. Three Na+ ions bind on the inside of the cell.
2. ATP phosphorylates the pump, which changes shape and releases the Na+ outside.
3. Two K+ ions bind on the outside.
4. The phosphate leaves, the pump flips back, and the K+ is released inside.

Three positive charges leave and only two come back, so every cycle moves one net positive charge **out** of the cell.

## Why that matters

- It contributes directly to the negative **membrane potential** (a few millivolts of it).
- More importantly, it keeps Na+ low and K+ high inside the cell. Those two gradients are what K+ leak channels and voltage-gated channels then use, so nerve signals depend on them.
- The Na+ gradient also powers secondary active transport, such as glucose uptake in the gut.

> The pump does not create most of the resting potential by itself. It maintains the gradients; K+ leaking back out through channels does most of the electrical work.

Your Lecture 4 notes put it in one line: "3 out, 2 in, one ATP." If you remember that the pump is doing **two jobs at once** (charge and concentration), the ratio stops feeling arbitrary.`;

const QUICKSORT_ANSWER = `Because a random pivot is *usually* good enough, and "good enough" still gives you a logarithmic number of levels.

## The recurrence

Partitioning an array of size $n$ costs $n - 1$ comparisons. If the pivot lands at position $k$, you recurse on sizes $k$ and $n - k - 1$:

$$T(n) = T(k) + T(n - k - 1) + (n - 1)$$

- **Best case:** the pivot is the median every time, so $T(n) = 2T(n/2) + O(n) = O(n \\log n)$.
- **Worst case:** the pivot is always the smallest or largest element, so $T(n) = T(n - 1) + O(n) = O(n^2)$.

## Why the average looks like the best case

You don't need a perfect median. Any pivot in the middle half of the array splits it no worse than 25/75, and a random pivot lands there half the time. A 25/75 split still shrinks the problem by a constant factor, so the recursion depth stays $O(\\log n)$, and each level does $O(n)$ work in total.

Averaging over all pivot positions gives the exact figure:

$$E[T(n)] \\approx 2n \\ln n \\approx 1.39\\, n \\log_2 n$$

So average quicksort does only about 39% more comparisons than the theoretical best.

\`\`\`python
import random

def quicksort(a):
    if len(a) <= 1:
        return a
    pivot = random.choice(a)          # a random pivot defeats sorted input
    less    = [x for x in a if x < pivot]
    equal   = [x for x in a if x == pivot]
    greater = [x for x in a if x > pivot]
    return quicksort(less) + equal + quicksort(greater)
\`\`\`

The one thing to remember for an exam: the worst case needs bad pivots **every** time, and randomization makes that vanishingly unlikely.`;

function conversation(
  id: string,
  classId: string,
  title: string,
  question: string,
  answer: string,
  at: number
) {
  return {
    id,
    user_id: DEMO_USER.id,
    class_id: classId,
    session_id: `${id}-session`,
    title,
    question,
    answer,
    messages_metadata: JSON.stringify({
      v: 2,
      messages: [
        { type: "user", content: question, contextFiles: [], files: [] },
        { type: "assistant", content: answer },
      ],
    }),
    document_ids: [],
    context_classes: [classId],
    context_files: [],
    created_at: iso(at),
    updated_at: iso(at),
  };
}

export type DemoTables = Record<string, Record<string, unknown>[]>;

export function seedDemo(now: number = Date.now()): DemoTables {
  const bio = deckAndSrs(
    "demo-deck-bio",
    "demo-class-bio",
    BIO,
    "Lecture 4 - Membranes and transport.md",
    now - 9 * DAY,
    now
  );
  const econ = deckAndSrs(
    "demo-deck-econ",
    "demo-class-econ",
    ECON,
    "Chapter 4 - Elasticity.md",
    now - 12 * DAY,
    now
  );
  const cs = deckAndSrs(
    "demo-deck-cs",
    "demo-class-cs",
    CS,
    "Week 6 - Sorting and trees.md",
    now - 5 * DAY,
    now
  );

  const classRow = (
    id: string,
    name: string,
    description: string,
    ago: number
  ) => ({
    id,
    user_id: DEMO_USER.id,
    name,
    description,
    created_at: iso(now - ago * DAY),
    updated_at: iso(now - ago * DAY),
  });

  const fileRow = (
    id: string,
    classId: string,
    name: string,
    path: string,
    size: number,
    ago: number
  ) => ({
    id,
    user_id: DEMO_USER.id,
    class_id: classId,
    name,
    path,
    size,
    type: "text/markdown",
    created_at: iso(now - ago * DAY),
  });

  return {
    profiles: [
      {
        id: DEMO_USER.id,
        email: DEMO_USER.email,
        full_name: "Sam",
        is_admin: false,
        region: "Demo",
      },
    ],
    app_settings: [],
    classes: [
      classRow("demo-class-cs", "Data Structures", "CS 201", 5),
      classRow("demo-class-bio", "Cell Biology", "BIOL 201", 9),
      classRow("demo-class-econ", "Microeconomics", "ECON 101", 12),
    ],
    files: [
      fileRow(
        "demo-file-bio",
        "demo-class-bio",
        "Lecture 4 - Membranes and transport.md",
        "samples/cell-biology-membranes.md",
        2412,
        9
      ),
      fileRow(
        "demo-file-econ",
        "demo-class-econ",
        "Chapter 4 - Elasticity.md",
        "samples/microeconomics-elasticity.md",
        2105,
        12
      ),
      fileRow(
        "demo-file-cs",
        "demo-class-cs",
        "Week 6 - Sorting and trees.md",
        "samples/data-structures-sorting.md",
        2290,
        5
      ),
    ],
    flashcard_history: [bio.deck, econ.deck, cs.deck],
    flashcard_srs: [...bio.srs, ...econ.srs, ...cs.srs],
    quiz_history: [quizRow(now)],
    conversations: [
      conversation(
        "demo-conv-cs",
        "demo-class-cs",
        "Why quicksort averages n log n",
        "Why is quicksort O(n log n) on average if its worst case is O(n^2)?",
        QUICKSORT_ANSWER,
        now - 1 * DAY
      ),
      conversation(
        "demo-conv-bio",
        "demo-class-bio",
        "The 3 Na+ / 2 K+ ratio",
        "Why does the sodium-potassium pump move 3 Na+ out but only 2 K+ in?",
        PUMP_ANSWER,
        now - 3 * DAY
      ),
    ],
    notes: [],
    support_tickets: [],
  };
}
