import { useEffect, useState } from "react";
import { CaretDown, Check, Minus } from "@phosphor-icons/react";
import { Button } from "@ui/Button";
import { Dialog } from "@ui/Dialog";
import { Input } from "@ui/Field";
import { Spinner } from "@ui/Spinner";
import { plural } from "@features/shared/format";

interface ClassFile {
  id: string;
  name: string;
}

interface ClassItem {
  id: string;
  name: string;
  files?: ClassFile[];
}

interface Selection {
  selectedClasses: string[];
  selectedFiles: string[];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  classes?: ClassItem[];
  onSelectTags: (selection: Selection) => void;
  initialSelectedClasses?: string[];
  initialSelectedFiles?: string[];
  /**
   * Whether the classes and their files have been read. With no classes to
   * list, this is what tells "none yet" from "not read yet" and "could not
   * be read": all three used to say "You don't have any classes yet", which
   * is not something to tell a person whose classes failed to load.
   */
  material?: "known" | "loading" | "failed";
  /** Ask for the classes and files again. */
  onRetry?: () => void;
}

function Box({ state }: { state: "on" | "some" | "off" }) {
  return (
    <span
      className={`flex size-5 shrink-0 items-center justify-center rounded-[5px] transition-colors duration-100 ${
        state === "off" ? "bg-rule text-transparent" : "bg-ink text-paper"
      }`}
      aria-hidden="true"
    >
      {state === "some" ? (
        <Minus size={14} weight="bold" />
      ) : (
        <Check size={14} weight="bold" />
      )}
    </span>
  );
}

/**
 * Choose what Lumi reads before answering: whole classes or single files.
 * A class counts as selected when every file in it is.
 */
export default function SourcePicker({
  isOpen,
  onClose,
  classes = [],
  onSelectTags,
  initialSelectedClasses = [],
  initialSelectedFiles = [],
  material = "known",
  onRetry,
}: Props) {
  const [files, setFiles] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState("");

  // Re-seed each time the picker opens: start from the saved files, add every
  // file of a class that was selected as a whole, and open those classes.
  useEffect(() => {
    if (!isOpen) return;
    const next = new Set(initialSelectedFiles);
    const expanded = new Set<string>();
    for (const c of classes) {
      const ids = (c.files ?? []).map((f) => f.id);
      if (initialSelectedClasses.includes(c.id)) {
        ids.forEach((id) => next.add(id));
      }
      if (ids.some((id) => next.has(id)) && !ids.every((id) => next.has(id))) {
        expanded.add(c.id);
      }
    }
    setFiles(next);
    setOpen(expanded);
    setSearch("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const stateOf = (c: ClassItem): "on" | "some" | "off" => {
    const ids = (c.files ?? []).map((f) => f.id);
    const n = ids.filter((id) => files.has(id)).length;
    if (n === 0) return "off";
    return n === ids.length ? "on" : "some";
  };

  const toggleClass = (c: ClassItem) => {
    const ids = (c.files ?? []).map((f) => f.id);
    if (ids.length === 0) return;
    setFiles((prev) => {
      const next = new Set(prev);
      const all = ids.every((id) => next.has(id));
      ids.forEach((id) => (all ? next.delete(id) : next.add(id)));
      return next;
    });
  };

  const toggleFile = (id: string) =>
    setFiles((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleOpen = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const save = () => {
    const whole = classes
      .filter((c) => (c.files ?? []).length > 0 && stateOf(c) === "on")
      .map((c) => c.id);
    onSelectTags({ selectedClasses: whole, selectedFiles: [...files] });
    onClose();
  };

  const term = search.trim().toLowerCase();
  const shown = term
    ? classes.filter(
        (c) =>
          c.name.toLowerCase().includes(term) ||
          (c.files ?? []).some((f) => f.name.toLowerCase().includes(term))
      )
    : classes;
  const count = files.size;

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="What should Lumi read?"
      description="Pick classes or single files. Lumi answers from them and says so when they don't cover the question."
      width="md"
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={save}>
            {count === 0
              ? "Use no material"
              : `Use ${count} ${plural(count, "file", "files")}`}
          </Button>
        </>
      }
    >
      {material === "failed" ? (
        <div role="alert">
          <p className="text-body text-pencil">
            Couldn't load your classes. Check your connection, then try again.
          </p>
          {onRetry && (
            <div className="mt-4">
              <Button variant="soft" size="sm" onClick={onRetry}>
                Try again
              </Button>
            </div>
          )}
        </div>
      ) : material === "loading" ? (
        <p className="flex items-center gap-3 text-body text-pencil">
          <Spinner size={16} />
          Loading your classes
        </p>
      ) : classes.length === 0 ? (
        <p className="text-body text-pencil">
          You don't have any classes yet. Create one in the library and add your
          material to it.
        </p>
      ) : (
        <>
          {classes.length > 5 && (
            <div className="mb-3">
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Find a class or file"
                aria-label="Find a class or file"
                autoComplete="off"
              />
            </div>
          )}
          <ul className="-mx-2 flex max-h-[46dvh] flex-col overflow-y-auto">
            {shown.map((c) => {
              const list = c.files ?? [];
              const empty = list.length === 0;
              const expanded = open.has(c.id) || !!term;
              return (
                <li key={c.id}>
                  <div className="flex items-center rounded-control hover:bg-wash">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={
                        stateOf(c) === "some" ? "mixed" : stateOf(c) === "on"
                      }
                      disabled={empty}
                      onClick={() => toggleClass(c)}
                      className="flex min-h-11 min-w-0 flex-1 items-center gap-3 rounded-control px-2 text-left disabled:text-faint"
                    >
                      <Box state={empty ? "off" : stateOf(c)} />
                      <span className="min-w-0 flex-1 truncate text-lead font-semibold">
                        {c.name}
                      </span>
                      <span className="tnum shrink-0 text-caption text-pencil">
                        {empty
                          ? "No files"
                          : `${list.length} ${plural(list.length, "file", "files")}`}
                      </span>
                    </button>
                    {!empty && (
                      <button
                        type="button"
                        aria-label={`${expanded ? "Hide" : "Show"} files in ${c.name}`}
                        aria-expanded={expanded}
                        onClick={() => toggleOpen(c.id)}
                        className="flex size-11 shrink-0 items-center justify-center rounded-control text-pencil hover:text-ink"
                      >
                        <CaretDown
                          size={16}
                          className={`transition-transform duration-150 ${
                            expanded ? "rotate-180" : ""
                          }`}
                        />
                      </button>
                    )}
                  </div>
                  {expanded && !empty && (
                    <ul className="mb-1 ml-8 flex flex-col">
                      {list.map((f) => (
                        <li key={f.id}>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={files.has(f.id)}
                            onClick={() => toggleFile(f.id)}
                            className="flex min-h-10 w-full items-center gap-3 rounded-control px-2 text-left hover:bg-wash"
                          >
                            <Box state={files.has(f.id) ? "on" : "off"} />
                            <span className="min-w-0 flex-1 truncate text-body">
                              {f.name}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
            {shown.length === 0 && (
              <li className="px-2 py-3 text-body text-pencil">
                Nothing matches "{search}".
              </li>
            )}
          </ul>
        </>
      )}
    </Dialog>
  );
}
