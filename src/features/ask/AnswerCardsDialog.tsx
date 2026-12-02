import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useCreateClass, useCreateDeck, useDecks } from "@data/queries";
import { GenerationError, generateCardsFromAnswer } from "@data/generate";
import { Button } from "@ui/Button";
import { Dialog } from "@ui/Dialog";
import { Input } from "@ui/Field";
import { sameName } from "@features/shared/format";

/** Stands for "a class that doesn't exist yet" in the list of classes. */
const NEW = "new";

export interface AnswerCardsAdded {
  classId: string;
  className: string;
  count: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** What was asked, and what Lumi answered. */
  question: string;
  answer: string;
  classes: { id: string; name: string }[];
  /** The class this conversation is about, when it is about one. */
  suggestedClassId?: string | null;
  onAdded: (added: AnswerCardsAdded) => void;
}

/**
 * Turn one of Lumi's answers into cards. The only thing to decide is which
 * class they belong to: how many cards the answer is worth is Lumi's call.
 */
export function AnswerCardsDialog({
  open,
  onClose,
  question,
  answer,
  classes,
  suggestedClassId = null,
  onAdded,
}: Props) {
  const group = useId();
  const decks = useDecks();
  const createClass = useCreateClass();
  const createDeck = useCreateDeck();
  const nameRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const [target, setTarget] = useState<string>(NEW);
  const [name, setName] = useState("");
  const [stage, setStage] = useState<"writing" | "saving" | null>(null);
  const [written, setWritten] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const suggested = classes.find((c) => c.id === suggestedClassId);
    setTarget(suggested?.id ?? classes[0]?.id ?? NEW);
    setName("");
    setStage(null);
    setWritten(0);
    setError(null);
    // Reset only when the dialog opens, not while it is being used.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => () => abort.current?.abort(), []);

  // What the chosen class already holds, so the new cards cover new ground.
  const existing = useMemo(
    () =>
      target === NEW
        ? []
        : (decks.data ?? [])
            .filter((d) => d.class_id === target)
            .flatMap((d) => d.cards)
            .filter((c) => !c.deleted)
            .map((c) => c.front),
    [decks.data, target]
  );

  const busy = stage !== null;
  const newName = name.trim();
  const className =
    target === NEW
      ? newName
      : (classes.find((c) => c.id === target)?.name ?? "");

  const run = async () => {
    if (!className) {
      setError(
        classes.length > 0
          ? "Give the new class a name."
          : "Give the class a name."
      );
      nameRef.current?.focus();
      return;
    }
    // A new class named like one that exists would make a second of it.
    const taken =
      target === NEW ? classes.find((c) => sameName(c.name, className)) : null;
    if (taken) {
      setError(
        `You already have a class called ${taken.name}. Choose it above.`
      );
      nameRef.current?.focus();
      return;
    }
    const ac = new AbortController();
    abort.current = ac;
    setError(null);
    setWritten(0);
    setStage("writing");
    try {
      const cards = await generateCardsFromAnswer({
        className,
        question,
        answer,
        existing,
        signal: ac.signal,
        onCount: setWritten,
      });
      setStage("saving");
      // The class is only made once there are cards to put in it.
      let classId = target;
      if (target === NEW) {
        classId = (await createClass.mutateAsync({ name: className })).id;
        // It exists from here on, whatever happens to the cards. Chosen now,
        // so that trying again after a failed save writes into it: left on
        // "new class", a second try made a second class of the same name.
        setTarget(classId);
      }
      await createDeck.mutateAsync({
        classId,
        cards,
        sources: ["A chat with Lumi"],
        style: "chat",
      });
      onAdded({ classId, className, count: cards.length });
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

  const cancel = () => {
    if (busy) abort.current?.abort();
    else onClose();
  };

  const row =
    "relative flex h-10 items-center gap-3 rounded-control px-2 text-body text-ink pointer-coarse:h-11";
  // Enter in a name field starts the work, the same as the button.
  const onEnter = (e: React.KeyboardEvent) => {
    if (e.key === "Enter" && !busy) {
      e.preventDefault();
      void run();
    }
  };
  const mark = (on: boolean) =>
    `flex size-5 shrink-0 items-center justify-center rounded-full transition-colors duration-100 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink ${
      on ? "bg-ink" : "bg-rule"
    }`;
  const dot = (on: boolean) =>
    `size-2 rounded-full ${on ? "bg-paper" : "bg-transparent"}`;

  return (
    <Dialog
      open={open}
      onClose={cancel}
      title="Make cards from this answer"
      description="Lumi writes a card for each idea worth keeping. They come back in your reviews before you forget them."
      width="md"
      locked={busy}
      footer={
        <>
          <Button variant="quiet" onClick={cancel}>
            {busy ? "Stop" : "Cancel"}
          </Button>
          <Button onClick={() => void run()} loading={busy}>
            {busy
              ? stage === "saving"
                ? "Saving"
                : written > 0
                  ? `Writing, ${written} so far`
                  : "Writing"
              : "Make cards"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        {classes.length > 0 ? (
          <fieldset disabled={busy} className="flex flex-col gap-1.5">
            <legend className="mb-1.5 text-caption font-semibold text-ink">
              Add them to
            </legend>
            <div className="-mx-2 flex max-h-52 flex-col overflow-y-auto">
              {classes.map((c) => {
                const on = target === c.id;
                return (
                  <label
                    key={c.id}
                    className={`${row} cursor-pointer hover:bg-wash active:bg-wash`}
                  >
                    <input
                      type="radio"
                      name={group}
                      className="peer sr-only"
                      checked={on}
                      onChange={() => {
                        setTarget(c.id);
                        setError(null);
                      }}
                    />
                    <span className={mark(on)}>
                      <span className={dot(on)} />
                    </span>
                    <span className="truncate">{c.name}</span>
                  </label>
                );
              })}
              {/* The last choice is a class that doesn't exist yet. Its name
                  is typed right in the row, so choosing it adds no new field
                  and the dialog keeps its height. */}
              <div className={row}>
                <label
                  // Stretched to the row's height and out to its edge, so the
                  // mark is as easy to hit as the rows above it.
                  className="-ml-2 -mr-3 flex cursor-pointer items-center self-stretch pl-2 pr-3"
                  onClick={(e) => {
                    // A click on the mark goes on to the name. The click the
                    // browser passes to the radio itself is left alone, and so
                    // is one made by the arrow keys, or they would be stuck
                    // in the text field.
                    if (e.target instanceof HTMLInputElement) return;
                    requestAnimationFrame(() => nameRef.current?.focus());
                  }}
                >
                  <input
                    type="radio"
                    name={group}
                    className="peer sr-only"
                    aria-label="A new class"
                    checked={target === NEW}
                    onChange={() => {
                      setTarget(NEW);
                      setError(null);
                    }}
                  />
                  <span className={mark(target === NEW)}>
                    <span className={dot(target === NEW)} />
                  </span>
                </label>
                {/* Reached with Tab only once it is the choice, so tabbing
                    past it never changes which class was picked. */}
                <input
                  ref={nameRef}
                  type="text"
                  value={name}
                  tabIndex={target === NEW ? 0 : -1}
                  onChange={(e) => {
                    setName(e.target.value);
                    setTarget(NEW);
                    setError(null);
                  }}
                  onClick={() => setTarget(NEW)}
                  onKeyDown={onEnter}
                  placeholder="A new class"
                  aria-label="Name of the new class"
                  enterKeyHint="go"
                  maxLength={80}
                  autoComplete="off"
                  className="h-9 min-w-0 flex-1 rounded-control bg-wash px-3 text-field text-ink transition-[background-color,box-shadow] duration-100 focus:bg-paper focus:shadow-[inset_0_0_0_2px_var(--color-ink)] disabled:text-faint pointer-coarse:h-10"
                />
              </div>
            </div>
          </fieldset>
        ) : (
          <Input
            ref={nameRef}
            label="Class"
            hint="Cards are kept in a class. Name one for this subject, and add your notes to it whenever you like."
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            onKeyDown={onEnter}
            enterKeyHint="go"
            placeholder="Organic Chemistry"
            maxLength={80}
            autoComplete="off"
            disabled={busy}
            data-autofocus
          />
        )}

        {/* One line that is always there, so the dialog doesn't change height
            (and jump) when work starts or an error comes back. */}
        <p
          role={error ? "alert" : "status"}
          className={`min-h-11 text-body sm:min-h-6 ${error ? "text-red" : "text-pencil"}`}
        >
          {error ??
            (busy
              ? "Reading the answer and writing the cards."
              : "This takes a few seconds.")}
        </p>
      </div>
    </Dialog>
  );
}
