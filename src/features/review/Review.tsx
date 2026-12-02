import {
  forwardRef,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useTransform,
  type PanInfo,
} from "framer-motion";
import { useAuth } from "@data/auth";
import { useActivity, useRecordReview, useStudy } from "@data/queries";
import { logStudy } from "@data/studyLog";
import {
  buildQueue,
  nextReviewLabel,
  schedule,
  summarizeByClass,
  waitingCount,
  type MemorySummary,
  type Rating,
  type StudyCard,
} from "@data/memory";
import { Button } from "@ui/Button";
import { Focus } from "@ui/Focus";
import { Highlight } from "@ui/Highlight";
import { PageSpinner } from "@ui/PageSpinner";
import { toast } from "@ui/Toast";
import { glide, spring } from "@ui/motion";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { useBack } from "@app/origin";
import { plural, sessionTally, whenLabel } from "@features/shared/format";

interface Choice {
  rating: Rating;
  label: string;
  key: string;
}

const CHOICES: Choice[] = [
  { rating: "again", label: "Forgot", key: "1" },
  { rating: "hard", label: "Hard", key: "2" },
  { rating: "good", label: "Got it", key: "3" },
];

const SWIPE = 110;

/** How each answer is drawn on the session's line. */
const MARK: Record<Rating, string> = {
  // The highlighter: it is in memory.
  good: "bg-marker",
  easy: "bg-marker",
  // A paler stroke: it came, with effort.
  hard: "bg-marker-pale",
  // A pencil mark: it will come round again before the session ends.
  again: "bg-faint",
};

/**
 * The line across the top of a review. It is drawn as the session goes: a
 * piece for each card answered, in the color of how it went, so that by the
 * end it is a picture of the session and not only a measure of how far
 * through it is. `total` is how many cards the session holds (it grows when
 * a forgotten card is put back in); with `still`, nothing is animated.
 */
function SessionLine({
  marks,
  total,
  still = false,
}: {
  marks: Rating[];
  total: number;
  still?: boolean;
}) {
  const left = Math.max(0, total - marks.length);
  return (
    <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-rule">
      {marks.map((mark, i) => (
        <motion.div
          key={i}
          data-mark={mark}
          className={`h-full min-w-0 flex-1 ${MARK[mark]}`}
          style={{ originX: 0 }}
          initial={still ? false : { scaleX: 0 }}
          animate={{ scaleX: 1 }}
          transition={glide}
        />
      ))}
      {left > 0 && <div className="h-full min-w-0" style={{ flex: left }} />}
    </div>
  );
}

/** How tall a card is at least. A longer answer makes it taller. */
const FACE_HEIGHT = "min-h-72 sm:min-h-80";

/** Each side of the card hides when it faces away. Older Safari only knows
 *  the prefixed property. */
const FACE = {
  backfaceVisibility: "hidden",
  WebkitBackfaceVisibility: "hidden",
} as const;

interface CardProps {
  card: StudyCard;
  flipped: boolean;
  onFlip: () => void;
  onSwipe: (rating: Rating) => void;
}

