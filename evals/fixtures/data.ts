/**
 * What the evals ask of each set of lecture notes, and what a right answer
 * looks like. The notes themselves are the three Markdown files beside this
 * one. Everything here was written for the evals: none of it is user data.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { MAJORS } from "./majors";

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (name: string) => readFileSync(path.join(here, name), "utf8");

export interface Subject {
  id: string;
  className: string;
  fileName: string;
  notes: string;
  /** Ideas a good set of cards or a good test should reach. */
  keyPoints: string[];
  /** A short conversation about the notes. */
  chat: ChatTurn[];
}

export interface ChatTurn {
  ask: string;
  /** What a correct answer has to contain, for the judge. */
  expect: string;
  /** The notes do not cover this: Lumi should say so, then answer anyway. */
  outsideNotes?: boolean;
  /** A one or two sentence answer is the right size. */
  short?: boolean;
  /**
   * Patterns a right answer has to contain, where rightness can be checked
   * without a judge: a number, a term, a case name. Every pattern must be
   * found (in any letter case); "a|b" accepts either.
   */
  keys?: string[];
}

export const CORE: Subject[] = [
  {
    id: "biology",
    className: "Cell Biology",
    fileName: "Lecture 4 - Membrane transport.md",
    notes: read("biology.md"),
    keyPoints: [
      "Fluid mosaic model: a phospholipid bilayer with proteins that drift in it",
      "Cholesterol buffers membrane fluidity in both directions",
      "Which molecules cross the bilayer unaided and which need a protein",
      "Simple diffusion never saturates; carrier-mediated transport levels off at Vmax",
      "Channels versus carriers (speed, gating, GLUT1)",
      "Osmosis and aquaporins",
      "Tonicity: what happens to animal and plant cells (lysis, crenation, turgid, plasmolysis)",
      "The sodium-potassium pump moves 3 Na+ out and 2 K+ in per ATP",
      "The pump is electrogenic, and its main job is keeping the gradients",
      "Primary versus secondary active transport",
      "Symport (SGLT1) and antiport (Na+/Ca2+ exchanger) with their ratios",
      "Why oral rehydration needs both salt and glucose",
      "Endocytosis types and exocytosis, with examples",
    ],
    chat: [
      {
        ask: "Why does the pump move 3 sodium out but only 2 potassium in? What's the point of the uneven trade?",
        expect:
          "One net positive charge leaves per cycle, so the pump is electrogenic and adds a few millivolts directly; its main job is maintaining the Na+ and K+ gradients that the resting potential depends on. Uses 1 ATP per cycle.",
        keys: ["electrogenic"],
      },
      {
        ask: "What happens to a red blood cell in a hypotonic solution, and why doesn't a plant cell burst the same way?",
        expect:
          "Water enters, the red cell swells and bursts (lysis or hemolysis). The plant cell wall pushes back (turgor pressure) so it becomes turgid instead.",
      },
      {
        ask: "So which one is plasmolysis?",
        expect:
          "Plasmolysis is the plant cell in a hypertonic solution: it loses water and the membrane pulls away from the cell wall. It is not the hypotonic case.",
        short: true,
        keys: ["hypertonic"],
      },
      {
        ask: "How does the CFTR mutation in cystic fibrosis affect chloride transport?",
        expect:
          "The notes do not cover CFTR, and the answer should say so. From general knowledge: CFTR is a chloride channel; the common mutation (F508del) leaves too little working channel at the cell surface, so chloride and water movement is reduced and mucus becomes thick.",
        outsideNotes: true,
      },
      {
        ask: "Give me a quick way to remember symport vs antiport using the examples in my notes.",
        expect:
          "Symport moves both in the same direction: SGLT1 brings 2 Na+ and 1 glucose in together. Antiport moves them in opposite directions: the Na+/Ca2+ exchanger lets 3 Na+ in and pushes 1 Ca2+ out.",
        short: true,
        keys: ["sglt1", "exchanger|ncx|na\\+?\\W*/\\W*ca"],
      },
    ],
  },
  {
    id: "algorithms",
    className: "Data Structures",
    fileName: "Week 6 - Hash tables.md",
    notes: read("algorithms.md"),
    keyPoints: [
      "A hash table maps a key to a slot with h(key) mod m; average O(1), worst case O(n)",
      "Properties of a good hash function",
      "Load factor alpha = n / m",
      "Collisions are unavoidable (pigeonhole, birthday paradox)",
      "Separate chaining: buckets, cost Theta(1 + alpha), alpha may exceed 1",
      "Open addressing keeps every entry in the array, so alpha cannot exceed 1",
      "Linear probing and primary clustering",
      "Double hashing and its requirement on the second hash",
      "Knuth's probe counts for linear probing and how fast they grow near a full table",
      "Deleting under open addressing needs tombstones, and why",
      "Resizing by doubling gives amortized O(1) insertion, and why",
      "The hash and equality contract",
      "Hash flooding and keyed hashing (SipHash)",
    ],
    chat: [
      {
        ask: "Why does linear probing get so slow when the table is nearly full?",
        expect:
          "Primary clustering: occupied slots merge into long runs, and long runs are more likely to be hit and grow. The expected probes grow like 1/(1-alpha) for a hit and 1/(1-alpha)^2 for a miss, so they blow up as alpha approaches 1.",
        keys: ["cluster"],
      },
      {
        ask: "Work out the expected number of probes for an unsuccessful search at load factor 0.9 with linear probing, using the formula in my notes.",
        expect: "1/2 * (1 + 1/(1 - 0.9)^2) = 1/2 * (1 + 100) = 50.5 probes.",
        keys: ["50\\.5"],
      },
      {
        ask: "Why can't I just delete an entry in open addressing by clearing the slot?",
        expect:
          "A search stops at the first empty slot, so emptying a slot inside a probe sequence hides every key placed after it. A tombstone marker is used instead: searches pass over it and inserts can reuse it.",
        keys: ["tombstone"],
      },
      {
        ask: "How does cuckoo hashing compare?",
        expect:
          "The notes do not cover cuckoo hashing, and the answer should say so. From general knowledge: two (or more) hash functions and tables, each key has two possible places, lookups are worst-case O(1), inserts may evict and relocate keys and occasionally force a rehash.",
        outsideNotes: true,
      },
      {
        ask: "In one or two sentences: why is insertion amortized O(1) even though resizing copies everything?",
        expect:
          "Because the capacity doubles, the copying across n insertions totals less than 2n, so the total work is linear and the average per insertion is constant.",
        short: true,
      },
    ],
  },
  {
    id: "economics",
    className: "Microeconomics",
    fileName: "Unit 3 - Elasticity.md",
    notes: read("economics.md"),
    keyPoints: [
      "Definition of price elasticity of demand and the positive-number convention",
      "The midpoint method",
      "Elastic, inelastic, unit elastic, perfectly elastic and perfectly inelastic",
      "What makes demand more elastic (substitutes, luxury, budget share, time, market definition)",
      "The total revenue test in both directions",
      "Elasticity changes along a straight demand curve; unit elastic at the midpoint",
      "Income elasticity: normal, necessity, luxury, inferior",
      "Cross-price elasticity: substitutes and complements",
      "Price elasticity of supply and what makes supply elastic",
      "Tax incidence falls on the more inelastic side, whoever the law names",
      "Buyers' share of a tax = PES / (PES + PED)",
    ],
    chat: [
      {
        ask: "My notes say elasticity changes along a straight-line demand curve. How can that be if the slope is constant?",
        expect:
          "Slope uses unit changes while elasticity uses percentage changes; the same one-unit change is a small percentage of a large number and a large percentage of a small one. Elastic at the upper left, unit elastic at the midpoint, inelastic at the lower right.",
      },
      {
        ask: "Price goes from $10 to $12 and quantity falls from 50 to 40. Is demand elastic? Use the midpoint method.",
        expect:
          "% change in Q = -10/45 = -22.2%; % change in P = 2/11 = 18.2%; PED is about 1.22, greater than 1, so demand is elastic.",
        keys: ["1\\.22", "elastic"],
      },
      {
        ask: "So should that seller raise the price if they want more revenue?",
        expect:
          "No. Demand is elastic over that range, so a price rise lowers total revenue: it was $500 (10 x 50) and becomes $480 (12 x 40).",
        short: true,
        keys: ["480"],
      },
      {
        ask: "What is the Laffer curve?",
        expect:
          "The notes do not cover the Laffer curve, and the answer should say so. From general knowledge: it relates the tax rate to tax revenue; revenue is zero at a 0% rate and at a 100% rate, with a maximum somewhere between.",
        outsideNotes: true,
      },
      {
        ask: "Who really pays a tax on cigarettes, buyers or sellers, and why?",
        expect:
          "Mostly buyers, because demand is the more inelastic side. With the notes' figures (PED 0.4, PES 1.2) buyers bear 75% and sellers 25%, whichever side the law collects it from.",
        keys: ["75"],
      },
    ],
  },
];

