import type { MouseEvent } from "react";
import { Link } from "react-router-dom";
import { CaretLeft } from "@phosphor-icons/react";

interface Props {
  /** Where it leads, for the link's own address (see `useBack`). */
  to: string;
  /** The name of that place: "Today", "Library", a class. */
  label: string;
  /** Go there. A plain click does this instead of following the address. */
  go: () => void;
  className?: string;
}

/**
 * The way back, at the top of a page that was opened from another: a class
 * from the library, a review from Today, a file from its class. One line,
 * the same on every such page, so that leaving always sits in the same
 * place.
 *
 * A plain click goes back through history, so the place it came from is not
 * added a second time. Opening it in a new tab still works, because it
 * stays a real link.
 *
 * A name too long for its place is cut short with an ellipsis: a class
 * called "Introduction to Organic Chemistry II" must not push whatever
 * shares the line with it (a review's progress, a test's) off a phone.
 */
export function BackLink({ to, label, go, className = "" }: Props) {
  const onClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go();
  };
  return (
    <Link
      to={to}
      onClick={onClick}
      className={`-ml-1 inline-flex h-8 max-w-full min-w-0 items-center gap-1 text-body text-pencil transition-colors duration-100 hover:text-ink pointer-coarse:h-11 ${className}`}
    >
      <CaretLeft size={16} className="shrink-0" />
      <span className="truncate">{label}</span>
    </Link>
  );
}
