import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { supabase } from "@shared/lib/supabaseClient";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { useQuery } from "@tanstack/react-query";
import { rememberReturn } from "@data/returnTo";
import { fetchSignupsOpen } from "@data/settings";
import { Button } from "@ui/Button";
import { ThemeToggle } from "@ui/ThemeToggle";
import { Wordmark } from "@ui/Wordmark";

/** Google's mark, in Google's colors, as their sign-in guidelines require. */
const GoogleG = () => (
  <svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">
    <path
      fill="#EA4335"
      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
    />
    <path
      fill="#4285F4"
      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
    />
    <path
      fill="#FBBC05"
      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
    />
    <path
      fill="#34A853"
      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
    />
  </svg>
);

export default function Login() {
  usePageMeta({ title: "Sign in - Lumi AI", path: "/login" });
  const navigate = useNavigate();
  const location = useLocation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Closed by an admin (Admin, Controls): said before anyone tries.
  const { data: signupsOpen = true } = useQuery({
    queryKey: ["signups-open"],
    queryFn: fetchSignupsOpen,
    staleTime: 60_000,
  });

  // Where the person was headed before they were asked to sign in. Kept across
  // the round trip to Google, which reloads the page.
  const from = (location.state as { from?: string } | null)?.from;
  useEffect(() => rememberReturn(from), [from]);

  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" && session) navigate("/today");
    });
    return () => data.subscription.unsubscribe();
  }, [navigate]);

  const signIn = async () => {
    setError(null);
    setLoading(true);
    try {
      const { error: failed } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: `${window.location.origin}/auth/callback`,
          queryParams: { access_type: "offline" },
        },
      });
      if (failed) throw failed;
    } catch {
      setError("Couldn't reach Google. Check your connection and try again.");
      setLoading(false);
    }
  };

  return (
    <div className="safe-gutter mx-auto flex min-h-dvh w-full max-w-290 flex-col lg:px-12">
      <header className="flex h-20 items-center justify-between">
        <Link
          to="/"
          aria-label="Lumi AI, home"
          className="flex h-11 items-center"
        >
          <Wordmark />
        </Link>
        <ThemeToggle />
      </header>

      <main className="flex flex-1 flex-col justify-center pb-24">
        <div className="w-full max-w-md">
          <h1 className="text-heading font-bold lg:text-display">Sign in</h1>
          <p className="mt-3 text-lead text-pencil">
            {signupsOpen
              ? "Lumi uses your Google account, so there's no new password. First time here? The same button creates your account."
              : "Lumi uses your Google account, so there's no new password. New accounts are closed, so this is for people who already have one."}
          </p>

          {error && (
            <p role="alert" className="mt-6 text-body text-red">
              {error}
            </p>
          )}

          {/* One stack: both buttons take the height and the width of the
              larger, so pointing at the second lights up the same shape as
              the first. */}
          <div className="mt-8 inline-flex flex-col items-stretch gap-2">
            <Button
              size="lg"
              variant="soft"
              icon={<GoogleG />}
              loading={loading}
              onClick={signIn}
            >
              Continue with Google
            </Button>
            <Button size="lg" variant="quiet" to="/demo">
              Look around the demo instead
            </Button>
          </div>
        </div>
      </main>

      <footer className="flex gap-6 pb-7 text-body text-pencil">
        <Link
          to="/privacy"
          state={{ from: "/login" }}
          className="inline-flex h-11 items-center hover:text-ink"
        >
          Privacy
        </Link>
        <Link
          to="/terms"
          state={{ from: "/login" }}
          className="inline-flex h-11 items-center hover:text-ink"
        >
          Terms
        </Link>
      </footer>
    </div>
  );
}
