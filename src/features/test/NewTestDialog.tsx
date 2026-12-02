import { LumiStoppedNote, useLumiStopped } from "@features/shared/LumiStopped";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  GenerationError,
  generateQuiz,
  leftOutLine,
  readable,
  type Difficulty,
  type Stage,
} from "@data/generate";
import type { ClassRow, FileRow } from "@data/types";
import { Button } from "@ui/Button";
import { Choice } from "@ui/Choice";
import { Dialog } from "@ui/Dialog";
import { toast } from "@ui/Toast";
import { plural } from "@features/shared/format";
import { FilePicker } from "@features/library/FilePicker";
import { newDraft, type Draft } from "./draft";

interface Props {
  open: boolean;
  onClose: () => void;
  classRow: ClassRow;
  /** Every file of the class; the ones Lumi can read are offered. */
  files: FileRow[];
  /** The class's cards: what a test is written from when there is nothing
   *  to read. */
  cards: { front: string; back: string }[];
  /** Called with the test once it is written, before the dialog closes. */
  onReady: (test: Draft) => void;
}

/**
 * Ask Lumi for a practice test: from which material, how many questions and
 * how hard. It is the same kind of dialog as the one that asks for cards,
 * with the same list of files to tick, and the test is written while it is
 * open. Only a finished test opens the screen it is taken on.
 *
 * (Setting up a test used to be a page of its own with no choice of files:
 * every file in the class went into every test.)
 */
export function NewTestDialog({
  open,
  onClose,
  classRow,
  files,
  cards,
  onReady,
}: Props) {
  const usable = useMemo(() => readable(files), [files]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [count, setCount] = useState(10);
  const [difficulty, setDifficulty] = useState<Difficulty>("medium");
  const [stage, setStage] = useState<Stage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setPicked(new Set(usable.map((f) => f.id)));
    setCount(10);
    setDifficulty("medium");
    setError(null);
    setStage(null);
    // Reset only when the dialog opens, not while it is being used.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => abort.current?.abort(), []);

  const toggle = (id: string) => {
    setError(null);
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const busy = stage !== null;
  const fromCards = usable.length === 0;
  const ready = fromCards ? cards.length > 0 : picked.size > 0;

  const run = async () => {
    if (!ready || busy) return;
    const ac = new AbortController();
    abort.current = ac;
    setError(null);
    setStage("reading");
    const chosen = usable.filter((f) => picked.has(f.id));
    let used = chosen.map((f) => f.name);
    let leftOut: string[] = [];
    let sampled = false;
    try {
      const questions = await generateQuiz({
        className: classRow.name,
        files: chosen,
        count,
        difficulty,
        cards,
        signal: ac.signal,
        onStage: setStage,
        onSampled: () => {
          sampled = true;
        },
        onRead: (read) => {
          used = read.used;
          leftOut = read.leftOut;
        },
      });
      // What the person should know before the first question: a file that
      // was left out, or material read in part.
      // (The test used to open with none of it said, and named every chosen
      // file as its source.)
      const notes = [
        leftOut.length ? leftOutLine(leftOut) : "",
        sampled
          ? "The material was long, so Lumi worked from a sample of it."
          : "",
      ].filter(Boolean);
      if (notes.length) toast(notes.join(" "));
      onReady(newDraft(questions, difficulty, used));
      onClose();
    } catch (err) {
      if (!(err instanceof GenerationError && err.kind === "cancelled")) {
        setError(
          err instanceof GenerationError
            ? err.message
            : "Couldn't make the test. Try again."
        );
      }
    } finally {
      setStage(null);
    }
  };

  // Paused for everyone, or turned off for this account, by an admin.
  const stopped = useLumiStopped();

  const cancel = () => {
    if (busy) abort.current?.abort();
    else onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={cancel}
      title="New practice test"
      width="md"
      locked={busy}
      footer={
        <>
          <Button variant="quiet" onClick={cancel}>
            {busy ? "Stop" : "Cancel"}
          </Button>
          <Button
            onClick={() => void run()}
            loading={busy}
            disabled={!ready || !!stopped}
          >
            {busy
              ? stage === "reading"
                ? "Reading"
                : "Writing"
              : "Start test"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <LumiStoppedNote />
        {fromCards ? (
          <p className="text-body text-pencil">
            {cards.length > 0
              ? `This class has no material Lumi can read, so the test is written from your ${cards.length} ${plural(cards.length, "card", "cards")}.`
              : "A practice test is written from a class's material or its cards, and this class has neither."}
          </p>
        ) : (
          <FilePicker
            label="From"
            files={usable}
            picked={picked}
            onToggle={toggle}
            disabled={busy}
          />
        )}

        <Choice
          label="Questions"
          value={count}
          onChange={setCount}
          disabled={busy}
          options={[10, 20, 30].map((n) => ({ value: n, label: String(n) }))}
        />
        <Choice
          label="Difficulty"
          value={difficulty}
          onChange={setDifficulty}
          disabled={busy}
          options={[
            { value: "easy", label: "Easy" },
            { value: "medium", label: "Medium" },
            { value: "hard", label: "Hard" },
          ]}
        />

        {/* One line that is always there, so the dialog doesn't change height
            (and jump) when work starts or an error comes back. */}
        <p
          role={error ? "alert" : "status"}
          className={`min-h-11 text-body sm:min-h-6 ${error ? "text-red" : "text-pencil"}`}
        >
          {error ??
            (stage === "reading"
              ? "Reading the material. Large files take a little longer."
              : stage === "writing"
                ? "Writing the questions."
                : !fromCards && !ready
                  ? "Choose at least one file to write the test from."
                  : "This usually takes under a minute.")}
        </p>
      </div>
    </Dialog>
  );
}
