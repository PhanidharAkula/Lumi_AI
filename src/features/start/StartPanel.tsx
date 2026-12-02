import { useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Check, X } from "@phosphor-icons/react";
import { useAuth } from "@data/auth";
import { MAX_UPLOAD_BYTES, overTheLimit } from "@data/plan";
import {
  NotTheirs,
  uploadFile,
  useAddFileToCache,
  useCreateClass,
  useCreateDeck,
} from "@data/queries";
import { GenerationError, generateCards, readable } from "@data/generate";
import type { FileRow } from "@data/types";
import { Button, IconButton } from "@ui/Button";
import { Input } from "@ui/Field";
import { Spinner } from "@ui/Spinner";
import { toast } from "@ui/Toast";
import { FileDrop } from "@features/library/FileDrop";
import { fileSize, plural } from "@features/shared/format";

type Phase = "class" | "upload" | "reading" | "writing" | "saving";

const ORDER: Phase[] = ["class", "upload", "reading", "writing", "saving"];
const FIRST_DECK = 12;

function Step({
  state,
  children,
}: {
  state: "done" | "active" | "waiting";
  children: React.ReactNode;
}) {
  return (
    <li
      className={`flex items-center gap-3 text-lead ${
        state === "waiting" ? "text-faint" : "text-ink"
      } ${state === "active" ? "font-semibold" : ""}`}
    >
      <span className="flex size-5 shrink-0 items-center justify-center">
        {state === "done" ? (
          <Check size={18} weight="bold" />
        ) : state === "active" ? (
          <Spinner size={16} />
        ) : (
          <span className="size-1.5 rounded-full bg-faint" />
        )}
      </span>
      {children}
    </li>
  );
}

/**
 * The first screen a new person sees. Not a tour: one question, a place to
 * drop what they have, and a button. With files it ends with cards on
 * screen, written from those files. With none it makes the class and opens
 * it, ready for material: it used to write a deck from the class name alone,
 * so a class called "hh" came back with twelve cards on a subject nobody had
 * named, from no source at all.
 */
