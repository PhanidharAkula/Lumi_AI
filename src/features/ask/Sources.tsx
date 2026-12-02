import { X } from "@phosphor-icons/react";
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

interface Props {
  selectedClasses: string[];
  selectedFiles: string[];
  allClasses: ClassItem[];
  onRemove: (type: "class" | "file", id: string) => void;
  uploads: { name?: string }[];
  onRemoveUpload: (index: number) => void;
  onEdit: () => void;
  onClear: () => void;
}

function Token({
  label,
  detail,
  onRemove,
}: {
  label: string;
  detail?: string;
  onRemove: () => void;
}) {
  return (
    <li className="flex h-8 max-w-full items-center gap-1 rounded-control bg-wash pl-2.5 pr-1 text-caption text-ink">
      <span className="truncate font-semibold">{label}</span>
      {detail && <span className="shrink-0 text-pencil">{detail}</span>}
      <button
        type="button"
        aria-label={`Remove ${label}`}
        onClick={onRemove}
        className="flex size-6 shrink-0 items-center justify-center rounded-[5px] text-pencil transition-colors duration-100 hover:bg-rule active:bg-rule hover:text-ink"
      >
        <X size={12} weight="bold" />
      </button>
    </li>
  );
}

/**
 * What Lumi will read for the next message: whole classes, single files from
 * a class, and files attached just for this message.
 */
export function Sources({
  selectedClasses,
  selectedFiles,
  allClasses,
  onRemove,
  uploads,
  onRemoveUpload,
  onEdit,
  onClear,
}: Props) {
  const picked = new Set(selectedFiles);
  const tokens: React.ReactNode[] = [];

  for (const c of allClasses) {
    const files = c.files ?? [];
    const chosen = files.filter((f) => picked.has(f.id));
    const whole =
      files.length > 0 &&
      chosen.length === files.length &&
      selectedClasses.includes(c.id);
    if (whole) {
      tokens.push(
        <Token
          key={`c:${c.id}`}
          label={c.name}
          detail={`${files.length} ${plural(files.length, "file", "files")}`}
          onRemove={() => onRemove("class", c.id)}
        />
      );
    } else {
      for (const f of chosen) {
        tokens.push(
          <Token
            key={`f:${f.id}`}
            label={f.name}
            onRemove={() => onRemove("file", f.id)}
          />
        );
      }
    }
  }

  uploads.forEach((f, i) =>
    tokens.push(
      <Token
        key={`u:${i}`}
        label={f.name ?? "Attachment"}
        detail="this message only"
        onRemove={() => onRemoveUpload(i)}
      />
    )
  );

  if (tokens.length === 0) return null;

  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {/* Not "Reading": that read as work in progress, something to wait
          for. Nothing is read until a question is sent. */}
      <span className="text-caption text-pencil">Lumi will read</span>
      <ul className="contents">{tokens}</ul>
      <button
        type="button"
        onClick={onEdit}
        className="h-8 rounded-control px-2 text-caption font-semibold text-ink transition-colors duration-100 hover:bg-wash active:bg-wash"
      >
        Change
      </button>
      {tokens.length > 1 && (
        <button
          type="button"
          onClick={onClear}
          className="h-8 rounded-control px-2 text-caption text-pencil transition-colors duration-100 hover:bg-wash active:bg-wash hover:text-ink"
        >
          Clear
        </button>
      )}
    </div>
  );
}
