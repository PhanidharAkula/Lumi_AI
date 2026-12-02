import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useEscapeToClose, useMediaQuery, useScrollLock } from "./overlay";
import { pop, spring } from "./motion";
import { Button } from "./Button";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The dialogs that are open, in the order they opened: the last one has the
 * keyboard. Kept here and not read off the page, because a dialog that has
 * just closed is still on the page while it fades, and for that moment the
 * one under it stood aside for a dialog that was no longer holding anything.
 */
const openPanels: HTMLElement[] = [];

/** What Tab can land on inside a dialog, in order. */
const focusables = (panel: HTMLElement) =>
  Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    // `:disabled` also knows a box inside a disabled group, which the box's
    // own `disabled` does not say; and something not drawn cannot be landed
    // on at all.
    (el) => !el.matches(":disabled") && el.getClientRects().length > 0
  );

const WIDTH = {
  sm: "sm:max-w-104",
  md: "sm:max-w-128",
  lg: "sm:max-w-160",
  // Wide enough to read a page of a document in.
  xl: "sm:max-w-216",
};

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  /** Actions, laid out right-aligned on desktop and stacked on phones. */
  footer?: ReactNode;
  width?: keyof typeof WIDTH;
  /** Ignore scrim clicks and Escape, e.g. while saving. */
  locked?: boolean;
  /** Take nearly the whole height of the window: for something long to
   *  read, like a file. */
  tall?: boolean;
  /** Buttons beside the title. With these the title stays at the top of
   *  the dialog while what is under it scrolls, so they stay in reach. */
  actions?: ReactNode;
}

/**
 * A dialog on desktop, a bottom sheet on phones. Traps focus, closes on
 * Escape or a scrim click, locks page scroll, and hands focus back to
 * whatever opened it.
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  width = "sm",
  locked = false,
  tall = false,
  actions,
}: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);
  const isSheet = useMediaQuery("(max-width: 639px)");

  useScrollLock(open);
  useEscapeToClose(open, () => {
    if (!locked) onClose();
  });

  useEffect(() => {
    if (!open) return;
    returnTo.current = document.activeElement as HTMLElement | null;
    // The panel as it is now: it is still on the page while it closes.
    const opened = panelRef.current;
    // Focus the field marked autofocus, otherwise the panel itself, so the
    // first Tab lands inside the dialog.
    const id = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel) return;
      const preferred = panel.querySelector<HTMLElement>("[data-autofocus]");
      (preferred ?? panel).focus({ preventScroll: true });
    });
    return () => {
      window.cancelAnimationFrame(id);
      // Back to whatever opened it, unless the keyboard has been put
      // somewhere on purpose in the meantime: closing can bring up a field
      // that takes the keyboard as it appears (a test's "Go back to it"
      // lands on a written question), and pulling it out of that field
      // again left the person typing into nothing.
      const active = document.activeElement;
      if (!active || active === document.body || opened?.contains(active)) {
        returnTo.current?.focus?.({ preventScroll: true });
      }
    };
  }, [open]);

  // Tab stays inside the dialog for as long as it is open. This listens on
  // the page and not on the dialog itself, because the keyboard can fall
  // out of the dialog without a key being pressed: the button that has it
  // goes disabled while work is under way, the browser moves the keyboard
  // to the page, and the next Tab used to walk off through whatever was
  // behind.
  useEffect(() => {
    if (!open) return;
    const mine = panelRef.current;
    if (mine) openPanels.push(mine);
    const onTab = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      // A dialog opened over this one has the keyboard, not this one.
      if (openPanels[openPanels.length - 1] !== panel) return;
      const active = document.activeElement as HTMLElement | null;
      // A menu opened from inside the dialog is drawn outside it and runs
      // its own keys.
      if (active?.closest('[role="menu"]')) return;
      const items = focusables(panel);
      if (items.length === 0) {
        e.preventDefault();
        panel.focus({ preventScroll: true });
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      if (!active || !panel.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onTab, true);
    return () => {
      document.removeEventListener("keydown", onTab, true);
      const at = mine ? openPanels.indexOf(mine) : -1;
      if (at !== -1) openPanels.splice(at, 1);
    };
  }, [open]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div
          className={`fixed inset-0 z-(--z-dialog) flex items-end justify-center sm:items-center sm:p-6 ${
            tall ? "" : "sm:pb-[9vh]"
          }`}
        >
          <motion.div
            className="absolute inset-0 bg-scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!locked) onClose();
            }}
            aria-hidden="true"
          />
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            tabIndex={-1}
            className={`on-paper relative flex w-full flex-col overflow-y-auto overscroll-contain rounded-t-sheet bg-paper p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-pop outline-none sm:rounded-sheet sm:pb-6 ${
              tall
                ? "max-h-[94dvh] sm:max-h-[92dvh]"
                : "max-h-[88dvh] sm:max-h-[84dvh]"
            } ${WIDTH[width]}`}
            // A sheet moves by `transform` as a whole and not by `y`: the
            // browser can then run the slide itself, off the page's own
            // work, so a busy page (a long chat being drawn) does not make it
            // stutter on a phone.
            style={isSheet ? { willChange: "transform" } : undefined}
            initial={
              isSheet
                ? { transform: "translateY(100%)" }
                : { opacity: 0, scale: 0.96, y: 6 }
            }
            animate={
              isSheet
                ? { transform: "translateY(0%)" }
                : { opacity: 1, scale: 1, y: 0 }
            }
            exit={
              isSheet
                ? {
                    transform: "translateY(100%)",
                    transition: { duration: 0.2, ease: "easeIn" },
                  }
                : { opacity: 0, scale: 0.98, transition: { duration: 0.12 } }
            }
            // A sheet travels, so it springs. A dialog only appears: see `pop`.
            transition={isSheet ? spring.move : pop}
          >
            {isSheet && (
              <SheetHandle
                panel={panelRef}
                // A locked sheet (cards being written) cannot close: it
                // springs back instead.
                onDismiss={() => {
                  if (locked) return false;
                  onClose();
                  return true;
                }}
              />
            )}
            {actions ? (
              // It sticks to the top edge of the panel, over the panel's own
              // padding (measured: with `top-0` it stopped a padding's
              // height short, and the file showed through above it).
              <div className="sticky -top-6 z-10 -mx-6 -mt-6 flex shrink-0 items-start gap-2 bg-paper px-6 pb-4 pt-6">
                <div className="min-w-0 flex-1">
                  <h2
                    id={titleId}
                    className="text-title font-bold text-ink wrap-anywhere"
                  >
                    {title}
                  </h2>
                  {description && (
                    <div className="mt-1 text-body text-pencil">
                      {description}
                    </div>
                  )}
                </div>
                {actions}
              </div>
            ) : (
              <>
                <h2 id={titleId} className="text-title font-bold text-ink">
                  {title}
                </h2>
                {description && (
                  <div className="mt-2 text-body text-pencil">
                    {description}
                  </div>
                )}
              </>
            )}
            {children && (
              <div className={actions ? "mt-1" : "mt-5"}>{children}</div>
            )}
            {footer && (
              <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                {footer}
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body
  );
}

/** How far down, or how fast, a sheet has to be pulled to close. */
const PULL_CLOSE_PX = 96;
const PULL_CLOSE_SPEED = 0.6; // px a millisecond

