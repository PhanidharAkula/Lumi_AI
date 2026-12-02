/**
 * Scripted answers for the demo. The demo never calls the AI service, so Lumi
 * can answer the three sample questions and is upfront about the rest.
 */

const QUESTIONS: Record<string, string> = {
  "Cell Biology":
    "Why does the sodium-potassium pump move 3 Na+ out but only 2 K+ in?",
  "Data Structures":
    "Why is quicksort O(n log n) on average if its worst case is O(n^2)?",
  Microeconomics:
    "Why does revenue fall when you raise the price of an elastic good?",
};

/** The sample questions to offer: one class's own, or all three. */
export function demoQuestionsFor(className?: string | null): string[] {
  const own = className ? QUESTIONS[className] : undefined;
  return own ? [own] : Object.values(QUESTIONS);
}

const PUMP = `The uneven trade is the point: it makes every cycle move one net positive charge **out** of the cell.

## One cycle

1. Three Na+ bind on the inside.
2. ATP phosphorylates the pump. It changes shape and releases the Na+ outside.
3. Two K+ bind on the outside.
4. The phosphate leaves, the pump flips back, and the K+ is released inside.

## Why it matters

- It adds a few millivolts directly to the negative **membrane potential**.
- More importantly it keeps Na+ low and K+ high inside the cell. Those gradients are what nerve signals and K+ leak channels run on.
- The Na+ gradient also powers secondary active transport, such as glucose uptake in the gut.

> The pump maintains the gradients. Most of the resting potential comes from K+ leaking back out through channels.

Your Lecture 4 notes put it as "3 out, 2 in, one ATP." Think of the pump as doing **two jobs at once**, charge and concentration, and the ratio stops feeling arbitrary.`;

const QUICKSORT = `Because a random pivot is usually good enough, and "good enough" still gives a logarithmic number of levels.

## The recurrence

Partitioning $n$ elements costs $n - 1$ comparisons. If the pivot lands at position $k$:

$$T(n) = T(k) + T(n - k - 1) + (n - 1)$$

- **Best case:** the pivot is the median, so $T(n) = 2T(n/2) + O(n) = O(n \\log n)$.
- **Worst case:** the pivot is always the smallest or largest element, so $T(n) = T(n - 1) + O(n) = O(n^2)$.

## Why the average looks like the best case

You don't need a perfect median. Any pivot from the middle half of the array splits it no worse than 25/75, and a random pivot lands there half the time. That still shrinks the problem by a constant factor, so the depth stays $O(\\log n)$ with $O(n)$ work per level.

Averaged over every pivot position:

$$E[T(n)] \\approx 2n \\ln n \\approx 1.39\\, n \\log_2 n$$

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

For an exam: the worst case needs a bad pivot **every** time, and randomizing makes that vanishingly unlikely.`;

const ELASTIC = `Because when demand is elastic, buyers leave faster than the price rises.

Total revenue is price times quantity:

$$TR = P \\times Q$$

Raise $P$ and two things pull in opposite directions: each unit earns more, but you sell fewer units. Elasticity tells you which effect wins.

| Demand | Elasticity | A 10% price rise changes quantity by | Revenue |
| --- | --- | --- | --- |
| Elastic | greater than 1 | more than 10% | falls |
| Unit elastic | exactly 1 | exactly 10% | unchanged |
| Inelastic | less than 1 | less than 10% | rises |

## A quick example

A cafe sells 100 coffees at $4, so revenue is $400. It raises the price to $4.40 (up 10%).

- If demand is elastic at 2, quantity falls 20% to 80 cups. Revenue is 80 × $4.40 = **$352**.
- If demand is inelastic at 0.5, quantity falls 5% to 95 cups. Revenue is 95 × $4.40 = **$418**.

Your Chapter 4 notes list what makes demand elastic: close substitutes, a large share of the budget, luxuries, and time to adjust. Coffee from one cafe on a street of cafes has all the substitutes it needs.`;

const FALLBACK = `I'm running in the demo, so I can only answer the sample questions on this page.

Sign in (it's free) and I'll answer anything: from your own notes, slides and readings, with the working shown.`;

function pick(question: string): string {
  const q = question.toLowerCase();
  if (/pump|na\+|sodium|potassium/.test(q)) return PUMP;
  if (/quicksort|pivot|n log n/.test(q)) return QUICKSORT;
  if (/elastic|revenue/.test(q)) return ELASTIC;
  return FALLBACK;
}

/** Stream a scripted answer a few characters at a time, like the real thing. */
export async function demoReply(
  question: string,
  onToken: (token: string) => void,
  signal?: AbortSignal
): Promise<{ text: string; aborted: boolean }> {
  const answer = pick(question);
  let sent = "";
  // A short pause first, so the "thinking" state is visible.
  await new Promise((r) => window.setTimeout(r, 700));
  for (let i = 0; i < answer.length; ) {
    if (signal?.aborted) return { text: sent, aborted: true };
    const size = 3 + ((i * 7) % 5);
    const chunk = answer.slice(i, i + size);
    i += size;
    sent += chunk;
    onToken(chunk);
    await new Promise((r) => window.setTimeout(r, 14));
  }
  return { text: sent, aborted: false };
}

/** A short title for a demo conversation. */
export function demoTitle(question: string): string {
  const q = question.toLowerCase();
  if (/pump|sodium|potassium/.test(q)) return "The 3 Na+ / 2 K+ ratio";
  if (/quicksort|pivot/.test(q)) return "Why quicksort averages n log n";
  if (/elastic|revenue/.test(q)) return "Elastic demand and revenue";
  return "Demo chat";
}
