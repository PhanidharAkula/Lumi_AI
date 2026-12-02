import type { ReactNode } from "react";
import { Lock } from "@phosphor-icons/react";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

interface Props {
  open: boolean;
  onClose: () => void;
  /** The feature's name, as its button says it. */
  title: string;
  /** What it does, in a sentence or two. */
  children: ReactNode;
}

/**
 * What is said when someone presses a feature that is not open to them yet.
 * The feature is shown, with a lock, so people know it exists and what it is
 * for; pressing it says what it does and that it is on its way. Nothing is
 * said of plans or prices: there is nothing to buy yet.
 */
export function ComingSoon({ open, onClose, title, children }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={<Button onClick={onClose}>OK</Button>}
    >
      <div className="flex flex-col gap-3">
        <p className="text-body text-ink">{children}</p>
        <p className="flex items-center gap-2 text-body text-pencil">
          <Lock size={18} className="shrink-0" />
          Coming soon.
        </p>
      </div>
    </Dialog>
  );
}
