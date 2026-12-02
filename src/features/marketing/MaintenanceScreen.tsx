import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@data/auth";
import { adminQuery, settingsQuery } from "@data/settings";
import { useAskToSignOut } from "@app/SignOut";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { Button } from "@ui/Button";
import { Wordmark } from "@ui/Wordmark";

/**
 * Shown to everyone but admins while the app is in maintenance mode.
 *
 * It used to be a heading and a paragraph and nothing to press: no way to
 * find out whether the work had finished short of reloading the page, and no
 * way to sign out and come back as somebody else.
 */
export default function MaintenanceScreen() {
  usePageMeta({ title: "Back in a little while - Lumi AI" });
  const { user, userId } = useAuth();
  const askToSignOut = useAskToSignOut();
  const client = useQueryClient();
  const [checking, setChecking] = useState(false);
  const [answer, setAnswer] = useState<"still" | "unknown" | null>(null);

  const tryAgain = async () => {
    setChecking(true);
    setAnswer(null);
    try {
      // Asked once and answered straight away. (Left to the usual retries, a
      // lost connection kept the button spinning for seconds before saying so.)
      const [settings] = await Promise.all([
        client.fetchQuery({
          ...settingsQuery(true),
          staleTime: 0,
          retry: false,
        }),
        // Someone made an admin in the meantime gets in on the same press.
        client
          .fetchQuery({ ...adminQuery(userId), staleTime: 0, retry: false })
          .catch(() => undefined),
      ]);
      // If the work is over, the app takes this screen's place by itself.
      if (settings.maintenance) setAnswer("still");
    } catch {
      setAnswer("unknown");
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="safe-gutter mx-auto flex min-h-dvh w-full max-w-290 flex-col lg:px-12">
      <header className="flex h-20 items-center">
        <Wordmark />
      </header>
      <main className="flex flex-1 flex-col justify-center pb-24">
        <div className="w-full max-w-md">
          <h1 className="text-heading font-bold lg:text-display">
            Back in a little while
          </h1>
          <p className="mt-3 text-lead text-pencil">
            Lumi is being worked on right now. Your classes, cards and progress
            are safe, and nothing is lost by waiting.
          </p>

          <div className="mt-8 flex flex-wrap gap-2">
            <Button variant="soft" loading={checking} onClick={tryAgain}>
              Try again
            </Button>
            <Button variant="quiet" onClick={askToSignOut}>
              Sign out
            </Button>
          </div>

          <p className="mt-4 min-h-6 text-body text-pencil" role="status">
            {answer === "still"
              ? "Still being worked on. That was checked just now."
              : answer === "unknown"
                ? "Couldn't check. Look at your connection, then try again."
                : ""}
          </p>

          {user?.email && (
            <p className="mt-6 text-body text-pencil">
              Signed in as <span className="text-ink">{user.email}</span>
            </p>
          )}
        </div>
      </main>
    </div>
  );
}
