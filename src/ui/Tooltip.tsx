import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

interface Tip {
  text: string;
  /** Centre of the thing it describes, and the edge the label sits against. */
  x: number;
  y: number;
  below: boolean;
}

/** Room a label needs above its target before it is put underneath. */
const ROOM_ABOVE = 44;
/** How long a label stays after a tap, where there is no pointer to leave. */
const TAP_MS = 1800;

/**
 * A label that appears the moment the pointer is over something, or the
 * keyboard is on it.
 *
 * It is for marks that hold something to read and have no words of their
 * own: a day on the Progress calendar, a column of a chart. The browser's
 * own label (the `title` attribute) waits about a second, which nobody does,
 * so those looked as if nothing happened when they were pointed at.
 *
 * It is not for buttons. Icon buttons had it for a while, and a label
 * popping up beside a plus, an arrow or a bin was noise.
 *
 * Anything with `data-tip="..."` gets one. Mount this once, at the root.
 */
export function Tooltips() {
  const [tip, setTip] = useState<Tip | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let shown: Element | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const hide = () => {
      clearTimeout(timer);
      if (!shown) return;
      shown = null;
      setTip(null);
    };
    const show = (el: Element) => {
      const text = el.getAttribute("data-tip");
      if (!text) return hide();
      clearTimeout(timer);
      shown = el;
      const r = el.getBoundingClientRect();
      const below = r.top < ROOM_ABOVE;
      setTip({
        text,
        x: r.left + r.width / 2,
        y: below ? r.bottom + 8 : r.top - 8,
        below,
      });
    };
    const tipped = (e: Event) =>
      e.target instanceof Element ? e.target.closest("[data-tip]") : null;

    const onOver = (e: PointerEvent) => {
      // A finger has no "over": it is handled as a press, below.
      if (e.pointerType === "touch") return;
      const el = tipped(e);
      if (!el) hide();
      else if (el !== shown) show(el);
    };
    const onDown = (e: PointerEvent) => {
      const el = tipped(e);
      // Pressing a control puts its label away: what it does is about to
      // happen. Tapping something that is only there to be read (a day on
      // the calendar) is the one way to ask about it on a phone.
      if (e.pointerType !== "touch" || !el || el.closest("button, a")) {
        return hide();
      }
      show(el);
      timer = setTimeout(hide, TAP_MS);
    };
    const onFocus = (e: FocusEvent) => {
      const el = tipped(e);
      if (el instanceof HTMLElement && el.matches(":focus-visible")) show(el);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") hide();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", hide);
    document.addEventListener("keydown", onKey);
    // The page moving under the pointer (true: any scrolling box, not only
    // the window) leaves the label pointing at the wrong thing.
    window.addEventListener("scroll", hide, true);
    window.addEventListener("blur", hide);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", hide, true);
      window.removeEventListener("blur", hide);
    };
  }, []);

  // Kept on screen: a label for something at the edge is moved in from it.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !tip) return;
    const half = el.offsetWidth / 2;
    const x = Math.min(Math.max(tip.x, half + 8), window.innerWidth - half - 8);
    el.style.left = `${x}px`;
  }, [tip]);

  if (!tip) return null;
  return createPortal(
    <div
      ref={box}
      // What it says is already the name of the thing it points at.
      aria-hidden="true"
      className="pointer-events-none fixed z-(--z-toast) max-w-64 rounded-control bg-ink px-2.5 py-1.5 text-caption font-medium text-paper shadow-pop"
      style={{
        left: tip.x,
        top: tip.y,
        transform: `translate(-50%, ${tip.below ? "0" : "-100%"})`,
      }}
    >
      {tip.text}
    </div>,
    document.body
  );
}
