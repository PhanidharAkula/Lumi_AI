import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useEscapeToClose } from "./overlay";
import { pop } from "./motion";

const MenuContext = createContext<{ close: () => void }>({ close() {} });

interface TriggerProps {
  onClick: () => void;
  "aria-expanded": boolean;
  "aria-haspopup": "menu";
}

interface MenuProps {
  /** Render the control that opens the menu; spread the props onto it. */
  trigger: (props: TriggerProps) => ReactNode;
  children: ReactNode;
  /** Which edge of the trigger the menu lines up with. "auto" lines up with
   *  the start, unless the menu would then run off the side of the screen. */
  align?: "start" | "end" | "auto";
  side?: "bottom" | "top";
  className?: string;
  /**
   * Draw the menu over the page, not inside the box its button sits in. For
   * a button inside something that scrolls (a wide table): a box that scrolls
   * cuts off whatever is drawn outside it, so a menu drawn in place lost its
   * shadow at that box's edge, and beside the last row of the table was
   * hidden under its bottom edge, all but a sliver. Drawn over the page it
   * goes under its button, or above it when there is no room below, and it
   * closes if its button moves away from it (the page being scrolled).
   */
  floating?: boolean;
}

/** The space between a button and its menu. */
const GAP = 6;
/** How close to the window's edge a floating menu may come. */
const EDGE = 8;

interface Spot {
  style: CSSProperties;
  above: boolean;
}

/** Room a menu needs beside its trigger's left edge before it is flipped to
 *  the other side: its smallest width, and a little air. */
const MENU_ROOM = 224;

/**
 * A small menu that grows out of its trigger (the scale origin is the corner
 * nearest the trigger). Arrow keys move, Escape and outside clicks close.
 */
export function Menu({
  trigger,
  children,
  align: wanted = "end",
  side = "bottom",
  className = "",
  floating = false,
}: MenuProps) {
  const [open, setOpen] = useState(false);
  const [flipped, setFlipped] = useState(false);
  // Floating only: where on the screen the menu is drawn.
  const [spot, setSpot] = useState<Spot | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  // Floating only: where its button was when the menu was put beside it.
  const placedAt = useRef<{ left: number; top: number } | null>(null);
  const align = wanted === "auto" ? (flipped ? "end" : "start") : wanted;

  const opener = () =>
    wrapRef.current?.querySelector<HTMLElement>("[aria-haspopup]") ?? null;

  /** Where a floating menu goes, from where its button is on the screen.
   *  `size` is the menu's own, known once it has been drawn. */
  const place = (size?: { width: number; height: number }) => {
    const button = opener();
    if (!button) return;
    const at = button.getBoundingClientRect();
    placedAt.current = { left: at.left, top: at.top };
    const { width = 0, height = 0 } = size ?? {};
    // On the side that was asked for, unless it only fits on the other.
    const fitsBelow = at.bottom + GAP + height <= window.innerHeight - EDGE;
    const fitsAbove = at.top - GAP - height >= EDGE;
    const above =
      side === "top" ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove;
    // Lined up with its button, but never past the side of the window: a
    // button half out of sight, at the edge of a table that has been
    // scrolled sideways, would take part of its menu with it.
    const inWindow = (gap: number) =>
      Math.max(EDGE, Math.min(gap, window.innerWidth - EDGE - width));
    setSpot({
      above,
      style: {
        position: "fixed",
        ...(above
          ? { bottom: window.innerHeight - at.top + GAP }
          : { top: at.bottom + GAP }),
        ...(align === "end"
          ? { right: inWindow(window.innerWidth - at.right) }
          : { left: inWindow(at.left) }),
      },
    });
  };

  // Closing puts the keyboard back on the control that opened the menu, when
  // it was inside the menu. Otherwise choosing an item (which removes the
  // menu) leaves someone using the keyboard nowhere. "Nowhere" is also where
  // Safari puts it when an item is clicked with the mouse: a dialog opened
  // by that item then had nothing to hand the keyboard back to when it
  // closed.
  const close = () => {
    const active = document.activeElement;
    const inside =
      panelRef.current?.contains(active) || !active || active === document.body;
    setOpen(false);
    if (inside) opener()?.focus({ preventScroll: true });
  };

  const toggle = () => {
    if (!open && wanted === "auto") {
      const left = wrapRef.current?.getBoundingClientRect().left ?? 0;
      setFlipped(left + MENU_ROOM > window.innerWidth);
    }
    // Safari does not give a button the keyboard when it is clicked, so the
    // arrow keys had nothing to act on after opening a menu with the mouse
    // there. The control that opened the menu takes the keyboard itself.
    if (!open) {
      opener()?.focus({ preventScroll: true });
      if (floating) place();
    }
    setOpen((o) => !o);
  };

  useEscapeToClose(open, close);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      // (A floating menu is not inside the wrapper, so it is asked too.)
      if (
        !wrapRef.current?.contains(target) &&
        !panelRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  // A floating menu is placed again once it has been drawn and its size is
  // known (before anyone sees it), and put away if its button moves or the
  // window changes size: it is pinned to the screen, and its button is not.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !floating || !panel) return;
    // (The size it takes up on the page: it is drawn a little smaller than
    // that for a moment, while it opens.)
    place({ width: panel.offsetWidth, height: panel.offsetHeight });
    // Placed when it opens, from where things are at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, floating]);
  useEffect(() => {
    if (!open || !floating) return;
    // "Something scrolled" is not the test, "the button moved" is. A browser
    // reports a scroll a moment after it happens, so one that ended just
    // before the press (the page bringing the button into view) arrived
    // just after it and shut the menu as it opened. And something else on
    // the page scrolling is no reason to close a menu either.
    const onScroll = () => {
      const was = placedAt.current;
      const now = opener()?.getBoundingClientRect();
      const still =
        !!was &&
        !!now &&
        Math.abs(now.left - was.left) < 1 &&
        Math.abs(now.top - was.top) < 1;
      if (!still) setOpen(false);
    };
    const onResize = () => setOpen(false);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onResize);
    };
  }, [open, floating]);

  const items = () =>
    Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>(
        '[role="menuitem"], [role="menuitemradio"]'
      ) ?? []
    );

  /**
   * The Tab key in a floating menu. The menu is drawn at the end of the page,
   * so left alone Tab would not find it after its button, and would leave it
   * for the top of the page with the menu still open. It is made to go the
   * way it reads: the button, the menu's items, then on from the button.
   * Going on past either end puts the menu away.
   */
  const tabThrough = (e: React.KeyboardEvent) => {
    const list = items();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (i === -1 && e.shiftKey) {
      // Back from the button: the browser does the moving.
      setOpen(false);
      return;
    }
    const next = i + (e.shiftKey ? -1 : 1);
    if (next >= list.length) {
      // Past the last item. The keyboard goes back to the button, and the
      // browser moves it on from there.
      close();
      return;
    }
    e.preventDefault();
    (next === -1 ? opener() : list[next])?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" && floating && open) {
      tabThrough(e);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const list = items();
    if (list.length === 0) return;
    const i = list.indexOf(document.activeElement as HTMLElement);
    // Coming in from the trigger, start on the current choice if the menu
    // has one (a menu that picks one of several), as a select would.
    const chosen = list.findIndex(
      (item) => item.getAttribute("aria-checked") === "true"
    );
    const next =
      i === -1 && chosen !== -1
        ? chosen
        : e.key === "ArrowDown"
          ? (i + 1) % list.length
          : (i - 1 + list.length) % list.length;
    list[next]!.focus();
  };

  const origin = `${side === "bottom" ? "top" : "bottom"} ${
    align === "end" ? "right" : "left"
  }`;

  const panel = (
    <AnimatePresence>
      {open && (!floating || spot) && (
        <motion.div
          ref={panelRef}
          role="menu"
          className={`on-paper z-(--z-pop) min-w-52 rounded-card bg-paper p-1.5 shadow-pop ${
            floating
              ? ""
              : `absolute ${
                  side === "bottom" ? "top-full mt-1.5" : "bottom-full mb-1.5"
                } ${align === "end" ? "right-0" : "left-0"}`
          } ${className}`}
          style={
            floating
              ? {
                  ...spot!.style,
                  transformOrigin: `${spot!.above ? "bottom" : "top"} ${
                    align === "end" ? "right" : "left"
                  }`,
                }
              : { transformOrigin: origin }
          }
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.09 } }}
          transition={pop}
        >
          <MenuContext.Provider value={{ close }}>
            {children}
          </MenuContext.Provider>
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    // Keys pressed in a floating menu still arrive here: it is drawn
    // elsewhere on the page, but it is this element's child all the same.
    <div ref={wrapRef} className="relative inline-flex" onKeyDown={onKeyDown}>
      {trigger({
        onClick: toggle,
        "aria-expanded": open,
        "aria-haspopup": "menu",
      })}
      {floating ? createPortal(panel, document.body) : panel}
    </div>
  );
}

