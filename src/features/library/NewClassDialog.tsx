import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@data/auth";
import { keys, useCreateClass, useRenameClass } from "@data/queries";
import { sameName } from "@features/shared/format";
import type { ClassRow } from "@data/types";
import { Button } from "@ui/Button";
import { Dialog } from "@ui/Dialog";
import { Input } from "@ui/Field";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Pass a class to rename it instead of creating one. */
  existing?: ClassRow | null;
}

/** Create a class, or rename one. A name is all it takes. */
export function NewClassDialog({ open, onClose, existing = null }: Props) {
  const navigate = useNavigate();
  const create = useCreateClass();
  const rename = useRenameClass();
  const client = useQueryClient();
  const { userId } = useAuth();
  const [name, setName] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const busy = create.isPending || rename.isPending;

  useEffect(() => {
    if (!open) return;
    setName(existing?.name ?? "");
    setNote(existing?.description ?? "");
    setError(null);
  }, [open, existing]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("Give the class a name.");
      return;
    }
    // Two classes with one name cannot be told apart in any list, or when
    // choosing where cards should go.
    //
    // The list is read from what is already on hand, at the moment of the
    // press. Watching it from here (as any screen does) had a cost nobody
    // could see: this dialog sits on the Library page whatever that page is
    // showing, so when the list could not be read, the dialog arriving
    // beside the error asked for it again, which put the spinner back,
    // which took the dialog away, which brought the error and the dialog
    // back, and so on: twenty requests in fourteen seconds and never a word
    // on screen.
    const classes = client.getQueryData<ClassRow[]>(keys.classes(userId)) ?? [];
    const taken = classes.find(
      (c) => c.id !== existing?.id && sameName(c.name, trimmed)
    );
    if (taken) {
      setError(`You already have a class called ${taken.name}.`);
      return;
    }
    try {
      if (existing) {
        await rename.mutateAsync({
          id: existing.id,
          name: trimmed,
          description: note.trim() || null,
        });
        onClose();
      } else {
        const row = await create.mutateAsync({
          name: trimmed,
          description: note.trim() || null,
        });
        onClose();
        navigate(`/library/${row.id}`);
      }
    } catch {
      setError(
        existing
          ? "Couldn't save the change. Try again."
          : "Couldn't create the class. Try again."
      );
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={existing ? "Rename class" : "New class"}
      locked={busy}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Input
          label="Name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setError(null);
          }}
          placeholder="Organic Chemistry"
          maxLength={80}
          error={error}
          autoComplete="off"
          data-autofocus
        />
        <Input
          label="Course code or note (optional)"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="CHEM 201"
          maxLength={120}
          autoComplete="off"
        />
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            {existing ? "Save" : "Create class"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
