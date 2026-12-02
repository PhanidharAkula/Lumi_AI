import { FirstWeek } from "./FirstWeek";
import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Plus } from "@phosphor-icons/react";
import { useActivity, useAnnouncement, useStudy } from "@data/queries";
import {
  dayKey,
  minutesFor,
  waitingCount,
  type MemorySummary,
  type Streak,
} from "@data/memory";
import type { ClassRow } from "@data/types";
import { Button } from "@ui/Button";
import { Highlight } from "@ui/Highlight";
import { PageSpinner } from "@ui/PageSpinner";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { screen } from "@app/recover";
import { NewClassDialog } from "@features/library/NewClassDialog";
import { greeting, plural, whenLabel } from "@features/shared/format";
import { useAuth } from "@data/auth";

// Only a brand-new account sees the first-run screen, and it brings the card
// generator with it. Everyone else's Today shouldn't wait on that code.
const StartPanel = lazy(
  screen(() =>
    import("@features/start/StartPanel").then((m) => ({
      default: m.StartPanel,
    }))
  )
);

/**
 * One sentence of the line under the headline. Each is kept whole: when the
 * line has to break it breaks between two of them, not inside one. With the
 * greeting in front the line grew past its old measure and left "About" at
 * the end of the first line with "3 minutes." alone on the second, beside
 * room for both.
 */
function Sentence({ children }: { children: React.ReactNode }) {
  return <span className="inline-block">{children}</span>;
}

/** What the page says first. One sentence, and the one thing to do about it. */
function Headline({
  due,
  fresh,
  total,
  nextDueAt,
  hasCards,
  now,
  hello,
}: {
  due: number;
  fresh: number;
  total: number;
  nextDueAt: number | null;
  hasCards: boolean;
  now: number;
  /** "Good evening, Maya." Said first, in the line under the headline. */
  hello: string;
}) {
  if (!hasCards) {
    return (
      <>
        <h1 className="text-heading font-bold lg:text-display">
          Your classes need cards
        </h1>
        <p className="mt-3 max-w-xl text-lead text-pencil">
          Open a class and add your notes. Lumi turns them into cards and brings
          each one back right before you'd forget it.
        </p>
        <div className="mt-7">
          <Button variant="primary" size="lg" to="/library">
            Open the library
          </Button>
        </div>
      </>
    );
  }

  if (total === 0) {
    return (
      <>
        <h1 className="text-heading font-bold lg:text-display">
          {/* Everything is in memory, and the highlighter says so: the one
              headline it is drawn across. */}
          <Highlight delay={200} duration={720}>
            You're all caught up
          </Highlight>
        </h1>
        <p className="mt-3 text-lead text-pencil">
          <Sentence>{hello}</Sentence>{" "}
          {nextDueAt ? (
            <Sentence>
              Your next cards come back {whenLabel(nextDueAt, now)}.
            </Sentence>
          ) : (
            <>
              <Sentence>Nothing is due.</Sentence>{" "}
              <Sentence>Add more cards whenever you're ready.</Sentence>
            </>
          )}
        </p>
      </>
    );
  }

  const newToday = total - due;
  const title =
    due > 0 && newToday > 0
      ? `${total} cards to review`
      : due > 0
        ? `${due} ${plural(due, "card is", "cards are")} due`
        : `${newToday} new ${plural(newToday, "card", "cards")} to learn`;
  const detail =
    due > 0 && newToday > 0
      ? `${due} due and ${newToday} new. `
      : fresh > newToday
        ? `${fresh - newToday} more are waiting after these. `
        : "";

  return (
    <>
      <h1 className="text-heading font-bold lg:text-display">{title}</h1>
      <p className="mt-3 text-lead text-pencil">
        <Sentence>{hello}</Sentence>{" "}
        {detail && (
          <>
            <Sentence>{detail.trim()}</Sentence>{" "}
          </>
        )}
        <Sentence>
          About {minutesFor(total)}{" "}
          {plural(minutesFor(total), "minute", "minutes")}.
        </Sentence>
      </p>
      <div className="mt-7">
        <Button variant="mark" size="lg" to="/review">
          Start review
        </Button>
      </div>
    </>
  );
}

function ClassRowLink({
  row,
  memory,
  waiting,
  order,
}: {
  row: ClassRow;
  memory: MemorySummary | undefined;
  waiting: number;
  order: number;
}) {
  const total = memory?.total ?? 0;
  return (
    <Link
      to={`/library/${row.id}`}
      className="-mx-3 flex flex-col gap-0.5 rounded-control px-3 py-3 transition-colors duration-100 hover:bg-wash active:bg-wash sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
    >
      <span className="min-w-0 text-title font-semibold text-ink">
        <Highlight
          fill={memory?.fill ?? 0}
          soft={memory?.soft ?? 0}
          delay={120 + order * 90}
        >
          {row.name}
        </Highlight>
      </span>
      <span className="tnum flex shrink-0 items-baseline gap-4 text-body text-pencil">
        <span>
          {total === 0
            ? "No cards"
            : `${memory!.remembered} of ${total} remembered`}
        </span>
        {waiting > 0 && (
          <span className="font-semibold text-ink">{waiting} to review</span>
        )}
      </span>
    </Link>
  );
}

const DISMISSED_KEY = "lumi_announcement_dismissed";

/** A note from the admin. Dismissing it hides that exact text; a new
 *  announcement shows again. */
