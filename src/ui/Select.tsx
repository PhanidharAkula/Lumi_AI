import { CaretDown, Check } from "@phosphor-icons/react";
import { Menu, MenuItem } from "./Menu";

interface Option<T extends string> {
  value: T;
  label: string;
}

interface Props<T extends string> {
  /** What is being chosen ("Sort"). Read out with the current choice; the
   *  control itself shows only the choice. */
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
  className?: string;
}

/**
 * Pick one of a list, from a control that shows the current choice. For
 * filters and sorting, where a row of keys (Choice) would take too much room.
 *
 * It is the app's own menu, not the browser's <select>: that one is drawn by
 * each browser in its own style (Safari's looks nothing like the rest of the
 * page) and cannot be made to match.
 */
export function Select<T extends string>({
  label,
  value,
  onChange,
  options,
  className = "",
}: Props<T>) {
  const current = options.find((o) => o.value === value) ?? options[0];
  return (
    <Menu
      align="auto"
      className="max-h-72 overflow-y-auto overscroll-contain"
      trigger={(props) => (
        <button
          type="button"
          aria-label={`${label}: ${current?.label ?? ""}`}
          className={`flex h-10 max-w-full items-center gap-2 rounded-control bg-(--soft) pl-3 pr-2.5 text-field text-ink transition-colors duration-100 hover:bg-rule active:bg-rule aria-expanded:bg-rule pointer-coarse:h-11 ${className}`}
          {...props}
        >
          <span className="truncate">{current?.label}</span>
          <CaretDown size={14} weight="bold" className="shrink-0 text-pencil" />
        </button>
      )}
    >
      {options.map((o) => (
        <MenuItem
          key={o.value}
          current={o.value === value}
          trailing={
            o.value === value ? (
              <Check size={16} weight="bold" className="text-ink" />
            ) : undefined
          }
          onSelect={() => onChange(o.value)}
        >
          {o.label}
        </MenuItem>
      ))}
    </Menu>
  );
}
