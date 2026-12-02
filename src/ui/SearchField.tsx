import { useRef } from "react";
import { X } from "@phosphor-icons/react";
import { IconButton } from "./Button";
import { Input } from "./Field";

interface Props {
  value: string;
  onChange: (value: string) => void;
  /** Said in the box while it is empty, and read out as its name. */
  placeholder: string;
  compact?: boolean;
}

/**
 * A box to find something in a list, with a cross to empty it.
 *
 * The cross sits over the end of the box and the room for it is kept there
 * all the time, so the box, and the text in it, never move when it comes
 * and goes. A plain field with a search keyboard, not the browser's own
 * search box: that brings a clear button of its own, drawn in its colors
 * and not this app's, and in some browsers none at all.
 */
export function SearchField({ value, onChange, placeholder, compact }: Props) {
  const box = useRef<HTMLInputElement>(null);
  // Whether the cross was pressed by a pointer (a finger, a mouse) rather
  // than from the keyboard. The click itself does not say so reliably: its
  // count of presses is 0 for a tap in Safari's engine.
  const pointed = useRef(false);
  const filled = value.length > 0;
  return (
    <div className="relative">
      <Input
        ref={box}
        type="text"
        inputMode="search"
        enterKeyHint="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        compact={compact}
        className="pr-11 pointer-coarse:pr-12"
      />
      <IconButton
        label="Clear the search"
        size="sm"
        // Hidden while there is nothing to clear (not only see-through: a
        // button nobody can see is not left to screen readers either), but
        // always in its place.
        className={`absolute inset-y-0 right-1.5 my-auto transition-[opacity,visibility] duration-100 ${
          filled ? "visible opacity-100" : "invisible opacity-0"
        }`}
        onPointerDown={() => {
          pointed.current = true;
        }}
        onClick={(e) => {
          const byPointer = pointed.current;
          pointed.current = false;
          onChange("");
          // From the keyboard (Enter or Space on the cross), the keyboard
          // goes back to the box: the cross is gone and must not keep it.
          // From a click or a tap it goes nowhere: putting it back in the
          // box opened the keyboard on a phone, and the person only wanted
          // the list back.
          if (!byPointer) box.current?.focus();
          else e.currentTarget.blur();
        }}
      >
        <X size={16} weight="bold" />
      </IconButton>
    </div>
  );
}
