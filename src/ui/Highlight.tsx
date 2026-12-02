import { useEffect, useState, type CSSProperties, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** Share drawn in full marker, 0 to 1. This is what's remembered. */
  fill?: number;
  /** Share reached by the pale stroke, 0 to 1. This is what's fading. */
  soft?: number;
  /** Draw the stroke after mount. Off for static marks (logo, repeat views). */
  draw?: boolean;
  /** Wait before drawing, in ms. Lets a list draw top to bottom. */
  delay?: number;
  /** Stroke duration in ms, when the default is too quick (a slow fade). */
  duration?: number;
  className?: string;
}

const clamp = (n: number) =>
  Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;

/**
 * The highlighter. Wraps inline text in a marker stroke whose length is data:
 * a class name highlighted two thirds of the way means two thirds of its cards
 * are still in memory. Changing `fill` later redraws the stroke to its new
 * length (the CSS transition lives on `.hl`).
 */
export function Highlight({
  children,
  fill = 1,
  soft = 0,
  draw = true,
  delay = 0,
  duration,
  className = "",
}: Props) {
  const [drawn, setDrawn] = useState(!draw);

  useEffect(() => {
    if (!draw) return;
    const t = window.setTimeout(() => setDrawn(true), delay + 40);
    return () => window.clearTimeout(t);
  }, [draw, delay]);

  const style = {
    "--hl": drawn ? clamp(fill) : 0,
    "--hl-soft": drawn ? clamp(soft) : 0,
    ...(duration ? { transitionDuration: `${duration}ms` } : {}),
  } as CSSProperties;

  return (
    <span className={`hl ${className}`} style={style}>
      {children}
    </span>
  );
}
