import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { Button } from "@ui/Button";
import { Highlight } from "@ui/Highlight";
import { ThemeToggle } from "@ui/ThemeToggle";
import { Wordmark } from "@ui/Wordmark";
import { spring } from "@ui/motion";

type Answer = "forgot" | "hard" | "got";

const SAMPLES = [
  {
    front: "What does the sodium-potassium pump move for each ATP?",
    back: "3 Na+ out of the cell and 2 K+ in.",
  },
  {
    front: "When is demand called elastic?",
    back: "When quantity demanded changes by a larger percentage than the price does.",
  },
  {
    front: "What is quicksort's average running time?",
    back: "O(n log n). The O(n²) worst case needs a bad pivot every single time.",
  },
];

const AFTER: Record<Answer, string> = {
  forgot: "No problem. Lumi shows it again in a minute.",
  hard: "Lumi brings it back tomorrow.",
  got: "Lumi brings it back in 3 days, then 9, then about a month.",
};

/** How much of the headline is still highlighted at each point of the page's
 *  one piece of theater: drawn, fading, mostly gone, then restored by a review. */
const STAGES = {
  drawn: { fill: 1, soft: 1, duration: 620 },
  fading: { fill: 0.55, soft: 1, duration: 2600 },
  faint: { fill: 0.16, soft: 0.6, duration: 3200 },
  restored: { fill: 1, soft: 1, duration: 620 },
  slipped: { fill: 0.4, soft: 1, duration: 900 },
} as const;

type Stage = keyof typeof STAGES;

const HEADLINE = ["Study what you're", "about to forget"];

/** Each side of the sample card hides when it faces away. Older Safari only
 *  knows the prefixed property. */
const FACE = {
  backfaceVisibility: "hidden",
  WebkitBackfaceVisibility: "hidden",
} as const;

/** Split one overall amount across the headline's lines, first line first. */
const lineShare = (amount: number, line: number) =>
  Math.min(1, Math.max(0, amount * HEADLINE.length - line));

/** A real card to try, right on the page. */
function SampleCard({ onAnswer }: { onAnswer: (a: Answer) => void }) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const card = SAMPLES[index % SAMPLES.length]!;

  const answer = (a: Answer) => {
    onAnswer(a);
    setNote(AFTER[a]);
    setFlipped(false);
    setIndex((i) => i + 1);
  };

  return (
    <div className="w-full max-w-md">
      <div className="relative" style={{ perspective: 1600 }}>
        <div
          aria-hidden="true"
          className="absolute inset-x-4 -bottom-2 top-4 rounded-card bg-paper shadow-card"
        />
        <AnimatePresence mode="popLayout" initial={false}>
          {/* A div with the button role rather than a <button>: WebKit is
              unreliable about 3D transforms inside form controls. */}
          <motion.div
            key={index}
            role="button"
            tabIndex={0}
            onClick={() => setFlipped((f) => !f)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setFlipped((f) => !f);
              }
            }}
            className="group/card relative grid w-full cursor-pointer rounded-card text-left outline-offset-4"
            style={{ transformStyle: "preserve-3d" }}
            // rotateY is named here too: left for the library to read off the
            // element, it comes back in degrees and can't be animated from.
            initial={{ opacity: 0, scale: 0.96, y: 10, rotateY: 0 }}
            animate={{ opacity: 1, scale: 1, y: 0, rotateY: flipped ? 180 : 0 }}
            exit={{ opacity: 0, transition: { duration: 0.12 } }}
            transition={spring.card}
          >
            <span
              className="col-start-1 row-start-1 flex min-h-56 items-center justify-center rounded-card bg-paper px-8 py-8 text-center text-[1.3125rem] leading-8 font-medium text-ink shadow-card transition-shadow duration-150 group-hover/card:shadow-pop"
              style={FACE}
              aria-hidden={flipped}
            >
              <span className="sr-only">Question: </span>
              {card.front}
            </span>
            <span
              className="col-start-1 row-start-1 flex min-h-56 items-center justify-center rounded-card bg-paper px-8 py-8 text-center text-ink shadow-card transition-shadow duration-150 group-hover/card:shadow-pop"
              style={{ ...FACE, transform: "rotateY(180deg)" }}
              aria-hidden={!flipped}
            >
              <span className="sr-only">Answer: </span>
              {card.back}
            </span>
          </motion.div>
        </AnimatePresence>
      </div>

      <div className="mt-6">
        {flipped ? (
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["forgot", "Forgot"],
                ["hard", "Hard"],
                ["got", "Got it"],
              ] as [Answer, string][]
            ).map(([value, label]) => (
              <motion.button
                key={value}
                type="button"
                onClick={() => answer(value)}
                whileTap={{ scale: 0.97 }}
                transition={spring.snap}
                className={`h-12 rounded-control text-lead font-semibold transition-colors duration-100 ${
                  value === "got"
                    ? "bg-ink text-paper hover:bg-ink-soft active:bg-ink-soft"
                    : "bg-paper text-ink hover:bg-rule active:bg-rule"
                }`}
              >
                {label}
              </motion.button>
            ))}
          </div>
        ) : (
          <Button full size="lg" onClick={() => setFlipped(true)}>
            Show answer
          </Button>
        )}
        <p className="mt-3 min-h-11 text-body text-pencil" aria-live="polite">
          {note ?? "Try it. This is a real card."}
        </p>
      </div>
    </div>
  );
}

