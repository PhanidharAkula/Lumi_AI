import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from "react";

const SURFACE =
  "w-full rounded-control bg-(--soft) px-3.5 text-field text-ink transition-[background-color,box-shadow] duration-100 focus:bg-paper focus:shadow-[inset_0_0_0_2px_var(--color-ink)] disabled:text-faint";

interface FieldShell {
  label?: string;
  /** Help text under the field. Replaced by `error` when set. */
  hint?: string;
  error?: string | null;
}

function Shell({
  id,
  label,
  hint,
  error,
  children,
}: FieldShell & { id: string; children: ReactNode }) {
  return (
    <div className="flex w-full flex-col gap-1.5">
      {label && (
        <label htmlFor={id} className="text-caption font-semibold text-ink">
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-note`} role="alert" className="text-caption text-red">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-note`} className="text-caption text-pencil">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

type InputProps = FieldShell &
  InputHTMLAttributes<HTMLInputElement> & {
    /** The height of the buttons and dropdowns it sits beside, for a row of
     *  filters. (A height passed in `className` loses to the field's own.) */
    compact?: boolean;
  };

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { label, hint, error, id, className = "", compact = false, ...rest },
  ref
) {
  const auto = useId();
  const fieldId = id ?? auto;
  return (
    <Shell id={fieldId} label={label} hint={hint} error={error}>
      <input
        ref={ref}
        id={fieldId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error || hint ? `${fieldId}-note` : undefined}
        className={`${SURFACE} ${compact ? "h-10 pointer-coarse:h-11" : "h-11"} ${className}`}
        {...rest}
      />
    </Shell>
  );
});

type TextareaProps = FieldShell & TextareaHTMLAttributes<HTMLTextAreaElement>;

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(
  function Textarea({ label, hint, error, id, className = "", ...rest }, ref) {
    const auto = useId();
    const fieldId = id ?? auto;
    return (
      <Shell id={fieldId} label={label} hint={hint} error={error}>
        <textarea
          ref={ref}
          id={fieldId}
          aria-invalid={error ? true : undefined}
          aria-describedby={error || hint ? `${fieldId}-note` : undefined}
          className={`${SURFACE} min-h-24 py-2.5 ${className}`}
          {...rest}
        />
      </Shell>
    );
  }
);
