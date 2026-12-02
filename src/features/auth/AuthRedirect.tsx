import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { supabase } from "@shared/lib/supabaseClient";
import { detectRegion } from "@shared/utils/region";
import { warmStudy } from "@data/queries";
import { takeReturn } from "@data/returnTo";
import { adminQuery, fetchSignupsOpen, settingsQuery } from "@data/settings";
import { Button } from "@ui/Button";
import { Spinner } from "@ui/Spinner";

/** The longest the first screen is held back for the answers below. */
const FIRST_SCREEN_WAIT_MS = 2500;

// The profile row can't be written from the browser, so the region goes
// through a database function that only fills it in when it's empty.
async function saveRegion() {
  try {
    await supabase.rpc("set_my_region", { p_region: detectRegion() });
  } catch {
    /* not important enough to stop a sign-in */
  }
}

/**
 * What the first screen needs, asked for all at once: the classes, cards and
 * schedule it is built from, and whether the app is open to this person (it
 * is not, to anyone but an admin, during maintenance). Only the second is
 * waited for, and not for long: with it in hand the first thing drawn is the
 * right screen, where before it was Today for a moment and then the
 * maintenance screen.
 */
async function firstScreen(client: QueryClient, userId: string) {
  warmStudy(client, userId);
  const answers = Promise.allSettled([
    client.fetchQuery(settingsQuery(true)),
    client.fetchQuery(adminQuery(userId)),
  ]);
  await Promise.race([
    answers,
    new Promise((done) => setTimeout(done, FIRST_SCREEN_WAIT_MS)),
  ]);
}

/**
 * Lands here after Google. The tokens in the address become a session, then
 * it moves on: back to the page that asked for the sign-in, or to Today.
 * Shows a way back if anything goes wrong.
 */
export default function AuthRedirect() {
  const navigate = useNavigate();
  const client = useQueryClient();
  // "closed": Google's sign-in came back without an account because new
  // accounts are closed (script 37 refused it).
  const [failed, setFailed] = useState<false | "failed" | "closed">(false);

  useEffect(() => {
    let cancelled = false;
    // Read first: the SDK takes the tokens out of the address once it has
    // used them.
    const hash = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const query = new URLSearchParams(window.location.search);

    void (async () => {
      try {
        const error = query.get("error") || hash.get("error");
        if (error) {
          // The sign-in service says only that the account could not be
          // saved. Whether that was sign-ups being closed is asked.
          const said =
            query.get("error_description") ||
            hash.get("error_description") ||
            "";
          if (/saving new user/i.test(said) && !(await fetchSignupsOpen())) {
            if (!cancelled) setFailed("closed");
            return;
          }
          throw new Error("denied");
        }

        // The SDK reads the tokens in the address by itself as it starts,
        // and `getSession` waits for that. This screen used to hand it the
        // same tokens again, which asked the server who this is a second
        // time, after the first: one round trip of waiting for nothing.
        let {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session) {
          // It could not (its one request failed, say). Once more by hand
          // with the same tokens, if the address had any.
          const access_token = hash.get("access_token");
          const refresh_token = hash.get("refresh_token");
          if (!access_token || !refresh_token) throw new Error("no session");
          const { data, error } = await supabase.auth.setSession({
            access_token,
            refresh_token,
          });
          if (error || !data.session) throw error ?? new Error("no session");
          session = data.session;
        }
        if (cancelled) return;

        // Nobody waits for this one. It used to be finished before the
        // first screen was allowed to start loading.
        void saveRegion();
        await firstScreen(client, session.user.id);
        if (!cancelled) navigate(takeReturn() ?? "/today", { replace: true });
      } catch {
        if (!cancelled) setFailed("failed");
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [navigate, client]);

  return (
    <div className="safe-gutter flex min-h-dvh items-center justify-center">
      {failed === "closed" ? (
        <div className="w-full max-w-md">
          <h1 className="text-heading font-bold">New accounts are closed</h1>
          <p className="mt-3 text-lead text-pencil">
            No account was made with that Google account. If you already use
            Lumi, sign in with the Google account you use it with.
          </p>
          <div className="mt-7">
            <Button to="/login" replace>
              Back to sign in
            </Button>
          </div>
        </div>
      ) : failed ? (
        <div className="w-full max-w-md">
          <h1 className="text-heading font-bold">Sign-in didn't finish</h1>
          <p className="mt-3 text-lead text-pencil">
            Nothing was changed. This usually means the window was closed or
            permission wasn't given. Try once more.
          </p>
          <div className="mt-7">
            <Button to="/login" replace>
              Back to sign in
            </Button>
          </div>
        </div>
      ) : (
        <p className="flex items-center gap-3 text-lead text-pencil">
          <Spinner size={20} />
          Signing you in
        </p>
      )}
    </div>
  );
}