function Part({
  title,
  children,
  visual,
}: {
  title: string;
  children: React.ReactNode;
  visual: React.ReactNode;
}) {
  return (
    <section className="grid items-center gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-16">
      <div>
        <h2 className="text-heading font-bold">{title}</h2>
        <p className="mt-3 max-w-md text-lead text-pencil">{children}</p>
      </div>
      <div className="rounded-sheet bg-wash p-6 sm:p-9">{visual}</div>
    </section>
  );
}

export default function Landing() {
  usePageMeta({
    title: "Lumi AI - Study what you're about to forget",
    path: "/",
  });
  const [stage, setStage] = useState<Stage>("drawn");
  const [touched, setTouched] = useState(false);

  // The headline is highlighted, then visibly fades, unless the visitor has
  // already reviewed a card (which is what stops the fading in the product).
  useEffect(() => {
    if (touched) return;
    const t1 = window.setTimeout(() => setStage("fading"), 2400);
    const t2 = window.setTimeout(() => setStage("faint"), 5600);
    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
    };
  }, [touched]);

  const onAnswer = (a: Answer) => {
    setTouched(true);
    setStage(a === "forgot" ? "slipped" : "restored");
  };

  const s = STAGES[stage];

  return (
    <div className="safe-gutter mx-auto w-full max-w-290 lg:px-12">
      <header className="flex h-20 items-center justify-between">
        <Wordmark />
        <div className="flex items-center gap-1">
          <ThemeToggle />
          <Button variant="quiet" to="/demo">
            Try the demo
          </Button>
          <Button variant="soft" to="/login">
            Sign in
          </Button>
        </div>
      </header>

      <main>
        <section className="grid items-center gap-12 pb-20 pt-8 lg:grid-cols-[minmax(0,6fr)_minmax(0,5fr)] lg:gap-16 lg:pb-28 lg:pt-16">
          <div>
            {/* Two set lines, so the stroke can run across the first and on
                into the second the way a marker would. */}
            <h1 className="text-[clamp(2.25rem,9.4vw,4rem)] leading-[1.1] font-bold text-ink">
              {HEADLINE.map((line, i) => (
                <span key={line} className="block whitespace-nowrap">
                  <Highlight
                    className="[--hl-h:1.04em]"
                    fill={lineShare(s.fill, i)}
                    soft={lineShare(s.soft, i)}
                    duration={s.duration}
                    delay={250}
                  >
                    {line}
                  </Highlight>
                </span>
              ))}
            </h1>
            <p className="mt-7 max-w-lg text-lead text-pencil sm:text-title">
              Add your notes, slides or readings. Lumi turns them into
              flashcards and practice tests, then brings each card back right
              before it slips your mind.
            </p>
            <div className="mt-9 flex flex-wrap gap-2">
              <Button variant="mark" size="lg" to="/login">
                Start free with Google
              </Button>
              <Button variant="soft" size="lg" to="/demo">
                Try the demo first
              </Button>
            </div>
            <p className="mt-4 text-body text-pencil">
              The demo opens straight away. No account needed.
            </p>
          </div>

          <div className="flex justify-center rounded-sheet bg-wash p-6 sm:p-10 lg:justify-end">
            <SampleCard onAnswer={onAnswer} />
          </div>
        </section>

        <div className="flex flex-col gap-20 pb-24 lg:gap-28 lg:pb-32">
          <Part
            title="Start from what you already have"
            visual={
              <ul className="flex flex-col gap-4">
                {[
                  ["What is chemiosmosis?", 1, 1, "Back in 5 days"],
                  [
                    "What does cholesterol do in a cell membrane?",
                    0,
                    1,
                    "Back tomorrow",
                  ],
                  ["Define osmosis.", 0, 0, "Due"],
                ].map(([front, fill, soft, when]) => (
                  <li
                    key={front as string}
                    className="flex items-baseline justify-between gap-6"
                  >
                    <span className="read text-ink">
                      <Highlight
                        draw={false}
                        fill={fill as number}
                        soft={soft as number}
                      >
                        {front}
                      </Highlight>
                    </span>
                    <span
                      className={`shrink-0 text-body ${
                        when === "Due"
                          ? "font-semibold text-ink"
                          : "text-pencil"
                      }`}
                    >
                      {when}
                    </span>
                  </li>
                ))}
              </ul>
            }
          >
            Drop in a PDF, a slide deck, or a photo of your notebook. About a
            minute later you have cards. A highlighted card is one you still
            remember.
          </Part>

          <Part
            title="A few minutes a day"
            visual={
              <div>
                <p className="text-heading font-bold text-ink">
                  9 cards are due
                </p>
                <p className="mt-1 text-body text-pencil">About 3 minutes.</p>
                <div className="mt-6 flex flex-col gap-3">
                  {[
                    ["Cell Biology", 0.4, 0.6, "9 of 16 remembered"],
                    ["Microeconomics", 0.64, 0.8, "11 of 14 remembered"],
                  ].map(([name, fill, soft, text]) => (
                    <div
                      key={name as string}
                      className="flex items-baseline justify-between gap-4"
                    >
                      <span className="text-title font-semibold text-ink">
                        <Highlight
                          draw={false}
                          fill={fill as number}
                          soft={soft as number}
                        >
                          {name}
                        </Highlight>
                      </span>
                      <span className="tnum text-body text-pencil">{text}</span>
                    </div>
                  ))}
                </div>
              </div>
            }
          >
            Lumi works out which cards are close to fading and puts only those
            in front of you. Miss a day and nothing breaks. The list is just a
            little longer tomorrow.
          </Part>

          <Part
            title="Ask when you're stuck"
            visual={
              <div>
                <p className="ml-auto w-fit max-w-[85%] rounded-card bg-paper px-4 py-2.5 text-lead text-ink">
                  Why 3 sodium out but only 2 potassium in?
                </p>
                <p className="read mt-5 text-ink">
                  The uneven trade is the point. Every cycle moves one net
                  positive charge out of the cell, which helps keep the inside
                  negative. Your Lecture 4 notes put it as{" "}
                  <span className="font-semibold">3 out, 2 in, one ATP</span>.
                </p>
              </div>
            }
          >
            Lumi answers from your own material, shows the working, and says so
            when your notes don't cover the question. Practice tests mark
            written answers on meaning, not wording.
          </Part>
        </div>

        <section className="pb-24 lg:pb-32">
          <h2 className="max-w-2xl text-heading font-bold lg:text-display">
            Bring one lecture and see how much of it is left next week
          </h2>
          <div className="mt-8 flex flex-wrap gap-2">
            <Button variant="mark" size="lg" to="/login">
              Start free with Google
            </Button>
            <Button variant="soft" size="lg" to="/demo">
              Try the demo first
            </Button>
          </div>
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-x-4 pb-7 text-body text-pencil">
        <span>
          Lumi AI. Built by{" "}
          <a
            href="https://phanidhar.dev"
            target="_blank"
            rel="noreferrer noopener"
            className="text-ink hover:underline"
          >
            Phanidhar Akula
          </a>
        </span>
        <nav className="flex gap-6" aria-label="Footer">
          <Link
            to="/privacy"
            className="inline-flex h-11 items-center hover:text-ink"
          >
            Privacy
          </Link>
          <Link
            to="/terms"
            className="inline-flex h-11 items-center hover:text-ink"
          >
            Terms
          </Link>
          <a
            href="mailto:support@studywithlumi.com"
            className="inline-flex h-11 items-center hover:text-ink"
          >
            Contact
          </a>
        </nav>
      </footer>
    </div>
  );
}