/** One card: tap to turn it over, then drag it left (forgot) or right (got it). */
const Card = forwardRef<HTMLDivElement, CardProps>(function Card(
  { card, flipped, onFlip, onSwipe },
  ref
) {
  const x = useMotionValue(0);
  const tilt = useTransform(x, [-240, 0, 240], [-7, 0, 7]);
  // Dragging and tapping share the pointer; a drag must not also flip.
  const dragged = useRef(false);

  const onDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.x > SWIPE) onSwipe("good");
    else if (info.offset.x < -SWIPE) onSwipe("again");
    window.setTimeout(() => (dragged.current = false), 0);
  };

  return (
    <motion.div
      ref={ref}
      className="w-full touch-pan-y"
      style={{ x, rotate: tilt, perspective: 1600 }}
      drag={flipped ? "x" : false}
      dragSnapToOrigin
      dragElastic={0.6}
      onDragStart={() => (dragged.current = true)}
      onDragEnd={onDragEnd}
      initial={{ opacity: 0, scale: 0.96, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={spring.card}
    >
      {/* A div with the button role, not a <button>: WebKit (Safari, and every
          browser on an iPhone) is unreliable about 3D transforms inside form
          controls. Space and Enter are handled by the screen's key handler. */}
      <motion.div
        role="button"
        tabIndex={0}
        // The card lifts a little under the pointer: it is the largest
        // thing on the screen that can be pressed, and gave no sign of it.
        className="group/card grid w-full cursor-pointer rounded-card text-left outline-offset-4"
        style={{ transformStyle: "preserve-3d" }}
        animate={{ rotateY: flipped ? 180 : 0 }}
        transition={spring.card}
        onClick={() => {
          if (!dragged.current) onFlip();
        }}
      >
        <span
          className={`col-start-1 row-start-1 flex ${FACE_HEIGHT} items-center justify-center rounded-card bg-paper px-7 py-10 text-center text-[1.5rem] leading-9 font-medium text-ink shadow-card transition-shadow duration-150 group-hover/card:shadow-pop sm:px-12 sm:text-[1.625rem]`}
          style={FACE}
          aria-hidden={flipped}
        >
          <span className="sr-only">Question: </span>
          {card.front}
        </span>
        <span
          className={`col-start-1 row-start-1 flex ${FACE_HEIGHT} items-center justify-center rounded-card bg-paper px-7 py-10 text-center text-[1.25rem] leading-8 text-ink shadow-card transition-shadow duration-150 group-hover/card:shadow-pop sm:px-12`}
          style={{ ...FACE, transform: "rotateY(180deg)" }}
          aria-hidden={!flipped}
        >
          <span className="sr-only">Answer: </span>
          {card.back}
        </span>
      </motion.div>
    </motion.div>
  );
});

/** Streaks worth a mark of their own: a week, a fortnight, a month and on. */
const MILESTONES = new Set([7, 14, 30, 50, 100, 200, 365]);

function Summary({
  reviewed,
  marks,
  before,
  classIds,
  scope,
  onClose,
  onContinue,
  onReviewAll,
}: {
  reviewed: number;
  /** How each card went, in the order they were answered. */
  marks: Rating[];
  before: Map<string, MemorySummary>;
  classIds: string[];
  /** The class this session was limited to, if any. */
  scope: string | null;
  onClose: () => void;
  onContinue: () => void;
  onReviewAll: () => void;
}) {
  const { classes, cards, byClass, overall, now } = useStudy();
  const { streak } = useActivity();
  // More in this session's scope, or (after finishing one class) elsewhere.
  const waiting = waitingCount(cards, scope).total;
  const elsewhere = scope ? waitingCount(cards).total : 0;
  const touched = classes.filter((c) => classIds.includes(c.id));
  const nextDueAt = scope
    ? (byClass.get(scope)?.nextDueAt ?? null)
    : overall.nextDueAt;

  // Draw each highlight at its old length first, then let it run to the new
  // one: the visible result of the session.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSettled(true), 500);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <motion.div
      className="max-w-xl pt-6 lg:pt-10"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2 }}
    >
      <h1 className="text-heading font-bold lg:text-display">
        {reviewed} {plural(reviewed, "card", "cards")} reviewed
      </h1>
      <p className="mt-3 text-lead text-pencil">
        {streak.current > 1 ? (
          // A week, a month: the number gets the highlighter, as each of
          // those days has in "This week".
          MILESTONES.has(streak.current) ? (
            <>
              That's{" "}
              <span className="font-semibold text-ink">
                <Highlight delay={500}>{streak.current} days</Highlight>
              </span>{" "}
              in a row.{" "}
            </>
          ) : (
            `That's ${streak.current} days in a row. `
          )
        ) : streak.current === 1 ? (
          "Day one of a streak. "
        ) : (
          ""
        )}
        {waiting === 0 && nextDueAt
          ? `${scope ? "This class's" : "Your"} next cards come back ${whenLabel(nextDueAt, now)}.`
          : ""}
      </p>

      {/* The session as it went: the line from the top of the screen, kept,
          with what it adds up to. */}
      {marks.length > 0 && (
        <div className="mt-8">
          <SessionLine marks={marks} total={marks.length} still />
          <p className="tnum mt-3 text-body text-pencil">
            {sessionTally(marks)}
          </p>
        </div>
      )}

      <div className="mt-10 flex flex-col gap-5">
        {touched.map((c) => {
          const was = before.get(c.id);
          const is = byClass.get(c.id);
          const shown = settled ? is : was;
          return (
            <div
              key={c.id}
              className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
            >
              <span className="text-title font-semibold">
                <Highlight
                  draw={false}
                  fill={shown?.fill ?? 0}
                  soft={shown?.soft ?? 0}
                >
                  {c.name}
                </Highlight>
              </span>
              <span className="tnum text-body text-pencil">
                {is?.remembered ?? 0} of {is?.total ?? 0} remembered
              </span>
            </div>
          );
        })}
      </div>

      <div className="mt-12 flex flex-col gap-2 sm:flex-row">
        {waiting > 0 ? (
          <Button variant="mark" size="lg" onClick={onContinue}>
            Keep going ({waiting} more)
          </Button>
        ) : (
          elsewhere > 0 && (
            <Button variant="mark" size="lg" onClick={onReviewAll}>
              Review your other classes ({elsewhere})
            </Button>
          )
        )}
        <Button
          variant={waiting > 0 || elsewhere > 0 ? "soft" : "primary"}
          size="lg"
          onClick={onClose}
        >
          Done
        </Button>
      </div>
    </motion.div>
  );
}

