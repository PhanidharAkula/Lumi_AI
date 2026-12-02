import { Check } from "@phosphor-icons/react";
import type { FileRow } from "@data/types";

interface Props {
  /** What the list is called: "From". */
  label: string;
  files: FileRow[];
  picked: Set<string>;
  onToggle: (id: string) => void;
  disabled?: boolean;
  /** How tall everything else in the dialog is, about: the list gives up
   *  its own height so that the dialog still fits a short phone screen. */
  around?: "test" | "cards";
}

/** On a phone the dialog may be 88% of the window tall (see Dialog). The
 *  list takes what the rest leaves, never more than 13rem nor less than
 *  6rem. Measured on an iPhone 13 with Safari's bars showing (a 664px
 *  window), a fixed 13rem made the practice-test sheet 104px taller than
 *  it could show: the whole sheet scrolled, and the list inside it too. */
const ROOM = {
  test: "max-h-[clamp(6rem,calc(88dvh-30rem),13rem)]",
  cards: "max-h-[clamp(6rem,calc(88dvh-35rem),13rem)]",
};

/**
 * Which of a class's files to work from: a list to tick. The same list
 * wherever Lumi is asked to write something from the material (new cards, a
 * practice test), so the choice is made the same way in both.
 */
export function FilePicker({
  label,
  files,
  picked,
  onToggle,
  disabled,
  around = "test",
}: Props) {
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-caption font-semibold text-ink">
        {label}
      </legend>
      <div
        className={`-mx-2 flex flex-col overflow-y-auto overscroll-contain ${ROOM[around]}`}
      >
        {files.map((f) => {
          const on = picked.has(f.id);
          return (
            <label
              key={f.id}
              // `relative`: the box itself is hidden and placed out of the
              // flow, and it has to stay inside its own row. Left to the
              // dialog, the boxes stood where their rows began before any
              // scrolling: the keyboard went to rows the list never brought
              // into view, and a long list made the whole dialog taller
              // than it looked.
              className="relative flex h-10 shrink-0 cursor-pointer items-center gap-3 rounded-control px-2 text-body text-ink hover:bg-wash active:bg-wash pointer-coarse:h-11"
            >
              <input
                type="checkbox"
                className="peer sr-only"
                checked={on}
                onChange={() => onToggle(f.id)}
                // The browser brings only the hidden box into view, a pixel
                // of the row; the whole row is what has to be seen.
                onFocus={(e) =>
                  e.currentTarget
                    .closest("label")
                    ?.scrollIntoView({ block: "nearest" })
                }
              />
              <span
                className={`flex size-5 shrink-0 items-center justify-center rounded-[5px] transition-colors duration-100 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ink ${
                  on ? "bg-ink text-paper" : "bg-rule text-transparent"
                }`}
              >
                <Check size={14} weight="bold" />
              </span>
              <span className="truncate">{f.name}</span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
