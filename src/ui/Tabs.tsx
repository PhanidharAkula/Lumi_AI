import { motion } from "framer-motion";
import { glide } from "./motion";

interface TabItem<T extends string> {
  value: T;
  label: string;
  /** A count shown after the label, e.g. number of cards. */
  count?: number;
}

interface Props<T extends string> {
  /** Unique per tab strip: it names the sliding underline. */
  id: string;
  value: T;
  onChange: (value: T) => void;
  items: TabItem<T>[];
  className?: string;
}

/** Text tabs. The underline slides to the tab you pick. */
export function Tabs<T extends string>({
  id,
  value,
  onChange,
  items,
  className = "",
}: Props<T>) {
  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const tabs = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')
    );
    // From the tab that has the keyboard, not the one drawn as open: a
    // second arrow pressed before the screen has caught up with the first
    // (a held key does this) would otherwise start from the old place.
    const focused = tabs.indexOf(document.activeElement as HTMLElement);
    const i =
      focused !== -1 ? focused : items.findIndex((t) => t.value === value);
    const next =
      e.key === "ArrowRight"
        ? (i + 1) % items.length
        : e.key === "ArrowLeft"
          ? (i - 1 + items.length) % items.length
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : -1;
    if (next === -1) return;
    e.preventDefault();
    onChange(items[next]!.value);
    // The keyboard goes with the choice. Left behind, it sat on the tab that
    // had just been left, outlined, while a different one was open.
    tabs[next]?.focus();
  };

  return (
    <div
      role="tablist"
      className={`flex overflow-x-auto ${
        items.length > 3 ? "gap-6 max-sm:gap-4" : "gap-6"
      } ${className}`}
      onKeyDown={onKeyDown}
    >
      {items.map((t) => {
        const active = t.value === value;
        return (
          <button
            key={t.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            className={`relative flex h-11 shrink-0 items-center gap-1.5 transition-colors duration-100 ${
              items.length > 3 ? "text-lead max-sm:text-body" : "text-lead"
            } ${
              active
                ? "font-bold text-ink"
                : "font-medium text-pencil hover:text-ink"
            }`}
            onClick={() => onChange(t.value)}
          >
            {t.label}
            {t.count !== undefined && (
              <span className="tnum text-body font-medium text-pencil">
                {t.count}
              </span>
            )}
            {active && (
              <motion.span
                layoutId={`tab-underline-${id}`}
                className="absolute inset-x-0 bottom-1 h-0.5 rounded-full bg-ink"
                transition={glide}
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