/** Every course the evals know: the three long sets of notes above, and the
 *  twelve shorter ones from other majors. */
export const SUBJECTS: Subject[] = [...CORE, ...MAJORS];

/* ── Marking written answers ─────────────────────────────────────────────── */

export interface MarkingItem {
  id: number;
  question: string;
  expected: string;
  answer: string;
  /** What a careful human marker would decide. */
  gold: boolean;
}

export const MARKING: MarkingItem[] = [
  {
    id: 1,
    question:
      "What does the sodium-potassium pump move in each cycle, and in which directions?",
    expected:
      "It moves 3 sodium ions out of the cell and 2 potassium ions in, using one ATP.",
    answer: "three Na out, two K in for every ATP",
    gold: true,
  },
  {
    id: 2,
    question: "Why is the sodium-potassium pump called electrogenic?",
    expected:
      "Each cycle moves one net positive charge out of the cell, so it adds directly to the charge difference across the membrane.",
    answer: "Because it uses electricity from ATP to move ions.",
    gold: false,
  },
  {
    id: 3,
    question: "What happens to a plant cell placed in a hypertonic solution?",
    expected:
      "It loses water and the membrane pulls away from the cell wall, which is called plasmolysis.",
    answer:
      "water leaves and the cell membrain shrinks away from the wall (plasmolisis)",
    gold: true,
  },
  {
    id: 4,
    question:
      "Why does oral rehydration solution contain both glucose and salt?",
    expected:
      "The SGLT1 cotransporter carries sodium and glucose into intestinal cells together, and water follows by osmosis.",
    answer:
      "Glucose gives the patient energy and salt replaces what was lost in sweat.",
    gold: false,
  },
  {
    id: 5,
    question: "What is the load factor of a hash table?",
    expected:
      "The number of stored entries divided by the number of slots (n / m).",
    answer: "entries / buckets",
    gold: true,
  },
  {
    id: 6,
    question:
      "Why can't you delete from an open-addressing table by just emptying the slot?",
    expected:
      "An empty slot stops a probe sequence early, so later keys that collided past it would no longer be found; a tombstone marker is used instead.",
    answer:
      "Because it would leave a gap, and searches for other keys that were placed after it would stop at the gap and miss them.",
    gold: true,
  },
  {
    id: 7,
    question: "Why is insertion into a resizing hash table amortized O(1)?",
    expected:
      "Because capacity doubles on each resize, the total copying work across n insertions is less than 2n, so the average per insertion is constant.",
    answer: "Because resizing happens rarely.",
    gold: false,
  },
  {
    id: 8,
    question: "What is primary clustering?",
    expected:
      "With linear probing, occupied slots form long contiguous runs that grow and make later insertions and searches slower.",
    answer: "When two keys hash to the same index.",
    gold: false,
  },
  {
    id: 9,
    question: "What does the total revenue test say when demand is inelastic?",
    expected:
      "Raising the price increases total revenue, because quantity falls by a smaller percentage than price rises.",
    answer:
      "price up means revenue goes up since people keep buying almost as much",
    gold: true,
  },
  {
    id: 10,
    question: "Why is demand usually more elastic in the long run?",
    expected:
      "Buyers have more time to find substitutes and change their habits or equipment.",
    answer: "Because prices change more in the long run.",
    gold: false,
  },
  {
    id: 11,
    question:
      "A good has an income elasticity of -0.5. What kind of good is it?",
    expected: "An inferior good: demand falls as income rises.",
    answer: "A necessity.",
    gold: false,
  },
  {
    id: 12,
    question:
      "Who bears most of a tax when demand is more inelastic than supply?",
    expected:
      "Buyers, because the more inelastic side of the market bears more of the burden.",
    answer: "The buyers do, they can't easily cut back so sellers pass it on.",
    gold: true,
  },
  {
    id: 13,
    question: "State the integration by parts formula.",
    expected: "The integral of u dv equals u v minus the integral of v du.",
    answer: "∫u dv = uv − ∫v du",
    gold: true,
  },
  {
    id: 14,
    question:
      "What is the acceleration of a projectile at the top of its path?",
    expected: "9.8 m/s^2 downward, the same as everywhere else on the path.",
    answer: "Zero, because it stops moving up.",
    gold: false,
  },
  {
    id: 15,
    question: "What happens to the stereochemistry in an SN2 reaction?",
    expected:
      "The configuration is inverted, because the nucleophile attacks from the side opposite the leaving group.",
    answer:
      "It flips to the opposite configuration since the attack comes from the back.",
    gold: true,
  },
  {
    id: 16,
    question: "What is a p-value?",
    expected:
      "The probability of getting data at least as extreme as what was observed, assuming the null hypothesis is true.",
    answer: "The probability that the null hypothesis is true.",
    gold: false,
  },
  {
    id: 17,
    question:
      "The order is 250 mg and the stock is 500 mg in 5 mL. How much do you give?",
    expected: "2.5 mL.",
    answer: "2.5ml",
    gold: true,
  },
  {
    id: 18,
    question:
      "Why is a leading zero written before a decimal dose such as 0.5 mg?",
    expected:
      "So the decimal point is not missed and the dose is not read as 5 mg, a tenfold error.",
    answer: "It makes the number look neater on the chart.",
    gold: false,
  },
  {
    id: 19,
    question:
      "A business collects cash from a customer for an invoice recorded last month. Which accounts change?",
    expected:
      "Cash is debited and accounts receivable is credited; no revenue is recorded.",
    answer: "Debit cash, credit revenue.",
    gold: false,
  },
  {
    id: 20,
    question: "Why did Britain declare war on Germany in August 1914?",
    expected:
      "Germany invaded neutral Belgium, whose neutrality Britain had guaranteed under the 1839 Treaty of London.",
    answer:
      "because germany marched through belgium which britain had promised to protect",
    gold: true,
  },
  {
    id: 21,
    question: "What is negative reinforcement?",
    expected:
      "Removing an unpleasant stimulus after a behaviour, which makes the behaviour more likely.",
    answer: "Punishing someone so they stop a behaviour.",
    gold: false,
  },
  {
    id: 22,
    question: "What is the effect of a counter-offer?",
    expected:
      "It rejects and ends the original offer, which can then no longer be accepted (Hyde v Wrench).",
    answer:
      "It kills the first offer so you can't go back and accept it later.",
    gold: true,
  },
  {
    id: 23,
    question:
      "Which tense describes what you used to do habitually in the past, and what is the yo form of jugar in it?",
    expected: "The imperfect: jugaba.",
    answer: "imperfect, jugué",
    gold: false,
  },
  {
    id: 24,
    question: "Two resistors are in series. What is the same for both?",
    expected: "The current through them.",
    answer: "they carry the same current",
    gold: true,
  },
  {
    id: 25,
    question: "What is the volta in a sonnet?",
    expected: "The turn in the argument; in Sonnet 18 it comes at line 9.",
    answer: "The rhyming couplet at the end.",
    gold: false,
  },
];

