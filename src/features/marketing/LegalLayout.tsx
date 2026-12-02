import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { CaretLeft } from "@phosphor-icons/react";
import { Wordmark } from "@ui/Wordmark";

// Typography for the legal pages, set from one place because the content is
// plain headings, paragraphs and lists.
const PROSE = [
  "[&_h1]:text-heading [&_h1]:font-bold lg:[&_h1]:text-display [&_h1]:mb-2",
  "[&_h2]:text-title [&_h2]:font-bold",
  "[&_p]:mb-4 [&_p]:text-lead [&_p]:text-ink",
  "[&_ul]:mb-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:text-lead [&_li]:mb-2 [&_li::marker]:text-pencil",
  "[&_a]:underline [&_a]:decoration-rule [&_a]:decoration-2 [&_a]:underline-offset-3 hover:[&_a]:decoration-ink",
  "[&_strong]:font-semibold",
].join(" ");

/**
 * One part of a legal page: its heading in the left margin and what it says
 * beside it. The page is as wide as the app, and this is how it uses the
 * width: a long page can be scanned by its headings, and the text keeps a
 * line length that can be read. On a narrow screen the heading stands above.
 */
export function LegalSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="grid gap-x-12 gap-y-2 border-t border-rule py-8 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <h2>{title}</h2>
      <div className="max-w-3xl [&>:last-child]:mb-0">{children}</div>
    </section>
  );
}

/** Shared frame for the public Privacy and Terms pages. */
export default function LegalLayout({ children }: { children: ReactNode }) {
  const location = useLocation();
  // Go back to whichever page linked here; a direct visit goes home.
  const from = (location.state as { from?: string } | null)?.from ?? "/";
  return (
    <div className="safe-gutter mx-auto w-full max-w-290 pb-24 lg:px-12">
      <header className="flex h-20 items-center">
        <Link
          to="/"
          aria-label="Lumi AI, home"
          className="flex h-11 items-center"
        >
          <Wordmark />
        </Link>
      </header>
      <main className="pt-4">
        <Link
          to={from}
          className="-ml-1 mb-6 inline-flex h-8 items-center gap-1 pointer-coarse:h-11 text-body text-pencil transition-colors duration-100 hover:text-ink"
        >
          <CaretLeft size={16} />
          {from === "/login"
            ? "Sign in"
            : from === "/settings"
              ? "Settings"
              : from === "/support"
                ? "Help and feedback"
                : "Home"}
        </Link>
        <div className={PROSE}>{children}</div>
      </main>
    </div>
  );
}