function Announcement() {
  const { data: text } = useAnnouncement();
  const [dismissed, setDismissed] = useState(
    () => localStorage.getItem(DISMISSED_KEY) ?? ""
  );
  if (!text || text === dismissed) return null;
  return (
    <div className="on-wash mb-10 flex items-start justify-between gap-4 rounded-card bg-wash px-5 py-4">
      <p className="whitespace-pre-wrap text-body text-ink">{text}</p>
      <Button
        variant="quiet"
        size="sm"
        className="-mr-2 -mt-1 shrink-0"
        onClick={() => {
          localStorage.setItem(DISMISSED_KEY, text);
          setDismissed(text);
        }}
      >
        Dismiss
      </Button>
    </div>
  );
}

const DAY_LETTERS = ["M", "T", "W", "T", "F", "S", "S"];
const DAY_NAMES = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

/** This week, Monday to Sunday. A highlighted day is a day you studied. */
function Week({
  days,
  streak,
  unsure,
}: {
  days: Set<string>;
  streak: Streak;
  /** Some study days could not be read, so the streak is not known. */
  unsure: boolean;
}) {
  const today = new Date();
  const monday = new Date(today);
  monday.setHours(0, 0, 0, 0);
  monday.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  const todayKey = dayKey(today);

  const cells = DAY_LETTERS.map((letter, i) => {
    const date = new Date(monday);
    date.setDate(monday.getDate() + i);
    const key = dayKey(date);
    return {
      letter,
      name: DAY_NAMES[i]!,
      studied: days.has(key),
      isToday: key === todayKey,
      future: date.getTime() > today.getTime(),
    };
  });

  const line = unsure
    ? "Couldn't check your streak just now."
    : streak.current === 0
      ? "No streak. One session starts it."
      : streak.doneToday
        ? `${streak.current} day streak`
        : `${streak.current} day streak. Study today to keep it.`;

  return (
    <section className="mt-14" aria-label="This week">
      <h2 className="text-title font-bold">This week</h2>
      <div className="mt-4 flex items-center gap-x-8 gap-y-3 max-sm:flex-col max-sm:items-start">
        <ol className="flex gap-1.5">
          {cells.map((c, i) => (
            <li
              key={i}
              aria-label={`${c.name}: ${
                c.studied ? "studied" : c.future ? "still to come" : "no study"
              }`}
              // Every letter answers the pointer, the days still to come
              // too: two letters of the seven that did nothing looked broken.
              data-tip={`${c.isToday ? "Today" : c.name}: ${
                c.studied
                  ? "you studied"
                  : c.future
                    ? "still to come"
                    : "no study"
              }`}
              className={`flex size-9 items-center justify-center text-body ${
                c.isToday ? "font-bold text-ink" : "font-medium"
              } ${
                c.studied || c.isToday
                  ? "text-ink"
                  : c.future
                    ? "text-faint"
                    : "text-pencil"
              }`}
            >
              {c.studied ? (
                <Highlight delay={300 + i * 60}>{c.letter}</Highlight>
              ) : (
                <span
                  className={
                    c.isToday ? "underline underline-offset-4" : undefined
                  }
                >
                  {c.letter}
                </span>
              )}
            </li>
          ))}
        </ol>
        <p className="tnum text-body text-pencil">{line}</p>
      </div>
    </section>
  );
}

export default function Today() {
  usePageMeta({ title: "Today - Lumi AI", path: "/today" });
  const { classes, cards, byClass, overall, now, loading, error, refetch } =
    useStudy();
  const { days, streak, unsure } = useActivity();
  const { firstName, demo } = useAuth();
  const [creating, setCreating] = useState(false);

  // Decided once, when the first load lands: an account with no classes gets
  // the first-run screen, and keeps it while that screen creates the class and
  // writes the cards (the class appearing must not swap the screen out from
  // under its own progress view).
  const [firstRun, setFirstRun] = useState<boolean | null>(null);
  useEffect(() => {
    if (!loading && !error && firstRun === null) {
      setFirstRun(classes.length === 0);
    }
  }, [loading, error, firstRun, classes.length]);

  if (loading) return <PageSpinner label="Loading your classes" />;

  if (error) {
    return (
      <div className="page-column">
        <h1 className="text-heading font-bold lg:text-display">
          Couldn't load your classes
        </h1>
        <p className="mt-3 text-lead text-pencil">
          Check your connection, then try again.
        </p>
        <div className="mt-7">
          <Button onClick={refetch}>Try again</Button>
        </div>
      </div>
    );
  }

  // Brand new: the first screen is the first step, not a tour.
  if (firstRun || classes.length === 0) {
    return (
      <Suspense fallback={<PageSpinner label="Loading" />}>
        <StartPanel />
      </Suspense>
    );
  }

  const waiting = waitingCount(cards);

  return (
    <div className="page-column">
      <Announcement />
      <Headline
        due={waiting.due}
        fresh={waiting.fresh}
        total={waiting.total}
        nextDueAt={overall.nextDueAt}
        hasCards={cards.length > 0}
        now={now}
        hello={greeting(new Date(now), demo ? "" : firstName)}
      />

      <FirstWeek firstClassId={classes[0]?.id ?? null} />

      <section className="mt-14" aria-label="Classes">
        <div className="flex items-center justify-between">
          <h2 className="text-title font-bold">Classes</h2>
          <Button
            variant="quiet"
            size="sm"
            icon={<Plus size={16} weight="bold" />}
            onClick={() => setCreating(true)}
          >
            New class
          </Button>
        </div>
        <div className="mt-2 flex flex-col">
          {classes.map((row, i) => (
            <ClassRowLink
              key={row.id}
              row={row}
              memory={byClass.get(row.id)}
              waiting={waitingCount(cards, row.id).total}
              order={i}
            />
          ))}
        </div>
      </section>

      <Week days={days} streak={streak} unsure={unsure} />

      <NewClassDialog open={creating} onClose={() => setCreating(false)} />
    </div>
  );
}
