import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useActivity, useQuizzes, useStudy } from "@data/queries";
import { dayKey, forecast } from "@data/memory";
import { Button } from "@ui/Button";
import { Highlight } from "@ui/Highlight";
import { PageSpinner } from "@ui/PageSpinner";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { LOCALE, datesFor, plural } from "@features/shared/format";

const WEEKS = 12;
const LONG_TERM_DAYS = 21;

/** The last twelve weeks, one square a day. Marked squares are study days. */
function StudyDays({ days }: { days: Set<string> }) {
  const columns = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Start on the Monday eleven weeks before this week's Monday.
    const start = new Date(today);
    start.setDate(
      today.getDate() - ((today.getDay() + 6) % 7) - (WEEKS - 1) * 7
    );
    return Array.from({ length: WEEKS }, (_, w) =>
      Array.from({ length: 7 }, (_, d) => {
        const date = new Date(start);
        date.setDate(start.getDate() + w * 7 + d);
        return {
          key: dayKey(date),
          future: date.getTime() > today.getTime(),
          today: date.getTime() === today.getTime(),
          label: date.toLocaleDateString(LOCALE, {
            weekday: "long",
            month: "long",
            day: "numeric",
          }),
        };
      })
    );
  }, []);

  return (
    <div
      className="flex gap-1.5"
      role="img"
      aria-label={`Study days over the last ${WEEKS} weeks`}
    >
      {columns.map((week, w) => (
        <div key={w} className="flex flex-col gap-1.5">
          {week.map((day) => {
            const studied = days.has(day.key);
            return (
              <span
                key={day.key}
                // Said at once when a square is pointed at (see Tooltip). A
                // day still to come has nothing to say.
                data-tip={
                  day.future
                    ? undefined
                    : `${day.today ? "Today" : day.label}: ${
                        studied ? "you studied" : "no study"
                      }`
                }
                className={`size-4 rounded-[4px] sm:size-5 ${
                  day.future
                    ? "bg-transparent"
                    : `transition-shadow duration-100 hover:shadow-[inset_0_0_0_2px_var(--color-ink)] ${
                        studied ? "bg-marker" : "bg-wash"
                      }`
                }`}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** How tall the tallest bar is, in pixels. */
const BAR = 80;

/**
 * Cards coming due each day this week, as plain bars. Each day's count sits
 * on top of its own bar. (The counts used to stand in one row along the top
 * of the chart, so the number for a short bar hung far above it, beside the
 * number for the tallest.)
 */
function ComingUp({ counts }: { counts: number[] }) {
  const max = Math.max(1, ...counts);
  const today = new Date();
  return (
    <div className="flex items-end gap-3 sm:gap-4">
      {counts.map((n, i) => {
        const date = new Date(today);
        date.setDate(today.getDate() + i);
        const label =
          i === 0
            ? "Today"
            : date.toLocaleDateString(LOCALE, { weekday: "short" });
        const day = date.toLocaleDateString(LOCALE, { weekday: "long" });
        return (
          <div
            key={i}
            data-tip={
              n
                ? `${n} ${plural(n, "card comes", "cards come")} due ${
                    i === 0 ? "later today" : `on ${day}`
                  }`
                : `Nothing due ${i === 0 ? "later today" : `on ${day}`}`
            }
            className="flex w-9 flex-col items-center gap-1.5"
          >
            {/* Room for the tallest bar and the count that stands on it. */}
            <div className="flex h-26 w-full flex-col items-center justify-end gap-1.5">
              {n > 0 && (
                <span className="tnum text-caption text-pencil">{n}</span>
              )}
              <div
                className={`w-full shrink-0 rounded-[4px] ${n ? "bg-ink" : "bg-wash"}`}
                style={{
                  height: n ? Math.max(8, Math.round((n / max) * BAR)) : 4,
                }}
              />
            </div>
            <span
              className={`text-caption ${
                i === 0 ? "font-bold text-ink" : "text-pencil"
              }`}
            >
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export default function Progress() {
  usePageMeta({ title: "Progress - Lumi AI", path: "/progress" });
  const { classes, cards, byClass, overall, loading, error, refetch, now } =
    useStudy();
  const { days, streak, unsure } = useActivity();
  const quizzes = useQuizzes();

  const upcoming = useMemo(() => forecast(cards, 7, now), [cards, now]);
  const longTerm = useMemo(
    () =>
      cards.filter((c) => (c.srs?.interval_days ?? 0) >= LONG_TERM_DAYS).length,
    [cards]
  );
  const tests = quizzes.data ?? [];
  const average = tests.length
    ? Math.round(
        tests.reduce((sum, q) => sum + (Number(q.score?.percentage) || 0), 0) /
          tests.length
      )
    : null;
  const classNameOf = (id: string) =>
    classes.find((c) => c.id === id)?.name ?? "Class";

  if (loading) return <PageSpinner label="Loading your progress" />;

  if (error) {
    return (
      <div className="page-column">
        <h1 className="text-heading font-bold lg:text-display">Progress</h1>
        <p className="mt-3 text-lead text-pencil">
          Couldn't load your progress. Check your connection, then try again.
        </p>
        <div className="mt-6">
          <Button variant="soft" onClick={refetch}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const nothingYet = days.size === 0 && overall.studied === 0;

  return (
    <div className="page-column">
      <h1 className="text-heading font-bold lg:text-display">Progress</h1>

      {nothingYet ? (
        <>
          <p className="mt-3 max-w-xl text-lead text-pencil">
            Review a few cards and this page fills in: your streak, what you
            remember, and what's coming up.
          </p>
          <div className="mt-7">
            <Button to="/today">Go to Today</Button>
          </div>
        </>
      ) : (
        <>
          <section className="mt-10" aria-label="Streak">
            {unsure ? (
              // Not a number worked out from part of the days.
              <>
                <h2 className="text-title font-bold">Streak</h2>
                <p className="mt-1 text-body text-pencil">
                  Some of your study days couldn't be read just now, so the
                  streak isn't shown. The days below may be missing some.
                </p>
              </>
            ) : (
              <>
                <h2 className="tnum text-title font-bold">
                  {streak.current} day streak
                </h2>
                <p className="tnum mt-1 text-body text-pencil">
                  {streak.current === 0
                    ? "Study today to start one."
                    : streak.doneToday
                      ? "Today is done."
                      : "Study today to keep it."}{" "}
                  Your longest is {streak.longest}{" "}
                  {plural(streak.longest, "day", "days")}.
                </p>
              </>
            )}
            <div className="mt-5 overflow-x-auto">
              <StudyDays days={days} />
            </div>
            <p className="mt-3 text-caption text-pencil">
              The last {WEEKS} weeks. A highlighted square is a day you studied.
            </p>
          </section>

          <section className="mt-14" aria-label="Memory">
            <h2 className="tnum text-title font-bold">
              {overall.remembered} of {overall.total}{" "}
              {plural(overall.total, "card", "cards")} in memory
            </h2>
            <p className="tnum mt-1 text-body text-pencil">
              {longTerm > 0
                ? `${longTerm} ${plural(longTerm, "is", "are")} long-term: not due again for three weeks or more. `
                : ""}
              {overall.unseen > 0
                ? `${overall.unseen} ${plural(overall.unseen, "is", "are")} still new.`
                : ""}
            </p>
            <div className="mt-4 flex flex-col">
              {classes.map((row, i) => {
                const memory = byClass.get(row.id);
                if (!memory || memory.total === 0) return null;
                return (
                  <Link
                    key={row.id}
                    to={`/library/${row.id}`}
                    className="-mx-3 flex flex-col gap-0.5 rounded-control px-3 py-2.5 transition-colors duration-100 hover:bg-wash active:bg-wash sm:flex-row sm:items-baseline sm:justify-between sm:gap-6"
                  >
                    <span className="text-lead font-semibold text-ink">
                      <Highlight
                        fill={memory.fill}
                        soft={memory.soft}
                        delay={150 + i * 80}
                      >
                        {row.name}
                      </Highlight>
                    </span>
                    <span className="tnum shrink-0 text-body text-pencil">
                      {memory.remembered} of {memory.total}
                    </span>
                  </Link>
                );
              })}
            </div>
          </section>

          <section className="mt-14" aria-label="Coming up">
            <h2 className="text-title font-bold">Coming up</h2>
            <p className="mt-1 text-body text-pencil">
              Cards that come due over the next week, if you keep up.
            </p>
            {upcoming.some((n) => n > 0) ? (
              <div className="mt-5 overflow-x-auto">
                <ComingUp counts={upcoming} />
              </div>
            ) : (
              // Seven empty columns said nothing, and looked like a chart
              // that had failed to load.
              <p className="mt-4 text-body text-ink">
                {cards.some((c) => c.srs)
                  ? "Nothing comes due in the next week."
                  : "Nothing is scheduled. A card gets its next date the first time you review it."}
              </p>
            )}
          </section>

          {tests.length > 0 && (
            <section className="mt-14" aria-label="Practice tests">
              <h2 className="tnum text-title font-bold">
                {tests.length} practice {plural(tests.length, "test", "tests")},{" "}
                {average}% on average
              </h2>
              <div className="mt-3 flex flex-col">
                {tests.slice(0, 8).map((quiz, _i, shown) => (
                  <Link
                    key={quiz.id}
                    to={`/library/${quiz.class_id}/test?attempt=${quiz.id}`}
                    className="-mx-3 flex items-baseline justify-between gap-6 rounded-control px-3 py-2.5 transition-colors duration-100 hover:bg-wash active:bg-wash"
                  >
                    <span className="min-w-0 truncate text-lead text-ink">
                      {classNameOf(quiz.class_id)}
                    </span>
                    <span className="tnum flex shrink-0 gap-6 text-body text-pencil">
                      <span className="font-semibold text-ink">
                        {Math.round(Number(quiz.score?.percentage) || 0)}%
                      </span>
                      <span className="min-w-26 whitespace-nowrap text-right">
                        {datesFor(shown.map((q) => q.created_at))(
                          quiz.created_at
                        )}
                      </span>
                    </span>
                  </Link>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
