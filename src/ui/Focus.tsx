import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { X } from "@phosphor-icons/react";
import { IconButton } from "./Button";

interface Props {
  /** What the button that ends it is called: "End session", "Close". */
  closeLabel: string;
  onClose: () => void;
  /** Across the top, beside the close button: a session's line and count. */
  bar?: ReactNode;
  children: ReactNode;
}

/**
 * A screen with one job and one way out: a review, a practice test.
 *
 * The app's navigation steps aside, so that nothing on screen leads away
 * from the work except the button that ends it (a test half done is not
 * left by a stray press on "Library"), and a phone gives the work its whole
 * height. It is still the same app: the same paper, and the same width as
 * the frame around every other page, with the close button where the app's
 * name stands and the count ending where a page's right edge is. The work
 * itself sits in the page's own column, in the middle of that width.
 *
 * (These screens were once the whole window on a grey ground, which read as
 * another app; then pages inside the frame, where the navigation was one
 * press away from dropping a test.)
 */
export function Focus({ closeLabel, onClose, bar, children }: Props) {
  return (
    <motion.div
      className="safe-x mx-auto flex min-h-dvh w-full max-w-290 flex-col"
      // The same quick fade a page has when the destination changes.
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.16, ease: "easeOut" }}
    >
      <header className="flex h-14 shrink-0 items-center gap-4 px-3 sm:px-5 lg:mt-10 lg:h-11 lg:pl-5.5 lg:pr-12">
        <IconButton label={closeLabel} onClick={onClose}>
          <X size={20} />
        </IconButton>
        {bar}
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="flex flex-1 flex-col px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] outline-none lg:px-12 lg:pb-12"
      >
        <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col">
          {children}
        </div>
      </main>
    </motion.div>
  );
}
