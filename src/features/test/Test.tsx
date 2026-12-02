import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { motion } from "framer-motion";
import {
  useCreateDeck,
  useFiles,
  useQuizzes,
  useSaveQuiz,
  useStudy,
} from "@data/queries";
import { gradeWritten, type Difficulty } from "@data/generate";
import type { QuizQuestion, QuizResult, QuizScore } from "@data/types";
import { Button } from "@ui/Button";
import { ConfirmDialog } from "@ui/Dialog";
import { Focus } from "@ui/Focus";
import { Highlight } from "@ui/Highlight";
import { PageSpinner } from "@ui/PageSpinner";
import { Spinner } from "@ui/Spinner";
import { toast } from "@ui/Toast";
import { glide, pop } from "@ui/motion";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { useUrlState } from "@shared/hooks/useUrlState";
import { useBack } from "@app/origin";
import { plural, quizSources, sourceNames } from "@features/shared/format";

import {
  answered,
  correctText,
  givenText,
  isWritten,
  type Answers,
} from "./answers";
import { readDraft, writeDraft, type Draft } from "./draft";
import { NewTestDialog } from "./NewTestDialog";

/* ── One question ────────────────────────────────────────────────────────── */

function Question({
  question,
  value,
  onChange,
}: {
  question: QuizQuestion;
  value: number | string | undefined;
  onChange: (v: number | string) => void;
}) {
  return (
    <motion.div
      key={question.id}
      initial={{ opacity: 0, x: 16 }}
      animate={{ opacity: 1, x: 0 }}
      transition={pop}
    >
      {/* The question is this screen's heading. */}
      <h1 className="text-[1.375rem] leading-8 font-medium text-ink sm:text-[1.5rem] sm:leading-9">
        {question.question}
      </h1>

      {isWritten(question) ? (
        <textarea
          autoFocus
          value={typeof value === "string" ? value : ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Write your answer in a sentence or two"
          aria-label="Your answer"
          className="read mt-6 min-h-36 w-full rounded-control bg-(--soft) p-4 text-ink transition-[background-color,box-shadow] duration-100 focus:bg-paper focus:shadow-[inset_0_0_0_2px_var(--color-ink)]"
        />
      ) : (
        <div role="radiogroup" className="mt-6 flex flex-col gap-2">
          {(question.options ?? []).map((option, i) => {
            const selected = value === i;
            return (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => onChange(i)}
                className={`flex min-h-14 items-center gap-4 rounded-control px-4 py-3 text-left transition-[background-color,box-shadow] duration-100 ${
                  selected
                    ? "bg-paper shadow-[inset_0_0_0_2px_var(--color-ink)]"
                    : "bg-(--soft) hover:bg-rule active:bg-rule"
                }`}
              >
                <span
                  className={`tnum flex size-7 shrink-0 items-center justify-center rounded-full text-caption font-bold ${
                    selected ? "bg-ink text-paper" : "bg-paper text-pencil"
                  }`}
                >
                  {i + 1}
                </span>
                <span className="read text-ink">{option}</span>
              </button>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

/* ── Results ─────────────────────────────────────────────────────────────── */

function Results({
  questions,
  score,
  saved,
  saving,
  onSave,
  onNew,
  onDone,
  onMissedToCards,
  cardsBusy,
  cardsDone,
  cardsHave,
  from,
}: {
  questions: QuizQuestion[];
  score: QuizScore;
  /** The files the test was written from, named. "" when not known. */
  from: string;
  saved: boolean;
  /** The attempt is being saved again. */
  saving: boolean;
  /** Save an attempt that did not save. */
  onSave: () => void;
  onNew: () => void;
  onDone: () => void;
  onMissedToCards: () => void;
  cardsBusy: boolean;
  /** The missed questions were turned into cards just now. */
  cardsDone: boolean;
  /** They were cards already (made on an earlier visit, say). */
  cardsHave: boolean;
}) {
  const missed = score.totalQuestions - score.correctCount;
  return (
    <div className="pt-6 lg:pt-10">
      <h1 className="tnum text-heading font-bold lg:text-display">
        {score.correctCount} of {score.totalQuestions} correct
      </h1>
      <p className="tnum mt-3 text-lead text-pencil">
        {Math.round(score.percentage)}% of the points.
        {!saved ? " This attempt couldn't be saved." : ""}
      </p>
      {from && (
        <p className="mt-1 text-body text-pencil wrap-anywhere">
          Written from {from}
        </p>
      )}

      <div className="mt-7 flex flex-wrap gap-2">
        {!saved && (
          <Button variant="soft" loading={saving} onClick={onSave}>
            Save this attempt
          </Button>
        )}
        {missed > 0 && (
          <Button
            variant="mark"
            onClick={onMissedToCards}
            loading={cardsBusy}
            disabled={cardsDone || cardsHave}
          >
            {cardsDone
              ? "Added to your cards"
              : cardsHave
                ? "Already in your cards"
                : `Turn the ${missed} you missed into cards`}
          </Button>
        )}
        <Button variant="soft" onClick={onNew}>
          New test
        </Button>
        <Button variant="quiet" onClick={onDone}>
          Done
        </Button>
      </div>

      <ol className="mt-12 flex flex-col gap-10">
        {questions.map((q, i) => {
          const r = score.results[String(q.id)];
          if (!r) return null;
          const yours = givenText(q, r.userAnswer);
          return (
            <li key={q.id}>
              <p className="tnum text-body text-pencil">
                Question {i + 1}
                {r.isCorrect ? "" : ", missed"}
              </p>
              <h2 className="mt-1 text-[1.25rem] leading-8 font-medium text-ink">
                {q.question}
              </h2>

              {!r.isCorrect && (
                <p className="read mt-3 text-red">
                  <span className="font-sans text-body font-semibold">
                    You answered{" "}
                  </span>
                  {yours ? (
                    <span className="line-through">{yours}</span>
                  ) : (
                    <span className="font-sans text-body">nothing</span>
                  )}
                </p>
              )}

              {/* Highlighted means you knew it, the same as everywhere else.
                  A missed question shows the answer plainly instead. */}
              <p className="read mt-3 text-ink">
                {r.isCorrect ? (
                  <Highlight delay={150 + i * 40}>{correctText(q)}</Highlight>
                ) : (
                  <>
                    <span className="font-sans text-body font-semibold">
                      Answer{" "}
                    </span>
                    {correctText(q)}
                  </>
                )}
              </p>

              {r.feedback && (
                <p className="mt-3 text-body text-ink">{r.feedback}</p>
              )}
              {q.explanation && q.explanation !== correctText(q) && (
                <p className="mt-2 text-body text-pencil">{q.explanation}</p>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/* ── The screen ──────────────────────────────────────────────────────────── */

/**
 * A test is set up and written in a dialog (NewTestDialog), on the class's
 * page or over a finished test. This screen opens with the test already
 * written: it is where the test is taken, marked and read afterwards.
 */
type Phase = "opening" | "taking" | "marking" | "results";

export default function Test() {
  const { classId = "" } = useParams();
  const { params, set: setUrl } = useUrlState();
  const attemptId = params.get("attempt");
  const navigate = useNavigate();
  const { classes, cards, loading, error, refetch } = useStudy();
  const allFiles = useFiles();
  const quizzes = useQuizzes();
  const saveQuiz = useSaveQuiz();
  const createDeck = useCreateDeck();

  const classRow = classes.find((c) => c.id === classId) ?? null;
  usePageMeta({
    title: classRow
      ? `Practice test, ${classRow.name} - Lumi AI`
      : "Practice test - Lumi AI",
    path: `/library/${classId}/test`,
  });

  const files = useMemo(
    () => (allFiles.data ?? []).filter((f) => f.class_id === classId),
    [allFiles.data, classId]
  );
  const classCards = useMemo(
    () => cards.filter((c) => c.classId === classId),
    [cards, classId]
  );
  const forTest = useMemo(
    () => classCards.map((c) => ({ front: c.front, back: c.back })),
    [classCards]
  );

  // The test arrives as a draft: the one the dialog has just written, or
  // one a refresh found part-way through (it carries on from the same
  // question with the same answers). A past attempt opened by its address
  // shows that attempt instead.
  const [draft] = useState(() => (attemptId ? null : readDraft(classId)));
  const [phase, setPhase] = useState<Phase>(
    draft ? (draft.score ? "results" : "taking") : "opening"
  );
  const [questions, setQuestions] = useState<QuizQuestion[]>(
    draft?.questions ?? []
  );
  const [difficulty, setDifficulty] = useState<Difficulty>(
    draft?.difficulty ?? "medium"
  );
  const [sources, setSources] = useState<string[]>(draft?.sources ?? []);
  const [answers, setAnswers] = useState<Answers>(draft?.answers ?? {});
  const [index, setIndex] = useState(
    Math.min(draft?.index ?? 0, Math.max(0, (draft?.questions.length ?? 1) - 1))
  );
  const [score, setScore] = useState<QuizScore | null>(draft?.score ?? null);
  // Results still in the draft are ones that did not save.
  const [saved, setSaved] = useState(!draft?.score);
  const [leaving, setLeaving] = useState(false);
  const [confirmingFinish, setConfirmingFinish] = useState(false);
  const [settingUp, setSettingUp] = useState(false);
  const [cardsBusy, setCardsBusy] = useState(false);
  const [cardsDone, setCardsDone] = useState(false);
  const [savingAttempt, setSavingAttempt] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => () => abort.current?.abort(), []);
  // Which test is on screen, counted: it moves on when the screen is left
  // and when a new test takes the old one's place. A save that comes back
  // after that must not put its results' address over wherever the person
  // has gone (it used to pull them back onto the results).
  const showing = useRef(0);
  useEffect(
    () => () => {
      showing.current += 1;
    },
    []
  );

  // Keep the draft in step: while the test is being taken, and while its
  // results are on screen unsaved. Anything else has nothing to carry on
  // with.
  useEffect(() => {
    if (attemptId) return;
    const keep =
      phase === "taking" ||
      phase === "marking" ||
      (phase === "results" && !saved);
    writeDraft(
      classId,
      keep && questions.length
        ? { questions, difficulty, sources, answers, index, score }
        : null
    );
  }, [
    attemptId,
    classId,
    phase,
    questions,
    difficulty,
    sources,
    answers,
    index,
    score,
    saved,
  ]);

  // Opening a past attempt shows its results straight away.
  const attempt = useMemo(
    () => (quizzes.data ?? []).find((q) => q.id === attemptId) ?? null,
    [quizzes.data, attemptId]
  );
  useEffect(() => {
    if (!attempt) return;
    setQuestions(attempt.quiz_data?.questions ?? []);
    setSources(quizSources(attempt.quiz_data));
    setScore(attempt.score);
    setSaved(true);
    setCardsDone(false);
    setPhase("results");
  }, [attempt]);

  // Closing returns to wherever the test was opened from (the class, or
  // Progress for a past attempt opened there). Opened directly, it goes to
  // the class's tests.
  const { go: goBack } = useBack(`/library/${classId}?tab=tests`);
  const back = () => {
    writeDraft(classId, null);
    goBack();
  };
  const close = () => {
    if (phase === "taking" && Object.keys(answers).length > 0) {
      setLeaving(true);
    } else {
      abort.current?.abort();
      back();
    }
  };

  // A new test, set up over the results of the last one, takes its place.
  const begin = (made: Draft) => {
    showing.current += 1;
    setQuestions(made.questions);
    setDifficulty(made.difficulty);
    setSources(made.sources);
    setAnswers({});
    setIndex(0);
    setScore(null);
    setSaved(true);
    setCardsDone(false);
    setPhase("taking");
    window.scrollTo({ top: 0 });
    // The results that were on screen had an address of their own.
    if (attemptId) navigate(`/library/${classId}/test`, { replace: true });
  };

  const finish = async () => {
    if (!classRow) return;
    const ac = new AbortController();
    abort.current = ac;
    setPhase("marking");
    try {
      const grades = await gradeWritten(
        questions.filter(isWritten).map((q) => ({
          id: q.id,
          question: q.question,
          expected: String(q.correctAnswer),
          answer: String(answers[q.id] ?? ""),
        })),
        ac.signal
      );

      const results: Record<string, QuizResult> = {};
      let totalPoints = 0;
      let earnedPoints = 0;
      let correctCount = 0;
      for (const q of questions) {
        const user = answers[q.id];
        const grade = grades[q.id];
        const isCorrect = isWritten(q)
          ? !!grade?.correct
          : user !== undefined && Number(user) === Number(q.correctAnswer);
        totalPoints += q.points;
        if (isCorrect) {
          earnedPoints += q.points;
          correctCount += 1;
        }
        results[String(q.id)] = {
          userAnswer: user ?? null,
          isCorrect,
          correctAnswer: q.correctAnswer,
          explanation: q.explanation,
          question: q.question,
          type: q.type,
          options: q.options,
          points: q.points,
          ...(grade?.feedback ? { feedback: grade.feedback } : {}),
        };
      }
      const final: QuizScore = {
        totalPoints,
        earnedPoints,
        percentage: totalPoints ? (earnedPoints / totalPoints) * 100 : 0,
        correctCount,
        totalQuestions: questions.length,
        results,
      };
      setScore(final);
      setPhase("results");
      window.scrollTo({ top: 0 });

      await saveAttempt(final);
    } catch {
      // Marking was cancelled by leaving the page.
      setPhase("taking");
    }
  };

  // Saving the attempt, which can be asked for a second time. "This attempt
  // couldn't be saved" used to be the end of it: the result of a test that
  // took twenty minutes stayed in this tab and went nowhere else.
  const saveAttempt = async (final: QuizScore) => {
    if (!classRow || savingAttempt) return;
    setSavingAttempt(true);
    const mine = showing.current;
    try {
      const row = await saveQuiz.mutateAsync({
        classId: classRow.id,
        quiz: {
          questions,
          difficulty,
          numQuestions: questions.length,
          className: classRow.name,
          createdAt: new Date().toISOString(),
          // Which files it was written from, so the attempt can say so
          // when it is opened again.
          sources,
        },
        answers: answers as Record<string, unknown>,
        score: final,
      });
      // Saved all the same (it is in the list of tests), but this screen
      // has moved on. Results kept as unsaved are dropped, or coming back
      // would show them as unsaved and offer to save them a second time.
      // (A new test begun in the meantime has no result yet, and stays.)
      if (showing.current !== mine) {
        if (readDraft(classId)?.score) writeDraft(classId, null);
        return;
      }
      setSaved(true);
      // Saved, so there is nothing left to carry on with. (Results that
      // saved at the second try used to stay behind as a draft, and came
      // back later as an attempt that "couldn't be saved".)
      writeDraft(classId, null);
      // The results now have an address of their own, so a refresh shows
      // them again and not an empty screen.
      setUrl({ attempt: row.id });
    } catch {
      if (showing.current === mine) setSaved(false);
    } finally {
      setSavingAttempt(false);
    }
  };

  // The missed questions that are not cards yet. An attempt can be opened
  // again at any time, and each time it offered to turn the same questions
  // into cards once more: a second set of the same cards.
  const missedLeft = useMemo(() => {
    if (!score) return [];
    const have = new Set(classCards.map((c) => c.front.trim().toLowerCase()));
    return questions.filter(
      (q) =>
        !score.results[String(q.id)]?.isCorrect &&
        !have.has(q.question.trim().toLowerCase())
    );
  }, [questions, score, classCards]);
  const missedCount = score ? score.totalQuestions - score.correctCount : 0;

  const missedToCards = async () => {
    if (!classRow || !score) return;
    const missed = missedLeft;
    if (missed.length === 0) return;
    setCardsBusy(true);
    try {
      await createDeck.mutateAsync({
        classId: classRow.id,
        style: "missed",
        sources: ["Practice test"],
        cards: missed.map((q, i) => {
          const answer = correctText(q);
          const why =
            q.explanation && q.explanation !== answer
              ? ` ${q.explanation}`
              : "";
          return { id: i + 1, front: q.question, back: `${answer}${why}` };
        }),
      });
      setCardsDone(true);
      toast(
        `${missed.length} ${plural(missed.length, "card", "cards")} added. They'll show up in your next review.`
      );
    } catch {
      toast("Couldn't add the cards. Try again.");
    } finally {
      setCardsBusy(false);
    }
  };

  // After "Go back to it" the keyboard belongs to the question that was
  // left blank: in its answer box when it is a written one (which takes it
  // as it appears), and otherwise on the screen itself, where the number
  // keys choose. Left where the dialog handed it back, it sat on Skip for
  // now, and a space skipped the question again.
  const wentBack = useRef(false);
  useEffect(() => {
    if (confirmingFinish || !wentBack.current) return;
    wentBack.current = false;
    const box = document.querySelector<HTMLElement>("#content textarea");
    if (box && document.activeElement === box) return;
    (box ?? document.getElementById("content"))?.focus({
      preventScroll: true,
    });
  }, [confirmingFinish]);

  // Number keys pick an option, Enter moves on.
  const current = phase === "taking" ? questions[index] : undefined;
  const isLast = index === questions.length - 1;
  const unanswered = questions.filter((q) => !answered(q, answers));
  // A blank answer is allowed (it counts as missed), but never by accident.
  const tryFinish = () => {
    if (unanswered.length > 0) setConfirmingFinish(true);
    else void finish();
  };
  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      // Keys meant for an open dialog are not the question's.
      if (document.querySelector('[role="dialog"], [role="menu"]')) return;
      const typing = (e.target as HTMLElement)?.tagName === "TEXTAREA";
      if (!typing && !isWritten(current) && /^[1-9]$/.test(e.key)) {
        const i = Number(e.key) - 1;
        if (i < (current.options?.length ?? 0)) {
          setAnswers((a) => ({ ...a, [current.id]: i }));
          // When the keyboard is on an answer's row, it goes to the row
          // just chosen. Left on the row pressed before, the next Enter
          // took that row for the answer again, over the one the number
          // had chosen.
          const on = (e.target as HTMLElement | null)?.closest(
            '[role="radio"]'
          );
          (on?.parentElement?.children[i] as HTMLElement | undefined)?.focus();
        }
      }
      // Enter moves on, unless it is on a button of its own: there it
      // presses that button and nothing else. (On Next it used to move two
      // questions on, and on Close it moved one on behind the question
      // about leaving.) An answer's own row is the exception: Enter there
      // chooses it and moves on.
      const el = e.target as HTMLElement | null;
      const row = el?.closest('[role="radio"]') ?? null;
      const onButton = !!el?.closest("a, button") && !row;
      if (e.key === "Enter" && !typing && !onButton) {
        // On an answer's own row, Enter chooses that row first. (It used to
        // move on with whatever was chosen before, and the row under the
        // keyboard was never recorded.)
        let now = answers;
        if (row?.parentElement && !isWritten(current)) {
          const i = Array.prototype.indexOf.call(
            row.parentElement.children,
            row
          );
          if (i >= 0) {
            now = { ...answers, [current.id]: i };
            setAnswers(now);
          }
        }
        if (answered(current, now)) {
          // The key is spent here: it must not also press the row again,
          // or start a new line in the next question's answer box.
          e.preventDefault();
          if (!isLast) setIndex((n) => n + 1);
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, answers, isLast]);

  if (loading || allFiles.isPending || (attemptId && quizzes.isPending)) {
    return (
      <Focus closeLabel="Close" onClose={close}>
        <PageSpinner label="Opening the test" />
      </Focus>
    );
  }

  // Before "This class isn't here": with the classes unread, none is here.
  const filesUnread = allFiles.isError && allFiles.data === undefined;
  if (error || filesUnread) {
    return (
      <Focus closeLabel="Close" onClose={close}>
        <div className="max-w-xl pt-6 lg:pt-10">
          <h1 className="text-heading font-bold lg:text-display">
            Couldn't load this class
          </h1>
          <p className="mt-3 text-lead text-pencil">
            Check your connection, then try again.
          </p>
          <div className="mt-7 flex flex-wrap gap-2">
            <Button
              onClick={() => {
                refetch();
                void allFiles.refetch();
              }}
            >
              Try again
            </Button>
            <Button variant="soft" to="/library">
              Go to the library
            </Button>
          </div>
        </div>
      </Focus>
    );
  }

  if (!classRow) {
    return (
      <Focus closeLabel="Close" onClose={() => navigate("/library")}>
        <div className="max-w-xl pt-6 lg:pt-10">
          <h1 className="text-heading font-bold lg:text-display">
            This class isn't here
          </h1>
          <p className="mt-3 text-lead text-pencil">
            It may have been deleted, or the link is wrong.
          </p>
          <div className="mt-7">
            <Button to="/library">Go to the library</Button>
          </div>
        </div>
      </Focus>
    );
  }

  // Nothing to show: no test waiting to be taken, and no attempt by that
  // address. A test is set up on the class's page, so that is where this
  // goes: with the dialog open when a new test is what was asked for.
  if (phase === "opening") {
    if (attemptId && attempt) {
      // Found: its results are on their way (see the effect above).
      return (
        <Focus closeLabel="Close" onClose={close}>
          <PageSpinner label="Opening your results" />
        </Focus>
      );
    }
    return (
      <Navigate
        to={`/library/${classId}?tab=tests${attemptId ? "" : "&new=test"}`}
        replace
      />
    );
  }

  return (
    <Focus
      closeLabel="Close"
      onClose={close}
      bar={
        phase === "taking" && (
          <>
            <div
              className="h-1.5 flex-1 overflow-hidden rounded-full bg-rule"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={questions.length}
              aria-valuenow={index + 1}
              aria-label="Test progress"
            >
              <motion.div
                className="h-full origin-left rounded-full bg-ink"
                initial={false}
                animate={{ scaleX: (index + 1) / questions.length }}
                transition={glide}
              />
            </div>
            <span className="tnum w-16 shrink-0 text-right text-body text-pencil">
              {index + 1} of {questions.length}
            </span>
          </>
        )
      }
    >
      {phase === "marking" && (
        <div className="max-w-xl pt-6 lg:pt-10" aria-live="polite">
          <h1 className="flex items-center gap-3 text-heading font-bold lg:text-display">
            <Spinner size={22} />
            Marking your answers
          </h1>
          <p className="mt-3 text-lead text-pencil">
            Written answers are read for meaning, so this takes a few seconds.
          </p>
        </div>
      )}

      {phase === "taking" && current && (
        <div className="flex flex-1 flex-col pt-2 sm:pt-6">
          {/* Room for a question and four options, so that Next sits in the
              same place from one question to the next. */}
          <div className="sm:min-h-96">
            <Question
              key={current.id}
              question={current}
              value={answers[current.id]}
              onChange={(v) => setAnswers((a) => ({ ...a, [current.id]: v }))}
            />
          </div>
          {/* On a phone the row is at the foot of the screen, under the
              thumb, and stays there while a long question scrolls behind
              it. */}
          <div className="mt-8 flex items-center justify-between gap-3 bg-paper max-sm:sticky max-sm:bottom-0 max-sm:-mx-5 max-sm:mt-auto max-sm:-mb-[max(1.25rem,env(safe-area-inset-bottom))] max-sm:px-5 max-sm:pt-3 max-sm:pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            <Button
              variant="quiet"
              onClick={() => setIndex((n) => Math.max(0, n - 1))}
              disabled={index === 0}
            >
              Back
            </Button>
            {isLast ? (
              <Button size="lg" onClick={tryFinish}>
                Finish test
              </Button>
            ) : answered(current, answers) ? (
              <Button size="lg" onClick={() => setIndex((n) => n + 1)}>
                Next
              </Button>
            ) : (
              <Button
                size="lg"
                variant="soft"
                onClick={() => setIndex((n) => n + 1)}
              >
                Skip
              </Button>
            )}
          </div>
        </div>
      )}

      {phase === "results" && score && (
        <Results
          questions={questions}
          score={score}
          from={sourceNames(sources)}
          saved={saved}
          saving={savingAttempt}
          onSave={() => void saveAttempt(score)}
          onNew={() => setSettingUp(true)}
          onDone={back}
          onMissedToCards={() => void missedToCards()}
          cardsBusy={cardsBusy}
          cardsDone={cardsDone}
          cardsHave={missedCount > 0 && missedLeft.length === 0}
        />
      )}

      <NewTestDialog
        open={settingUp}
        onClose={() => setSettingUp(false)}
        classRow={classRow}
        files={files}
        cards={forTest}
        onReady={begin}
      />

      <ConfirmDialog
        open={confirmingFinish}
        onClose={() => {
          // "Go back to them": jump to the first question left blank.
          wentBack.current = true;
          setConfirmingFinish(false);
          const first = questions.findIndex((q) => !answered(q, answers));
          if (first >= 0) setIndex(first);
        }}
        onConfirm={() => {
          setConfirmingFinish(false);
          void finish();
        }}
        title={`Finish with ${unanswered.length} unanswered?`}
        message={`${unanswered.length === 1 ? "It" : "They"}'ll be marked as missed. You can turn missed questions into cards afterwards.`}
        confirmLabel="Finish test"
        cancelLabel={
          unanswered.length === 1 ? "Go back to it" : "Go back to them"
        }
      />

      <ConfirmDialog
        open={leaving}
        onClose={() => setLeaving(false)}
        onConfirm={() => {
          setLeaving(false);
          back();
        }}
        title="Leave the test?"
        message="Your answers so far won't be saved."
        confirmLabel="Leave"
        cancelLabel="Keep going"
      />
    </Focus>
  );
}
