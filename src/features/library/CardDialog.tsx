import { useEffect, useState, type FormEvent } from "react";
import { Button } from "@ui/Button";
import { Dialog } from "@ui/Dialog";
import { Textarea } from "@ui/Field";

export interface CardDraft {
  front: string;
  back: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  /** The card being edited, or null to write a new one. */
  initial: CardDraft | null;
  onSave: (draft: CardDraft) => Promise<void>;
}

/** Write a card by hand, or fix one Lumi wrote. */
export function CardDialog({ open, onClose, initial, onSave }: Props) {
  const [front, setFront] = useState("");
  const [back, setBack] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFront(initial?.front ?? "");
    setBack(initial?.back ?? "");
    setError(null);
  }, [open, initial]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!front.trim() || !back.trim()) {
      setError("A card needs both a question and an answer.");
      return;
    }
    setSaving(true);
    try {
      await onSave({ front: front.trim(), back: back.trim() });
      onClose();
    } catch {
      setError("Couldn't save the card. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={initial ? "Edit card" : "Write a card"}
      width="md"
      locked={saving}
    >
      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        <Textarea
          label="Question"
          value={front}
          onChange={(e) => {
            setFront(e.target.value);
            setError(null);
          }}
          className="read min-h-20"
          placeholder="What is the difference between mitosis and meiosis?"
          maxLength={600}
          data-autofocus
        />
        <Textarea
          label="Answer"
          value={back}
          onChange={(e) => {
            setBack(e.target.value);
            setError(null);
          }}
          className="read min-h-28"
          placeholder="Mitosis makes two identical cells, for growth and repair. Meiosis makes four cells with half the chromosomes, for reproduction."
          maxLength={2000}
          error={error}
        />
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="quiet" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button type="submit" loading={saving}>
            {initial ? "Save" : "Add card"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
