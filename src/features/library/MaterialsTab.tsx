import { useEffect, useRef, useState } from "react";
import { Trash } from "@phosphor-icons/react";
import { useAuth } from "@data/auth";
import {
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_LABEL,
  overTheLimit,
  storageLine,
} from "@data/plan";
import {
  NotTheirs,
  uploadFile,
  useAddFileToCache,
  useDeleteFile,
  useStorage,
} from "@data/queries";
import { isSupportedForAI } from "@shared/lib/fileExtract";
import type { ClassRow, FileRow } from "@data/types";
import { IconButton } from "@ui/Button";
import { ConfirmDialog } from "@ui/Dialog";
import { Spinner } from "@ui/Spinner";
import { toast } from "@ui/Toast";
import { datesFor, fileSize, uploadOutcome } from "@features/shared/format";
import { useUrlState } from "@shared/hooks/useUrlState";
import { FileDrop } from "./FileDrop";
import { FileViewer } from "./FileViewer";
import { anyPdf, forget, warm, warmPdf } from "./fileSource";
import { began, ended, useOnTheirWay } from "./onTheirWay";

interface Props {
  classRow: ClassRow;
  files: FileRow[];
  /** Called with the new files' ids when an upload ends with readable files. */
  onMakeCards: (fileIds: string[]) => void;
}

