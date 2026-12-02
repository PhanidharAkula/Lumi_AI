import { LumiStoppedNote, useLumiStopped } from "@features/shared/LumiStopped";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCreateDeck } from "@data/queries";
import {
  GenerationError,
  generateCards,
  leftOutLine,
  readable,
  type Stage,
} from "@data/generate";
import type { ClassRow, FileRow } from "@data/types";
import { Button } from "@ui/Button";
import { Choice } from "@ui/Choice";
import { Dialog } from "@ui/Dialog";
import { Input } from "@ui/Field";
import { toast } from "@ui/Toast";
import { FilePicker } from "./FilePicker";

interface Props {
  open: boolean;
  onClose: () => void;
  classRow: ClassRow;
  files: FileRow[];
  /** Fronts of the cards the class already has, so new ones don't repeat. */
  existing: string[];
  /** Files to tick when the dialog opens (e.g. the ones just uploaded). */
  preselect?: string[] | null;
  /** Called once the new set is saved, so the page can show what arrived. */
  onAdded: (added: AddedCards) => void;
}

export interface AddedCards {
  deckId: string;
  count: number;
  /** How many were asked for. Fewer come back when the material holds
   *  fewer ideas than that. */
  asked: number;
  /** The material was over the request budget, so a sample of it was read. */
  sampled: boolean;
  /** Set when there was no material: the topic the cards were written on,
   *  from general knowledge. */
  topic?: string;
}

/**
 * Ask Lumi for more cards: which material, how many, and what to focus on.
 *
 * A class with nothing Lumi can read gets a different dialog: the cards can
 * then only be about a topic the person names, and it says plainly that they
 * come from general knowledge and not from the course. (It used to offer to
 * write them "from the class name", with the topic optional.)
 */
export function AddCardsDialog({
  open,
  onClose,
  classRow,
  files,
  existing,
  preselect = null,
  onAdded,
}: Props) {
  const createDeck = useCreateDeck();
  const usable = useMemo(() => readable(files), [files]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [count, setCount] = useState(10);
  const [focus, setFocus] = useState("");
  const [stage, setStage] = useState<Stage | "saving" | null>(null);
  const [written, setWritten] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setPicked(new Set(preselect?.length ? preselect : usable.map((f) => f.id)));
    setFocus("");
    setError(null);
    setStage(null);
    setWritten(0);
    // Reset only when the dialog opens, not while it is being used.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => abort.current?.abort(), []);

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const busy = stage !== null;
  const byTopic = usable.length === 0;
  const topic = focus.trim();
  const ready = byTopic ? topic.length > 1 : picked.size > 0;

  const run = async () => {
    if (!ready) return;
    const ac = new AbortController();
    abort.current = ac;
    setError(null);
    setWritten(0);
    const chosen = usable.filter((f) => picked.has(f.id));
    let sampled = false;
    let used = chosen.map((f) => f.name);
    let leftOut: string[] = [];
    try {
      const cards = await generateCards({
        className: classRow.name,
        files: chosen,
        count,
        focus,
        existing,
        signal: ac.signal,
        onStage: setStage,
        onCount: setWritten,
        onSampled: () => {
          sampled = true;
        },
        onRead: (read) => {
          used = read.used;
          leftOut = read.leftOut;
        },
      });
      setStage("saving");
      const deck = await createDeck.mutateAsync({
        classId: classRow.id,
        cards,
        // Only the files the cards were written from.
        sources: used,
      });
      if (leftOut.length) toast(leftOutLine(leftOut));
      onAdded({
        deckId: deck.id,
        count: cards.length,
        asked: byTopic ? cards.length : count,
        sampled,
        topic: byTopic ? topic : undefined,
      });
      onClose();
    } catch (err) {
      if (!(err instanceof GenerationError && err.kind === "cancelled")) {
        setError(
          err instanceof GenerationError
            ? err.message
            : "Couldn't save the cards. Try again."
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
      title="Add cards"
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
                : stage === "saving"
                  ? "Saving"
                  : written > 0
                    ? `Writing, ${written} so far`
                    : "Writing"
              : `Make ${count} cards`}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <LumiStoppedNote />
        {usable.length > 0 ? (
          <FilePicker
            around="cards"
            label="From"
            files={usable}
            picked={picked}
            onToggle={toggle}
            disabled={busy}
          />
        ) : (
          <p className="text-body text-pencil">
            This class has no material Lumi can read. Name a topic and Lumi
            writes the cards from general knowledge, not from your course, so
            check them against what you were taught.
          </p>
        )}

        <Choice
          label="How many"
          value={count}
          onChange={setCount}
          disabled={busy}
          options={[
            { value: 10, label: "10" },
            { value: 20, label: "20" },
            { value: 30, label: "30" },
          ]}
        />

        <Input
          label={byTopic ? "Topic" : "Focus (optional)"}
          value={focus}
          onChange={(e) => {
            setFocus(e.target.value);
            setError(null);
          }}
          placeholder={
            byTopic
              ? "Photosynthesis, or the causes of the First World War"
              : "Chapter 5, or the topics on Friday's exam"
          }
          maxLength={200}
          disabled={busy}
          autoComplete="off"
          // Enter starts the work, like the button. On a phone the button is
          // behind the keyboard at this point, and the key says "go".
          enterKeyHint="go"
          onKeyDown={(e) => {
            if (e.key !== "Enter" || busy) return;
            e.preventDefault();
            void run();
          }}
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
              : byTopic && !busy && !ready
                ? "Name the topic to make cards on."
                : !busy && existing.length > 0
                  ? "New cards cover different ground from the ones you have."
                  : "This usually takes under a minute.")}
        </p>
      </div>
    </Dialog>
  );
}