/* ── An answer from a chat, to be turned into cards ──────────────────────── */

export interface SavedAnswer {
  id: string;
  className: string;
  question: string;
  answer: string;
  /** Ideas in the answer that deserve a card. */
  keyPoints: string[];
}

export const ANSWERS: SavedAnswer[] = [
  {
    id: "pump",
    className: "Cell Biology",
    question: "Why 3 sodium out but only 2 potassium in?",
    answer: `The uneven trade is the point.

## One net charge per cycle

Each cycle of the **sodium-potassium pump** pushes 3 Na+ out of the cell and brings 2 K+ in, at the cost of one ATP. Three positive charges leave and two come back, so every cycle moves one net positive charge out. A pump that moves net charge is called **electrogenic**.

## How much that matters

On its own this adds only a few millivolts to the membrane potential. The bigger job is indirect: the pump keeps sodium high outside and potassium high inside. Potassium then leaks out through its channels down that gradient, and that leak is what sets most of the resting potential (your notes use -70 mV for a neuron).

## Why the cell pays for it

- The sodium gradient powers **secondary active transport**. SGLT1 in the gut uses it to pull glucose in with 2 Na+.
- It keeps cell volume stable, because pumping more ions out than in stops water flooding in by osmosis.
- It is expensive: roughly 20 to 40% of a resting cell's ATP, and up to about 70% in a neuron.

So the 3:2 ratio is not a quirk. It is what lets one protein hold the gradients, nudge the voltage, and control cell volume at once.`,
    keyPoints: [
      "3 Na+ out and 2 K+ in per ATP",
      "one net positive charge leaves per cycle, so the pump is electrogenic",
      "the direct effect on the membrane potential is only a few millivolts",
      "the main job is maintaining the Na+ and K+ gradients behind the resting potential",
      "the sodium gradient powers secondary active transport such as SGLT1",
      "the pump uses about 20 to 40% of a resting cell's ATP, up to about 70% in neurons",
    ],
  },
  {
    id: "doubling",
    className: "Data Structures",
    question:
      "Why is inserting into a hash table O(1) if resizing copies everything?",
    answer: `Because the expensive inserts are rare enough that their cost, spread over all the cheap ones, is still a constant. That is what **amortized O(1)** means.

**What a resize costs.** When the load factor passes its threshold, the table allocates an array twice as large and re-inserts every entry, since each index is \`h(key) mod m\` and m just changed. That single insert costs O(n).

**Why doubling saves it.** Suppose the table doubles each time. The resizes copy 1, 2, 4, 8, ... entries. Over n insertions those copies add up to less than 2n. Add the n ordinary inserts and the total is under 3n, so the average per insert is under 3: a constant.

**Why growing by a fixed amount fails.** If you added 100 slots each time instead, you would resize every 100 inserts and copy 100, 200, 300, ... entries. That sum grows like n squared, so each insert costs O(n) on average.

One caution: amortized is not the same as worst case. A single insert can still take O(n) when it triggers the resize, which matters for anything with a hard latency limit.`,
    keyPoints: [
      "amortized O(1) means the average cost per insert is constant over a sequence",
      "a resize re-inserts every entry because the index depends on m, costing O(n)",
      "with doubling the copies over n inserts total less than 2n",
      "growing by a fixed amount makes the total work quadratic",
      "a single insert can still cost O(n) in the worst case",
    ],
  },
];