export default function Review() {
  const [params] = useSearchParams();
  const classId = params.get("class");
  return <Session key={classId ?? "all"} classId={classId} />;
}

function Session({ classId }: { classId: string | null }) {
  usePageMeta({ title: "Review - Lumi AI", path: "/review" });
  const navigate = useNavigate();
  const { userId } = useAuth();
  const { classes, cards, byClass, loading, error, refetch, overall, now } =
    useStudy();
  const record = useRecordReview();

  // The queue is frozen when the session starts. Saving a review changes the
  // shared cache, and re-deriving the queue from it would shuffle cards under
  // the person's hands.
  const [queue, setQueue] = useState<StudyCard[] | null>(null);
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [reviewed, setReviewed] = useState(0);
  // How each card went, in order: what the line at the top is drawn from.
  const [marks, setMarks] = useState<Rating[]>([]);
  const [round, setRound] = useState(0);
  const before = useRef<Map<string, MemorySummary>>(new Map());
  const logged = useRef(0);

  const className = useMemo(
    () => classes.find((c) => c.id === classId)?.name ?? null,
    [classes, classId]
  );

  useEffect(() => {
    // Not while the cards could not be read: an empty queue made from that
    // said "Nothing to review right now", with no way to try again.
    if (loading || error || queue !== null) return;
    before.current = summarizeByClass(cards);
    setQueue(buildQueue(cards, { classId }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, error, round]);

  // Leaving returns to wherever the session was opened from: Today, a class,
  // or the chat whose answer became cards. Opened directly (a link, a new
  // tab) there is no such place, so it goes to the class it is for, or Today.
  const { go: close } = useBack(classId ? `/library/${classId}` : "/today");

  // Record the study day: once on the first review (so leaving early still
  // counts), and the rest when the session ends or the page is left.
  const reviewedRef = useRef(0);
  const flushLog = useCallback(() => {
    const pending = reviewedRef.current - logged.current;
    if (pending > 0) {
      logged.current = reviewedRef.current;
      void logStudy(userId, pending);
    }
  }, [userId]);
  useEffect(() => flushLog, [flushLog]);

  const current = queue?.[index] ?? null;
  const finished = queue !== null && index >= queue.length && queue.length > 0;

  useEffect(() => {
    if (finished) flushLog();
  }, [finished, flushLog]);

  // The summary, and a session started again from it, begin at the top. A
  // long card on a small phone makes the screen longer than the window, and
  // the app only puts a new address at the top.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [finished, round]);

  const rate = useCallback(
    (rating: Rating) => {
      if (!current) return;
      const next = schedule(current.srs, rating, { dueAt: current.dueAt });
      record.mutate(
        { card: current, next },
        {
          onError: () => {
            // The schedule went back to what it was; show the card again.
            toast("Couldn't save that one. It'll come back at the end.");
            setQueue((q) => (q ? [...q, current] : q));
          },
        }
      );
      if (rating === "again") {
        // Forgotten cards return before the session ends.
        setQueue((q) =>
          q
            ? [
                ...q,
                {
                  ...current,
                  srs: {
                    ease: next.ease,
                    interval_days: next.interval_days,
                    repetitions: next.repetitions,
                  },
                  dueAt: Date.parse(next.due_at),
                  state: "due",
                },
              ]
            : q
        );
      }
      reviewedRef.current += 1;
      if (reviewedRef.current === 1) {
        logged.current = 1;
        void logStudy(userId, 1);
      }
      setReviewed(reviewedRef.current);
      setMarks((all) => [...all, rating]);
      setFlipped(false);
      setIndex((i) => i + 1);
    },
    [current, record, userId]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Keys meant for a dialog or a menu over the screen are not the
      // card's.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      if (e.key === "Escape") {
        close();
        return;
      }
      if (!current) return;
      if (e.key === " " || e.key === "Enter") {
        // A focused button or link keeps its own Space and Enter.
        if (
          (e.target as HTMLElement)?.closest(
            "a, button, input, textarea, select"
          )
        )
          return;
        e.preventDefault();
        setFlipped((f) => !f);
        return;
      }
      if (!flipped) return;
      const choice = CHOICES.find((c) => c.key === e.key);
      if (choice) rate(choice.rating);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, flipped, rate, close]);

  const restart = () => {
    setQueue(null);
    setIndex(0);
    setFlipped(false);
    setReviewed(0);
    setMarks([]);
    reviewedRef.current = 0;
    logged.current = 0;
    setRound((r) => r + 1);
  };

  const total = queue?.length ?? 0;
  // For the "nothing to review" state of a single class.
  const scopeNextDueAt = classId
    ? (byClass.get(classId)?.nextDueAt ?? null)
    : overall.nextDueAt;
  const elsewhere = classId ? waitingCount(cards).total : 0;
  const touchedClasses = useMemo(
    () => [...new Set((queue ?? []).slice(0, index).map((c) => c.classId))],
    [queue, index]
  );

  return (
    <Focus
      closeLabel="End session"
      onClose={close}
      bar={
        current && (
          <>
            <div
              className="flex-1"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={total}
              aria-valuenow={index}
              aria-label="Session progress"
            >
              <SessionLine marks={marks} total={total} />
            </div>
            <span className="tnum w-16 shrink-0 text-right text-body text-pencil">
              {index + 1} of {total}
            </span>
          </>
        )
      }
    >
      <>
        {loading || queue === null ? (
          error ? (
            <div className="max-w-xl pt-6 lg:pt-10">
              <h1 className="text-heading font-bold lg:text-display">
                Couldn't load your cards
              </h1>
              <p className="mt-3 text-lead text-pencil">
                Check your connection, then try again.
              </p>
              <div className="mt-7">
                <Button onClick={refetch}>Try again</Button>
              </div>
            </div>
          ) : (
            <PageSpinner label="Getting your cards" />
          )
        ) : finished ? (
          <Summary
            reviewed={reviewed}
            marks={marks}
            before={before.current}
            classIds={touchedClasses}
            scope={classId}
            onClose={close}
            onContinue={restart}
            onReviewAll={() => navigate("/review", { replace: true })}
          />
        ) : !current ? (
          <div className="max-w-xl pt-6 lg:pt-10">
            <h1 className="text-heading font-bold lg:text-display">
              Nothing to review right now
            </h1>
            <p className="mt-3 text-lead text-pencil">
              {scopeNextDueAt
                ? `${className ? `${className} is` : "You're"} caught up. The next cards come back ${whenLabel(scopeNextDueAt, now)}.`
                : "Add some cards to a class and they'll show up here."}
            </p>
            <div className="mt-7 flex flex-wrap gap-2">
              {elsewhere > 0 && (
                <Button
                  variant="mark"
                  onClick={() => navigate("/review", { replace: true })}
                >
                  Review your other classes ({elsewhere})
                </Button>
              )}
              <Button
                variant={elsewhere > 0 ? "soft" : "primary"}
                onClick={close}
              >
                Back
              </Button>
            </div>
          </div>
        ) : (
          // The desk: the one place on the screen that is not paper, so the
          // card (which is) still lies on something, by day and by night.
          // On a phone it fills the screen, with the card in the middle of
          // it and the answer row at its foot, under the thumb.
          <div className="on-wash flex flex-col rounded-sheet bg-wash px-3 pb-5 pt-4 max-sm:flex-1 sm:mt-2 sm:px-10 sm:pb-8 sm:pt-6 lg:mt-6">
            <h1 className="sr-only">Review</h1>
            {/* Read out when the card is turned, since the turn itself is visual. */}
            <p className="sr-only" aria-live="polite">
              {flipped ? `Answer: ${current.back}` : ""}
            </p>
            <p className="text-center text-body text-pencil">
              {classes.find((c) => c.id === current.classId)?.name}
              {current.state === "new" ? ", new card" : ""}
            </p>

            <div className="mt-4 max-sm:flex max-sm:flex-1 max-sm:flex-col max-sm:justify-center sm:mt-5">
              <div className="relative">
                {/* The cards still to come, as the edges of a pile: three
                    while there are three or more, then two, then one, then
                    the last card lies on the desk alone. Deepest first, so
                    each lies on the one beneath it. */}
                <AnimatePresence initial={false}>
                  {[2, 1, 0]
                    .filter((depth) => depth < total - index - 1)
                    .map((depth) => (
                      <motion.div
                        key={depth}
                        aria-hidden="true"
                        data-pile
                        className="absolute top-4 rounded-card bg-paper shadow-card"
                        style={{
                          left: `${1 + depth * 0.75}rem`,
                          right: `${1 + depth * 0.75}rem`,
                          bottom: `${-0.5 - depth * 0.4375}rem`,
                        }}
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={glide}
                      />
                    ))}
                </AnimatePresence>
                <AnimatePresence mode="popLayout" initial={false}>
                  <Card
                    key={`${current.key}:${index}`}
                    card={current}
                    flipped={flipped}
                    onFlip={() => setFlipped((f) => !f)}
                    onSwipe={rate}
                  />
                </AnimatePresence>
              </div>
            </div>

            {/* On a phone the answer row stays at the foot of the screen when
                the card is too tall for it (a long answer, a small phone),
                so it can always be reached: the card scrolls behind it.
                It starts below the edges of the pile, which hang under the
                card, and carries the desk's own colour and foot. */}
            <div className="mt-7 max-sm:sticky max-sm:bottom-0 max-sm:z-10 max-sm:-mx-3 max-sm:mt-6 max-sm:-mb-5 max-sm:rounded-b-sheet max-sm:bg-wash max-sm:px-3 max-sm:pt-1 max-sm:pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:mt-9">
              {flipped ? (
                <div className="grid grid-cols-3 gap-2">
                  {CHOICES.map((c) => (
                    <motion.button
                      key={c.rating}
                      type="button"
                      className={`flex h-16 flex-col items-center justify-center rounded-control transition-colors duration-100 ${
                        c.rating === "good"
                          ? "bg-ink text-paper hover:bg-ink-soft active:bg-ink-soft"
                          : "bg-paper text-ink hover:bg-rule active:bg-rule"
                      }`}
                      whileTap={{ scale: 0.97 }}
                      transition={spring.snap}
                      onClick={() => rate(c.rating)}
                    >
                      <span className="text-lead font-semibold">{c.label}</span>
                      <span
                        className={`text-caption ${
                          c.rating === "good" ? "text-paper" : "text-pencil"
                        }`}
                      >
                        {nextReviewLabel(current.srs, c.rating, current.dueAt)}
                      </span>
                    </motion.button>
                  ))}
                </div>
              ) : (
                <Button
                  variant="primary"
                  size="lg"
                  full
                  className="h-16"
                  onClick={() => setFlipped(true)}
                >
                  Show answer
                </Button>
              )}
              <p className="mt-4 text-center text-caption text-pencil max-sm:hidden">
                {flipped
                  ? "Press 1, 2 or 3. Or drag the card left or right."
                  : "Space turns the card over."}
              </p>
            </div>
          </div>
        )}
      </>
    </Focus>
  );
}
