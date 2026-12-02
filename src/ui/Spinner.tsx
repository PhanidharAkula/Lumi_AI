interface Props {
  size?: number;
  className?: string;
  /** Announced to screen readers. Omit when a visible label sits beside it. */
  label?: string;
}

/** A plain ring. Inherits the current text color. */
export function Spinner({ size = 18, className = "", label }: Props) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={`inline-block shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent ${className}`}
      style={{ width: size, height: size }}
    />
  );
}