export function StartPanel() {
  const { userId, firstName } = useAuth();
  const navigate = useNavigate();
  const createClass = useCreateClass();
  const createDeck = useCreateDeck();
  const addFile = useAddFileToCache();

  const [name, setName] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase | null>(null);
  const [creating, setCreating] = useState(false);
  const [uploaded, setUploaded] = useState(0);
  const [written, setWritten] = useState(0);
  const abort = useRef<AbortController | null>(null);

  const addFiles = (incoming: File[]) => {
    // A file that is too big is turned away when it is chosen. Left to the
    // upload, it sat in the list looking accepted and was refused only after
    // the button had been pressed, part-way through making the class.
    for (const f of incoming)
      if (f.size > MAX_UPLOAD_BYTES) toast(overTheLimit(f.name));
    const fits = incoming.filter((f) => f.size <= MAX_UPLOAD_BYTES);
    setFiles((prev) => {
      const seen = new Set(prev.map((f) => `${f.name}:${f.size}`));
      return [...prev, ...fits.filter((f) => !seen.has(`${f.name}:${f.size}`))];
    });
  };

  const run = async (e: FormEvent) => {
    e.preventDefault();
    const className = name.trim();
    if (!className) {
      setError("Tell Lumi what the class is called.");
      return;
    }
    if (!userId || creating) return;

    // Nothing to write cards from. The class is made, and its page is where
    // the material goes in.
    if (files.length === 0) {
      setError(null);
      setCreating(true);
      try {
        const row = await createClass.mutateAsync({ name: className });
        navigate(`/library/${row.id}?tab=materials`, { replace: true });
      } catch {
        setCreating(false);
        setError(
          "Couldn't create the class. Check your connection and try again."
        );
      }
      return;
    }

    const ac = new AbortController();
    abort.current = ac;
    setError(null);
    setUploaded(0);
    setWritten(0);
    let classId: string | null = null;
    // Where to land if no cards come of it: on the material when that is
    // what needs seeing to, otherwise on the class.
    let land = "";

    try {
      setPhase("class");
      const row = await createClass.mutateAsync({ name: className });
      classId = row.id;

      const stored: FileRow[] = [];
      setPhase("upload");
      for (const file of files) {
        if (ac.signal.aborted) throw new GenerationError("cancelled", "");
        try {
          const saved = await uploadFile(userId, row.id, file);
          addFile(saved);
          stored.push(saved);
        } catch (err) {
          // They signed out while it was waiting its turn. Nobody is here
          // to be told, and nothing more of theirs is sent.
          if (err instanceof NotTheirs) return;
          toast(err instanceof Error ? err.message : "A file didn't upload.");
        }
        setUploaded((n) => n + 1);
      }

      // Cards come from what Lumi can read. With nothing readable there are
      // no cards to write, and the class page is where to add something that
      // is.
      const usable = readable(stored);
      if (usable.length === 0) {
        land = "?tab=materials";
        throw new GenerationError(
          "unreadable",
          stored.length > 0
            ? "Lumi can't read that kind of file, so there are no cards yet. Add notes, slides or a PDF."
            : "The files didn't upload, so there are no cards yet. Add them again here."
        );
      }

      const cards = await generateCards({
        className: row.name,
        files: usable,
        count: FIRST_DECK,
        signal: ac.signal,
        onStage: setPhase,
        onCount: setWritten,
      });

      setPhase("saving");
      await createDeck.mutateAsync({
        classId: row.id,
        cards,
        sources: stored.map((f) => f.name),
      });
      navigate(`/review?class=${row.id}`, { replace: true });
    } catch (err) {
      setPhase(null);
      const cancelled =
        err instanceof GenerationError && err.kind === "cancelled";
      if (classId) {
        // The class (and any uploads) exist. Land there rather than leave
        // someone on a form for something that's already been created.
        if (!cancelled) {
          toast(
            err instanceof GenerationError
              ? err.message
              : "Lumi couldn't write the cards. You can try again from the class."
          );
        }
        navigate(`/library/${classId}${land}`, { replace: true });
      } else if (!cancelled) {
        setError(
          "Couldn't create the class. Check your connection and try again."
        );
      }
    }
  };

  if (phase) {
    const at = ORDER.indexOf(phase);
    const stateOf = (p: Phase) =>
      ORDER.indexOf(p) < at ? "done" : p === phase ? "active" : "waiting";
    return (
      <div className="page-column" aria-live="polite">
        <h1 className="text-heading font-bold lg:text-display">
          Making your first cards
        </h1>
        <p className="mt-3 text-lead text-pencil">
          This takes about a minute. Stay on this page.
        </p>
        <ol className="mt-9 flex flex-col gap-4">
          <Step state={stateOf("class")}>Creating {name.trim()}</Step>
          <Step state={stateOf("upload")}>
            Uploading {files.length} {plural(files.length, "file", "files")}
            {phase === "upload" && (
              <span className="tnum font-normal text-pencil">
                {uploaded} of {files.length}
              </span>
            )}
          </Step>
          <Step state={stateOf("reading")}>Reading your material</Step>
          <Step state={stateOf("writing")}>
            Writing cards
            {phase === "writing" && written > 0 && (
              <span className="tnum font-normal text-pencil">
                {written} so far
              </span>
            )}
          </Step>
        </ol>
        <div className="mt-10">
          <Button variant="soft" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={run} className="page-column" noValidate>
      <h1 className="text-heading font-bold lg:text-display">
        {firstName
          ? `${firstName}, what are you studying?`
          : "What are you studying?"}
      </h1>
      <p className="mt-3 text-lead text-pencil">
        Name a class and add what you have for it: notes, slides, a reading.
        Lumi writes your first cards from them in about a minute, then brings
        each one back right before you'd forget it.
      </p>

      <div className="mt-9 flex flex-col gap-5">
        <Input
          label="Class"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          placeholder="Organic Chemistry"
          maxLength={80}
          autoComplete="off"
          autoFocus
          error={error}
        />

        <div className="flex flex-col gap-2">
          <FileDrop onFiles={addFiles} />
          {files.length > 0 ? (
            <ul className="flex flex-col">
              {files.map((f, i) => (
                <li
                  key={`${f.name}:${f.size}`}
                  className="flex h-11 items-center gap-3 text-body"
                >
                  <span className="min-w-0 flex-1 truncate text-ink">
                    {f.name}
                  </span>
                  <span className="tnum shrink-0 text-pencil">
                    {fileSize(f.size)}
                  </span>
                  <IconButton
                    label={`Remove ${f.name}`}
                    size="sm"
                    onClick={() =>
                      setFiles((prev) => prev.filter((_, j) => j !== i))
                    }
                  >
                    <X size={16} />
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-caption text-pencil">
              Nothing to hand? Create the class now and add your material when
              you have it.
            </p>
          )}
        </div>
      </div>

      <div className="mt-8">
        <Button type="submit" variant="mark" size="lg" loading={creating}>
          {files.length > 0 ? "Make my first cards" : "Create the class"}
        </Button>
      </div>
    </form>
  );
}
