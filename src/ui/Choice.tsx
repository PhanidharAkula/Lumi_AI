import { useId } from "react";

interface Option<T extends string | number> {
  value: T;
  label: string;
}

interface Props<T extends string | number> {
  label: string;
  value: T;
  onChange: (value: T) => void;
  options: Option<T>[];
  disabled?: boolean;
}

/** Pick one of a few options. A radio group that looks like a row of keys. */
export function Choice<T extends string | number>({
  label,
  value,
  onChange,
  options,
  disabled = false,
}: Props<T>) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <span id={id} className="text-caption font-semibold text-ink">
        {label}
      </span>
      <div role="radiogroup" aria-labelledby={id} className="flex gap-1.5">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <button
              key={String(o.value)}
              type="button"
              role="radio"
              aria-checked={selected}
              disabled={disabled}
              onClick={() => onChange(o.value)}
              className={`h-10 min-w-14 flex-1 whitespace-nowrap rounded-control px-3 text-body font-semibold max-sm:px-2 transition-colors duration-100 pointer-coarse:h-11 ${
                selected
                  ? "bg-ink text-paper"
                  : "bg-(--soft) text-ink hover:bg-rule active:bg-rule disabled:text-faint"
              }`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