/**
 * The bar at the top of a sheet on a phone, and the strip around it, by
 * which the sheet is pulled down to close, as sheets on a phone are. It moves
 * the sheet by `translate`, which is separate from the `transform` the sheet
 * slides in and out by, so a pull let go of part-way, or one that closes it,
 * carries on from where the finger left it and never jumps.
 */
function SheetHandle({
  panel,
  onDismiss,
}: {
  panel: React.RefObject<HTMLDivElement | null>;
  /** Closes the sheet; false when it will not close, and it springs back. */
  onDismiss: () => boolean;
}) {
  const pull = useRef<{ y: number; at: number; dy: number; v: number } | null>(
    null
  );
  const move = (dy: number) => {
    const el = panel.current;
    if (el) el.style.translate = dy ? `0 ${dy}px` : "";
  };
  return (
    <div
      aria-hidden="true"
      // Over the top of the panel, not in its flow, so nothing moves for it.
      // `touch-none`: a finger on it pulls the sheet and does not scroll.
      className="absolute inset-x-0 top-0 z-20 flex h-6 touch-none justify-center pt-2"
      onPointerDown={(e) => {
        const el = panel.current;
        if (!el || el.scrollTop > 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        el.style.transition = "none";
        pull.current = { y: e.clientY, at: e.timeStamp, dy: 0, v: 0 };
      }}
      onPointerMove={(e) => {
        const p = pull.current;
        if (!p) return;
        const raw = e.clientY - p.y;
        // Down freely; up only a little, and harder the further it goes.
        const dy = raw >= 0 ? raw : -Math.sqrt(-raw) * 2;
        const dt = Math.max(1, e.timeStamp - p.at);
        p.v = (dy - p.dy) / dt;
        p.dy = dy;
        p.at = e.timeStamp;
        move(dy);
      }}
      onPointerUp={() => {
        const p = pull.current;
        pull.current = null;
        if (!p) return;
        const el = panel.current;
        // Leaves from where it was let go: the slide out adds to it.
        if ((p.dy > PULL_CLOSE_PX || p.v > PULL_CLOSE_SPEED) && onDismiss()) {
          return;
        }
        if (el) {
          el.style.transition =
            "translate 220ms cubic-bezier(0.2, 0.9, 0.3, 1)";
          move(0);
        }
      }}
      onPointerCancel={() => {
        pull.current = null;
        const el = panel.current;
        if (el) el.style.transition = "translate 220ms ease-out";
        move(0);
      }}
    >
      <span className="h-1 w-9 rounded-full bg-rule" />
    </div>
  );
}

interface ConfirmProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
  title: string;
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
}

/** Ask before doing something that can't be undone. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  danger = false,
  busy = false,
}: ConfirmProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={message}
      locked={busy}
      footer={
        <>
          <Button variant="quiet" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            onClick={() => void onConfirm()}
            loading={busy}
            data-autofocus
          >
            {confirmLabel}
          </Button>
        </>
      }
    />
  );
}
