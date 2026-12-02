import { Link } from "react-router-dom";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { useAuth } from "@data/auth";
import { Button } from "@ui/Button";
import { Wordmark } from "@ui/Wordmark";

export default function NotFound() {
  usePageMeta({ title: "Page not found - Lumi AI" });
  const { session } = useAuth();
  return (
    <div className="safe-gutter mx-auto flex min-h-dvh w-full max-w-290 flex-col lg:px-12">
      <header className="flex h-20 items-center">
        <Link
          to="/"
          aria-label="Lumi AI, home"
          className="flex h-11 items-center"
        >
          <Wordmark />
        </Link>
      </header>
      <main className="flex flex-1 flex-col justify-center pb-24">
        <div className="w-full max-w-md">
          <h1 className="text-heading font-bold lg:text-display">
            There's no page here
          </h1>
          <p className="mt-3 text-lead text-pencil">
            The link may be old or mistyped.
          </p>
          <div className="mt-7">
            <Button to={session ? "/today" : "/"}>
              {session ? "Go to Today" : "Go to the home page"}
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
}
