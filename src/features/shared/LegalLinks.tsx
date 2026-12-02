import { Link, useLocation } from "react-router-dom";

/**
 * The privacy policy and the terms, at the foot of Settings and of Help, for
 * someone signed in who wants to read again what they agreed to. Quiet, in
 * the same words as on the sign-in page, and the way back from either page
 * leads here again.
 */
export function LegalLinks() {
  const { pathname } = useLocation();
  return (
    <nav aria-label="Legal" className="mt-16 flex gap-6 text-body text-pencil">
      <Link
        to="/privacy"
        state={{ from: pathname }}
        className="inline-flex h-11 items-center hover:text-ink"
      >
        Privacy
      </Link>
      <Link
        to="/terms"
        state={{ from: pathname }}
        className="inline-flex h-11 items-center hover:text-ink"
      >
        Terms
      </Link>
    </nav>
  );
}
