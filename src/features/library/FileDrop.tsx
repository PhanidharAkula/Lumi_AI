import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { UploadSimple } from "@phosphor-icons/react";
import { ANY_FILE } from "@data/plan";

interface Props {
  onFiles: (files: File[]) => void;
  disabled?: boolean;
  /** Smaller, single-line version for use inside a list. */
  compact?: boolean;
  children?: ReactNode;
}

/**
 * Where files come in: drop them on it, or click to choose. Any kind of file
 * is taken, and it says so, along with how big one may be. (It used to name
 * only the kinds Lumi reads, which read as the list of what was allowed, and
 * the size limit was first heard of when a file was turned away.) Which
 * files Lumi can read is said on each file once it is in.
 */
export function FileDrop({
  onFiles,
  disabled = false,
  compact = false,
  children,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // dragenter/dragleave fire for every child element, so count them.
  const depth = useRef(0);

  const onDrag = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;
    if (e.type === "dragenter") {
      depth.current += 1;
      setOver(true);
    } else if (e.type === "dragleave") {
      depth.current -= 1;
      if (depth.current <= 0) {
        depth.current = 0;
        setOver(false);
      }
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    depth.current = 0;
    setOver(false);
    if (disabled) return;
    const files = Array.from(e.dataTransfer.files ?? []);
    if (files.length) onFiles(files);
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => inputRef.current?.click()}
      onDragEnter={onDrag}
      onDragLeave={onDrag}
      onDragOver={(e) => e.preventDefault()}
      onDrop={onDrop}
      className={`flex w-full items-center rounded-card transition-[background-color,box-shadow] duration-100 disabled:text-faint ${
        over
          ? "bg-wash shadow-[inset_0_0_0_2px_var(--color-ink)]"
          : "bg-wash hover:bg-rule active:bg-rule"
      } ${
        // One alignment each. With both on the element the larger box kept
        // "left", and its second line sat left under a centred first.
        compact
          ? "h-14 gap-3 px-4 text-left"
          : "flex-col gap-2 px-6 py-9 text-center"
      }`}
    >
      <input
        ref={inputRef}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          if (files.length) onFiles(files);
          e.target.value = "";
        }}
      />
      <UploadSimple size={compact ? 20 : 26} className="shrink-0 text-ink" />
      {children ?? (
        <>
          <span className="text-lead font-semibold text-ink">
            {over ? "Drop to add" : "Add notes, slides or readings"}
          </span>
          <span className="max-w-md text-body text-pencil">
            Drop files here or click to choose. {ANY_FILE} Lumi reads PDF, Word,
            PowerPoint, photos and text.
          </span>
        </>
      )}
    </button>
  );
}