export function MaterialsTab({ classRow, files, onMakeCards }: Props) {
  const { userId } = useAuth();
  const addFile = useAddFileToCache();
  const deleteFile = useDeleteFile();
  // The files on their way into this class. Not this tab's own state: they
  // go on uploading while another tab is open (see onTheirWay.ts).
  const uploading = useOnTheirWay(classRow.id);
  // How much of the person's room is taken, said here once it is nearly
  // gone (across all their classes, not this one alone). Before that there
  // is nothing to say.
  const storage = useStorage();
  const room = storage ? storageLine(storage.used) : "";
  const roomLine = room && (
    <p className="tnum mt-2 text-caption text-pencil" role="status">
      {room}
    </p>
  );
  // Which file is open is part of the address: a refresh comes back to the
  // file, and closing it comes back to the list.
  const url = useUrlState();
  const viewing = files.find((f) => f.id === url.params.get("file")) ?? null;
  const setViewing = (file: FileRow | null) => url.set({ file: file?.id });
  const [removing, setRemoving] = useState<FileRow | null>(null);
  // A mouse resting on a row is most often about to open it: the file is
  // fetched then (see fileSource). Not at the first touch of the row, or a
  // pointer crossing the list would fetch every file in it.
  const resting = useRef<number | undefined>(undefined);
  const rest = (file: FileRow) => {
    window.clearTimeout(resting.current);
    resting.current = window.setTimeout(() => warm(file, true), 120);
  };
  const leave = () => window.clearTimeout(resting.current);
  // A class with a PDF in it: the code that draws PDFs is fetched while the
  // list is being looked at, so the first one opened does not wait for it.
  const hasPdf = anyPdf(files);
  useEffect(() => {
    if (!hasPdf) return;
    const timer = window.setTimeout(warmPdf, 400);
    return () => window.clearTimeout(timer);
  }, [hasPdf]);

  const upload = async (incoming: File[]) => {
    if (!userId) return;
    // The same file dropped twice is almost always a mistake, whether the
    // first is kept already or still on its way.
    const have = new Set(
      [...files, ...uploading].map((f) => `${f.name}:${f.size}`)
    );
    const fresh = incoming.filter((f) => !have.has(`${f.name}:${f.size}`));
    const already = incoming.length - fresh.length;
    if (already > 0) {
      toast(
        already === 1
          ? "That file is already in this class."
          : `${already} of those files are already in this class.`
      );
    }
    if (fresh.length === 0) return;

    // Why each file that did not go in did not, in the words it was told in.
    // A file too big for any amount of room is turned away here, before it
    // is listed. Left to its turn, it sat under "Uploading" with a spinner
    // for as long as the files before it took, and was never sent.
    const refused = fresh
      .filter((f) => f.size > MAX_UPLOAD_BYTES)
      .map((f) => overTheLimit(f.name));
    if (refused.length > 0) toast(refused[0]!);
    // The rest go smallest first. As many as there is room for get in, and
    // once one is turned away for want of room so is every one after it, so
    // the room it was told of is still the room there is when the last
    // message repeats it. In the order they were dropped, a small file
    // could follow a refused large one and use the room just quoted.
    const lot = began(
      classRow.id,
      fresh
        .filter((f) => f.size <= MAX_UPLOAD_BYTES)
        .sort((a, b) => a.size - b.size)
    );
    const added: FileRow[] = [];
    for (const { id, file } of lot) {
      try {
        const row = await uploadFile(userId, classRow.id, file);
        addFile(row);
        added.push(row);
      } catch (err) {
        // The person signed out while these were waiting their turn. There
        // is nobody to tell, and nothing more of theirs to send.
        if (err instanceof NotTheirs) {
          ended(...lot.map((waiting) => waiting.id));
          return;
        }
        const why =
          err instanceof Error ? err.message : "A file didn't upload.";
        refused.push(why);
        // Said as it happens: the rest of the files can take a while.
        toast(why);
      }
      ended(id);
    }

    // One message is on screen at a time, so the last one says all of it:
    // what went in, what did not and why, and what was there already. "3
    // files added" used to replace the reason a fourth was turned away in
    // the same moment it was shown, and the last files of a lot are the
    // ones there is no room for.
    const said = uploadOutcome(added.length, refused, already);
    if (!said) return;
    const usable = added.filter((f) => isSupportedForAI(f.name));
    toast(
      said,
      usable.length > 0
        ? {
            label: "Make cards",
            onClick: () => onMakeCards(usable.map((f) => f.id)),
          }
        : undefined
    );
  };

  const confirmRemove = async () => {
    const file = removing;
    setRemoving(null);
    if (!file) return;
    try {
      await deleteFile.mutateAsync(file);
      forget(file.id);
    } catch {
      toast("Couldn't delete the file. Try again.");
    }
  };

  return (
    <div>
      {files.length === 0 && uploading.length === 0 ? (
        <>
          <FileDrop onFiles={(f) => void upload(f)} />
          {roomLine}
        </>
      ) : (
        <>
          <FileDrop compact onFiles={(f) => void upload(f)}>
            <span className="text-body font-semibold text-ink">Add files</span>
            {/* On a phone there is nothing to drop and little room, so only
                the limit is said there. */}
            <span className="text-body text-pencil">
              <span className="max-sm:hidden">
                Drop them here or click to choose,{" "}
              </span>
              up to {MAX_UPLOAD_LABEL} each
            </span>
          </FileDrop>
          {roomLine}

          <ul className="mt-3 flex flex-col">
            {uploading.map(({ id, name }) => (
              <li
                key={`up:${id}`}
                className="flex h-14 items-center gap-3 px-3 text-body text-pencil"
              >
                <Spinner size={16} />
                <span className="min-w-0 flex-1 truncate">{name}</span>
                <span className="shrink-0">Uploading</span>
              </li>
            ))}
            {files.map((file) => {
              const readable = isSupportedForAI(file.name);
              return (
                <li
                  key={file.id}
                  className="flex items-center gap-2 rounded-control pr-1 transition-colors duration-100 hover:bg-wash active:bg-wash"
                >
                  <button
                    type="button"
                    onPointerEnter={(e) => {
                      if (e.pointerType === "mouse") rest(file);
                    }}
                    onPointerLeave={leave}
                    // A mouse pressed on a row is about to open it: the
                    // file is fetched from the press, not from the release.
                    // The keyboard on a row, or a finger on it (as often
                    // the start of a scroll), fetches nothing of the file.
                    onFocus={() => warm(file)}
                    onPointerDown={(e) => warm(file, e.pointerType === "mouse")}
                    onClick={() => setViewing(file)}
                    className="flex min-h-14 min-w-0 flex-1 items-center gap-4 rounded-control px-3 py-2 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-lead text-ink wrap-anywhere max-sm:line-clamp-2 sm:truncate">
                        {file.name}
                      </span>
                      {!readable && (
                        <span className="block text-caption text-pencil">
                          Stored, but Lumi can't read this file type
                        </span>
                      )}
                      <span className="tnum block text-caption text-pencil sm:hidden">
                        Added{" "}
                        {datesFor(files.map((f) => f.created_at))(
                          file.created_at
                        )}
                      </span>
                    </span>
                    <span className="tnum w-20 shrink-0 text-right text-body text-pencil max-sm:hidden">
                      {fileSize(file.size)}
                    </span>
                    <span className="tnum w-24 shrink-0 text-right text-body text-pencil max-sm:hidden">
                      {datesFor(files.map((f) => f.created_at))(
                        file.created_at
                      )}
                    </span>
                  </button>
                  <IconButton
                    label={`Delete ${file.name}`}
                    tone="danger"
                    size="sm"
                    onClick={() => setRemoving(file)}
                  >
                    <Trash size={18} />
                  </IconButton>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <FileViewer file={viewing} onClose={() => setViewing(null)} />

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        title="Delete this file?"
        message={
          <>
            <span className="text-ink">{removing?.name}</span> will be removed
            from this class. Cards already made from it stay.
          </>
        }
        confirmLabel="Delete file"
        danger
      />
    </div>
  );
}