interface MenuItemProps {
  onSelect: () => void;
  children: ReactNode;
  icon?: ReactNode;
  danger?: boolean;
  /** Text shown at the far end of the row (a count, a state). */
  trailing?: ReactNode;
  /** A second, quieter line under the label. */
  description?: ReactNode;
  /** Marks the current choice in a menu that picks one of several. */
  current?: boolean;
}

export function MenuItem({
  onSelect,
  children,
  icon,
  danger = false,
  trailing,
  description,
  current,
}: MenuItemProps) {
  const { close } = useContext(MenuContext);
  return (
    <button
      type="button"
      role={current === undefined ? "menuitem" : "menuitemradio"}
      aria-checked={current}
      className={`flex w-full gap-2.5 rounded-control px-2.5 text-left text-body outline-none transition-colors duration-100 ${
        // With a second line, the icon and the far-end text sit level with
        // the label rather than floating beside the middle of the row.
        description ? "min-h-10 items-start py-2" : "h-10 items-center"
      } ${
        danger
          ? "text-red hover:bg-red-wash active:bg-red-wash focus-visible:bg-red-wash"
          : "text-ink hover:bg-wash active:bg-wash focus-visible:bg-wash"
      }`}
      onClick={() => {
        close();
        onSelect();
      }}
    >
      {icon && (
        <span
          className={`flex shrink-0 text-[1.125rem] ${description ? "mt-0.5" : ""}`}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block truncate ${current ? "font-semibold" : ""}`}>
          {children}
        </span>
        {description && (
          <span className="block text-caption text-pencil">{description}</span>
        )}
      </span>
      {trailing && (
        <span
          className={`tnum shrink-0 text-caption text-pencil ${description ? "mt-0.5" : ""}`}
        >
          {trailing}
        </span>
      )}
    </button>
  );
}

/** A non-interactive line at the top of a menu (who is signed in). */
export function MenuNote({ children }: { children: ReactNode }) {
  return (
    <div className="truncate px-2.5 pb-1.5 pt-1 text-caption text-pencil">
      {children}
    </div>
  );
}
