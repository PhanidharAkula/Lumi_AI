import { motion } from "framer-motion";
import { spring } from "./motion";

interface Props {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Accessible name. Put the visible label next to the switch yourself. */
  label: string;
  disabled?: boolean;
}

/** An on/off switch. The knob slides; on is ink, off is the rule color. */
export function Switch({ checked, onChange, label, disabled = false }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      // Pointed at, it darkens a step, like every other control. (It did
      // nothing, which on a switch that shuts everyone out of the app read
      // as "is this even live?".)
      className={`flex h-7 w-12 shrink-0 items-center rounded-full p-0.5 transition-[background-color,filter] duration-150 disabled:opacity-60 ${
        checked
          ? "justify-end bg-ink enabled:hover:bg-ink-soft"
          : "justify-start bg-rule enabled:hover:brightness-95"
      }`}
    >
      <motion.span
        layout
        transition={spring.snap}
        className="size-6 rounded-full bg-paper shadow-card"
      />
    </button>
  );
}
