import { useState } from "react";
import { Link } from "react-router-dom";
import { Trash } from "@phosphor-icons/react";
import { useDeleteQuiz } from "@data/queries";
import type { ClassRow, QuizRow } from "@data/types";
import { Button, IconButton } from "@ui/Button";
import { ConfirmDialog } from "@ui/Dialog";
import { toast } from "@ui/Toast";
import { datesFor, quizSources, sourceNames } from "@features/shared/format";

interface Props {
  classRow: ClassRow;
  quizzes: QuizRow[];
  /** A test needs something to draw on: material or cards. */
  canTest: boolean;
  /** Whether the list of past tests has been read. Until it has, an empty
   *  list is not "no tests". */
  state: "read" | "reading" | "failed";
  onRetry: () => void;
  /** Set up a new test (a dialog on the class's page). */
  onNew: () => void;
}

export function TestsTab({
  classRow,
  quizzes,
  canTest,
  state,
  onRetry,
  onNew,
}: Props) {
  const deleteQuiz = useDeleteQuiz();
  const [removing, setRemoving] = useState<QuizRow | null>(null);

  const confirmRemove = async () => {
    const quiz = removing;
    setRemoving(null);
    if (!quiz) return;
    try {
      await deleteQuiz.mutateAsync(quiz.id);
    } catch {
      toast("Couldn't delete the test. Try again.");
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-body text-pencil">
          {quizzes.length === 0
            ? "A practice test checks whether you can use an idea, not only recognize it. Written answers are marked on meaning."
            : "Open a past test to see every question with its explanation."}
        </p>
        <Button onClick={onNew} disabled={!canTest}>
          New practice test
        </Button>
      </div>
      {!canTest && (
        <p className="mt-3 text-body text-pencil">
          Add material or cards to this class first.
        </p>
      )}
      {state === "failed" && (
        <p
          role="alert"
          className="mt-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-body text-ink"
        >
          Couldn't load your past tests.
          <Button variant="quiet" size="sm" onClick={onRetry}>
            Try again
          </Button>
        </p>
      )}

      {quizzes.length > 0 && (
        <ul className="mt-5 flex flex-col">
          {quizzes.map((quiz) => {
            const score = quiz.score;
            const count =
              score?.totalQuestions ?? quiz.quiz_data?.questions?.length ?? 0;
            const from = sourceNames(quizSources(quiz.quiz_data));
            return (
              <li
                key={quiz.id}
                className="flex items-center gap-2 rounded-control pr-1 transition-colors duration-100 hover:bg-wash active:bg-wash"
              >
                <Link
                  to={`/library/${classRow.id}/test?attempt=${quiz.id}`}
                  className="flex min-h-14 min-w-0 flex-1 items-center gap-4 rounded-control px-3 py-2"
                >
                  <span className="min-w-0 flex-1">
                    <span className="tnum block text-lead text-ink">
                      {score?.correctCount ?? 0} of {count} correct
                    </span>
                    {/* What it was written from, where that was recorded. */}
                    {from && (
                      <span className="block truncate text-caption text-pencil">
                        From {from}
                      </span>
                    )}
                  </span>
                  <span className="w-20 shrink-0 text-right text-body capitalize text-pencil max-sm:hidden">
                    {quiz.quiz_data?.difficulty ?? ""}
                  </span>
                  <span className="tnum w-14 shrink-0 text-right text-body font-semibold text-ink">
                    {Math.round(score?.percentage ?? 0)}%
                  </span>
                  <span className="tnum min-w-26 shrink-0 whitespace-nowrap text-right text-body text-pencil">
                    {datesFor(quizzes.map((q) => q.created_at))(
                      quiz.created_at
                    )}
                  </span>
                </Link>
                <IconButton
                  label="Delete this test"
                  tone="danger"
                  size="sm"
                  onClick={() => setRemoving(quiz)}
                >
                  <Trash size={18} />
                </IconButton>
              </li>
            );
          })}
        </ul>
      )}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        title="Delete this test?"
        message="The questions and your answers will be removed."
        confirmLabel="Delete test"
        danger
      />
    </div>
  );
}
