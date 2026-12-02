import { useEffect, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { useLocation } from "react-router-dom";
import { AnimatePresence, motion } from "framer-motion";
import { pop } from "./motion";

interface ToastAction {
  label: string;
  onClick: () => void;
}

interface ToastItem {
  id: number;
  text: string;
  action?: ToastAction;
}

let items: ToastItem[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

const dismiss = (id: number) => {
  items = items.filter((t) => t.id !== id);
  emit();
};

/**
 * How long a message stays: long enough to be read. A few words get the
 * usual time (longer with something to press). A sentence that says why
 * something did not happen gets about a quarter of a second a word on top
 * of the time it takes to notice it: twenty words were gone in 3.8 seconds.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the call and its host live together
export function staysFor(text: string, withAction: boolean): number {
  // Whatever it is handed: this runs where the message is raised, and a
  // message that is not text must not turn a call to toast() into a crash
  // in the middle of whatever raised it.
  const words = String(text ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
  return Math.min(
    12_000,
    Math.max(withAction ? 6500 : 3800, 1200 + words * 280)
  );
}

/**
 * Show a short message at the bottom of the screen. Used to confirm something
 * that already happened (optimistic updates) and to report when it didn't.
 * Pass an action for undo-style follow-ups.
 */
// eslint-disable-next-line react-refresh/only-export-components -- the call and its host live together
export function toast(text: string, action?: ToastAction): void {
  const id = nextId++;
  // One line at a time: a new message replaces the old one.
  items = [{ id, text, action }];
  emit();
  window.setTimeout(() => dismiss(id), staysFor(text, !!action));
}

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
const getSnapshot = () => items;

/** Mount once at the app root, inside the router. */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  // A message with an action ("Undo", "Make cards") belongs to the screen that
  // raised it. Leaving that screen takes the offer with it; plain messages
  // stay, since they often report on the move itself ("Class deleted").
  const { pathname } = useLocation();
  useEffect(() => {
    if (items.some((t) => t.action)) {
      items = items.filter((t) => !t.action);
      emit();
    }
  }, [pathname]);
  return createPortal(
    <div
      className="pointer-events-none fixed inset-x-0 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-(--z-toast) flex justify-center px-4 lg:bottom-8"
      role="status"
      aria-live="polite"
    >
      <AnimatePresence mode="popLayout">
        {list.map((t) => (
          <motion.div
            key={t.id}
            className="pointer-events-auto flex min-h-11 max-w-md items-center gap-3 rounded-control bg-ink py-2 pl-4 pr-2 text-body text-paper shadow-pop"
            initial={{ opacity: 0, y: 12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, transition: { duration: 0.12 } }}
            transition={pop}
          >
            <span className="py-1 pr-2">{t.text}</span>
            {t.action && (
              <button
                type="button"
                className="h-8 shrink-0 rounded-control bg-ink-soft px-3 text-caption font-semibold text-paper"
                onClick={() => {
                  t.action!.onClick();
                  dismiss(t.id);
                }}
              >
                {t.action.label}
              </button>
            )}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>,
    document.body
  );
}
