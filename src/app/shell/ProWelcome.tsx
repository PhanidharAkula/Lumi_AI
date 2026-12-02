import { useEffect, useState } from "react";

import { PRO_STARTED } from "./proStarted";

interface Piece {
  dx: number;
  dy: number;
  fall: number;
  turn: number;
  spin: number;
  width: number;
  height: number;
  delay: number;
  color: string;
  round: boolean;
}

const COLORS = [
  "var(--color-marker)",
  "var(--color-marker)",
  "var(--color-marker-deep)",
  "var(--color-marker-pale)",
];

/** Strokes thrown up and outward from one point, each a little different,
 *  in two waves: a wide first one and a smaller one a moment later. A few
 *  are round dots of ink. Made once per burst. */
function pieces(): Piece[] {
  const reach = Math.min(window.innerWidth, window.innerHeight) * 0.62;
  const wave = (count: number, scale: number, wait: number): Piece[] =>
    Array.from({ length: count }, (_, i) => {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const far = reach * scale * (0.4 + Math.random() * 0.6);
      const round = Math.random() < 0.18;
      return {
        dx: Math.cos(angle) * far,
        // Thrown upward more than down: they have somewhere to fall from.
        dy: Math.sin(angle) * far * 0.75 - reach * 0.12,
        fall: reach * (0.35 + Math.random() * 0.45),
        turn: (angle * 180) / Math.PI,
        spin: (Math.random() - 0.5) * 420,
        width: round ? 9 + Math.random() * 7 : 20 + Math.random() * 52,
        height: round ? 0 : 9 + Math.random() * 6,
        delay: wait + Math.random() * 160,
        color: round
          ? "var(--color-ink)"
          : COLORS[Math.floor(Math.random() * COLORS.length)]!,
        round,
      };
    });
  return [...wave(44, 1, 0), ...wave(26, 0.55, 220)];
}

/**
 * The moment an account becomes Pro: a burst of the marker's strokes over
 * the page, once, and then it is gone. It is the app's own mark thrown in
 * the air, not confetti from somewhere else. It stands above everything and
 * takes no clicks, so the page under it can be used at once.
 */
export function ProWelcome() {
  const [burst, setBurst] = useState<Piece[] | null>(null);
  useEffect(() => {
    let timer = 0;
    const start = () => {
      // For someone who has asked for less motion, becoming Pro is said by
      // the badge and the message, and nothing moves.
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      window.clearTimeout(timer);
      setBurst(pieces());
      timer = window.setTimeout(() => setBurst(null), 2500);
    };
    window.addEventListener(PRO_STARTED, start);
    return () => {
      window.removeEventListener(PRO_STARTED, start);
      window.clearTimeout(timer);
    };
  }, []);
  if (!burst) return null;
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 z-(--z-toast) overflow-hidden"
    >
      {burst.map((p, i) => (
        <span
          key={i}
          className="pro-burst-piece"
          style={
            {
              width: p.width,
              height: p.round ? p.width : p.height,
              borderRadius: p.round ? "50%" : undefined,
              background: p.color,
              animationDelay: `${p.delay}ms`,
              "--dx": `${p.dx}px`,
              "--dy": `${p.dy}px`,
              "--fall": `${p.fall}px`,
              "--turn": `${p.turn}deg`,
              "--spin": `${p.spin}deg`,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
