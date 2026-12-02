import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import {
  supabase,
  forgetStoredSession,
  readStoredSession,
  sessionAtStart,
} from "@shared/lib/supabaseClient";
import { isDemo, leaveDemo } from "./demo/mode";
import { forgetKept } from "./kept";
import { forgetCache, persistCache, restoreCache } from "./persist";
import { queryClient } from "./queryClient";
import { forgetReturn } from "./returnTo";
import {
  adminQuery,
  forgetStoredAdmin,
  proQuery,
  trimQuery,
  settingsQuery,
} from "./settings";
import { setStoragePlan, setTrimDate } from "./plan";
import { chooseVoice, voiceChoice } from "@features/ask/speech";
import {
  chooseTheme,
  isProTheme,
  showBrowserTheme,
  themeChoice,
  themeForAccount,
  type KeptTheme,
} from "@app/theme";

/** What a signed-in person is shown: the app, the maintenance screen, or
 *  nothing for the moment it takes to find out which. */
export type Gate = "open" | "checking" | "closed";

/** How long the answer to "is the app open to this person" is waited for
 *  before going by what is already known. */
const GATE_WAIT_MS = 4000;

interface AuthValue {
  session: Session | null;
  user: User | null;
  userId: string | null;
  /** First name for greetings, falling back to the email's local part. */
  firstName: string;
  isAdmin: boolean;
  /** On Pro. What that opens is the server's to decide; this is what the
   *  screens show. */
  isPro: boolean;
  /** False only for the moment before a first answer about admin access, on
   *  a browser that has never asked for this person before. */
  adminKnown: boolean;
  /** "closed" while an admin has the app in maintenance mode (admins still
   *  get in). */
  gate: Gate;
  /** Where someone who chose to sign out is sent. Null when nobody has: the
   *  session ended by itself, or there never was one. */
  leftTo: string | null;
  demo: boolean;
  /**
   * Sign out, and go to `to` (the sign-in screen unless told otherwise).
   * On this device only, unless `everywhere` is asked for. Says whether it
   * happened: signing out everywhere needs the server, and without it
   * nothing is changed.
   */
  signOut: (to?: string, everywhere?: boolean) => Promise<boolean>;
}

const AuthContext = createContext<AuthValue | null>(null);

function firstNameOf(user: User | null): string {
  if (!user) return "";
  const full = (user.user_metadata?.full_name as string | undefined)?.trim();
  if (full) return full.split(/\s+/)[0]!;
  return user.email?.split("@")[0] ?? "";
}

/**
 * Auth state for the whole app.
 *
 * First paint never waits on the network: the session is read synchronously
 * from storage, and validation, token refresh and the admin/maintenance flags
 * all load in the background. (Gating render on an auth round-trip once left
 * people stuck on a loader when a cold connection stalled.) Every request is
 * still authorized by row-level security on the server, so rendering
 * optimistically from the stored session is safe.
 *
 * Admin access and the app's settings are asked for at the same moment as
 * the session is checked, not after it, and start from what this browser
 * last heard (see settings.ts). So the Admin link is there from the first
 * frame for an admin, and no screen has to ask again.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const demo = isDemo();
  const [session, setSession] = useState<Session | null>(() => {
    const stored = readStoredSession();
    // Before anything is drawn: the study data as it was last read, so the
    // first screen opens on it instead of on a spinner (see persist.ts).
    if (!demo && stored?.user?.id) restoreCache(queryClient, stored.user.id);
    return stored;
  });
  const userId = session?.user?.id ?? null;
  const userIdRef = useRef(userId);
  userIdRef.current = userId;
  // True from the press of Sign out until this browser has let go of the
  // session.
  const leavingRef = useRef(false);
  const [leftTo, setLeftTo] = useState<string | null>(null);
  // ...and kept up to date from here on, for whoever is signed in.
  useEffect(() => {
    if (demo) return;
    return persistCache(queryClient, () => userIdRef.current);
  }, [demo]);
  const settings = useQuery(settingsQuery(!demo && !!userId));
  const admin = useQuery(adminQuery(demo ? null : userId));
  const isAdmin = admin.data === true;
  const pro = useQuery(proQuery(demo ? null : userId));
  const isPro = pro.data === true;
  // The storage sentences are written from the plan (see data/plan.ts).
  setStoragePlan(isPro);
  // Light and dark belong to the browser: the home page, the sign-in page
  // and every account open in the one chosen here. Only a Pro theme goes
  // with the account, kept in the sign-in's own details so that a second
  // device opens in it too. It is shown while the account is signed in and
  // on Pro, and stays kept, to come back the day it is on Pro again.
  // The voice answers are read in goes with the account as well.
  const keptVoice = session?.user?.user_metadata?.lumi_voice;
  useEffect(() => {
    if (demo || !userId) return;
    if (
      (keptVoice === "male" || keptVoice === "female") &&
      keptVoice !== voiceChoice()
    ) {
      chooseVoice(keptVoice);
    }
  }, [demo, userId, keptVoice]);
  const keptTheme = session?.user?.user_metadata as KeptTheme | undefined;
  const keptKey = `${String(keptTheme?.lumi_theme ?? "")}|${String(
    keptTheme?.lumi_theme_free ?? ""
  )}`;
  useEffect(() => {
    if (demo) return;
    if (!userId) {
      // Signed out: back to this browser's own light or dark.
      if (isProTheme(themeChoice())) showBrowserTheme();
      return;
    }
    // Until the plan is known the page stays as it opened.
    if (pro.dataUpdatedAt === 0) return;
    const theirs = themeForAccount(keptTheme, isPro);
    if (theirs) {
      if (theirs !== themeChoice()) chooseTheme(theirs);
    } else if (isProTheme(themeChoice())) {
      // Not on Pro (or Pro with no theme of its own), and the page is in a
      // Pro theme: from an account signed in here before, or Pro has ended.
      showBrowserTheme();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, userId, isPro, pro.dataUpdatedAt, keptKey]);
  // And from the date someone who left Pro has to be under the limit by.
  const trim = useQuery(trimQuery(demo ? null : userId));
  setTrimDate(isPro ? null : (trim.data ?? null));
  const adminKnown = demo || !userId || admin.data !== undefined;

  // Maintenance keeps everyone but admins out. Which screen someone gets is
  // not drawn from a guess: on a visit that starts from a remembered "in
  // maintenance", or on a browser that has never asked, nothing is drawn
  // until both answers (is it on, is this an admin) have been read. Acting
  // on the remembered one showed the maintenance screen for a moment after
  // it had ended; not acting on it showed the app for a moment first, and at
  // an address the app does not have, "There's no page here" before the
  // maintenance screen replaced it. A visit that starts from a remembered
  // "open" is drawn at once, as before: that is nearly every visit, and it
  // must never wait on the network.
  const mightBeClosed = settings.data
    ? settings.data.maintenance
    : !settings.isError;
  const closed = !demo && !!userId && mightBeClosed && !isAdmin;
  const checked =
    (settings.dataUpdatedAt > 0 || settings.isError) &&
    (admin.dataUpdatedAt > 0 || admin.isError);
  // The wait has a limit, and once it is over it stays over: a request that
  // stalls must not leave a blank page, and asking again from the
  // maintenance screen must not blank that screen.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!closed) {
      setSettled(false);
      return;
    }
    if (checked) {
      setSettled(true);
      return;
    }
    const timer = setTimeout(() => setSettled(true), GATE_WAIT_MS);
    return () => clearTimeout(timer);
  }, [closed, checked]);
  const gate: Gate = !closed
    ? "open"
    : checked
      ? "closed"
      : !settled
        ? "checking"
        : // Out of patience. What was last seen stands; with nothing ever
          // seen, the app is shown (its own requests say what is wrong).
          settings.data
          ? "closed"
          : "open";

  useEffect(() => {
    if (demo) return;

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, next) => {
      // Signing out: nothing that arrives in that moment (a token being
      // renewed, say) may put the person back in.
      if (leavingRef.current && event !== "SIGNED_OUT") return;
      setSession(next);
      if (next) setLeftTo(null);
      // The session has just been renewed, or picked up again. Anything that
      // could not be read while it was not (see the Supabase client) is
      // asked for now, so a screen that said "couldn't load" mends itself.
      if (next && (event === "TOKEN_REFRESHED" || event === "SIGNED_IN")) {
        void queryClient.refetchQueries({
          predicate: (query) => query.state.status === "error",
        });
      }
      if (event === "SIGNED_OUT") {
        queryClient.clear();
        forgetStoredAdmin();
        forgetCache();
        forgetKept();
      } else if (next?.user?.id) {
        // Nothing of anyone else's stays behind on this browser: not their
        // study data, and not the chat they had open.
        forgetCache(next.user.id);
        forgetKept(next.user.id);
      }
    });

    // A session kept from an earlier visit is checked with the server, in
    // the background. One made during this page load (the way back from
    // Google) has just been checked by the SDK itself: on a fast connection
    // it was already stored by the time this ran, and was asked about a
    // second time.
    let lastCheck = 0;
    const check = async () => {
      lastCheck = Date.now();
      try {
        const {
          data: { user },
          error,
        } = await supabase.auth.getUser();
        if (!user && !leavingRef.current) {
          // Sign out only when the server definitively rejects the token
          // (revoked or deleted), never on a network blip.
          const status = (error as { status?: number } | null)?.status;
          if (typeof status === "number" && status >= 400 && status < 500) {
            await supabase.auth.signOut({ scope: "local" });
            setSession(null);
          }
        }
      } catch {
        /* offline: stay signed in on the stored session */
      }
    };
    if (sessionAtStart?.user?.id) void check();

    // And again each time the app comes back into view, at most once a
    // minute. "Sign out of every device" ends this browser's session on the
    // server, but a tab left open here carried on with the pass it already
    // held, for up to an hour (the owner pressed it, and the other device
    // stayed signed in). Asked on return, the server says the session is
    // gone, and this device follows within moments of being looked at.
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastCheck < 60_000) return;
      if (!readStoredSession()?.user?.id) return;
      void check();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [demo]);

  const signOut = useCallback(
    async (to: string = "/login", everywhere = false): Promise<boolean> => {
      if (demo) {
        leaveDemo("/");
        return true;
      }
      leavingRef.current = true;
      // Leaving was a choice, so the page being left is not somewhere to
      // come back to: the next sign-in, whoever it is, starts on Today.
      forgetReturn();
      setLeftTo(to);
      // The page being gone to is nobody's: this browser's own light or dark.
      showBrowserTheme();

      if (everywhere) {
        // Every device is something only the server can do, so it is asked
        // first and nothing changes here until it has said yes. Done the
        // other way round (this browser first), a lost connection would
        // leave the person signed out here, believing their other devices
        // were too.
        let done = false;
        try {
          const { error } = await supabase.auth.signOut({ scope: "global" });
          done = !error;
        } catch {
          done = false;
        }
        leavingRef.current = false;
        if (!done) {
          setLeftTo(null);
          return false;
        }
        // The SDK has let go of the session and said so, which emptied
        // everything kept for this person (see the listener above).
        setSession(null);
        return true;
      }

      // This device only: what "Sign out" means everywhere else. It used to
      // end every session the person had, so signing out on a library
      // computer also signed them out of their own phone.
      //
      // The screen changes at once. It used to wait for the server's answer,
      // which on a slow connection was most of a second of nothing happening.
      queryClient.clear();
      forgetStoredAdmin();
      forgetCache();
      forgetKept();
      setSession(null);
      let told = false;
      try {
        const { error } = await supabase.auth.signOut({ scope: "local" });
        told = !error;
      } catch {
        told = false;
      }
      if (!told) {
        // The server could not be told (no connection, or it failed). The
        // SDK then keeps the session on this browser, and the next refresh
        // would open the account again: on a shared computer, for whoever
        // sits down next. So it is removed here, and the page loaded afresh
        // so that nothing of it is left in memory either.
        forgetStoredSession();
        window.location.replace(to);
        return true;
      }
      leavingRef.current = false;
      return true;
    },
    [demo]
  );

  const value = useMemo<AuthValue>(() => {
    const user = session?.user ?? null;
    return {
      session,
      user,
      userId: user?.id ?? null,
      firstName: firstNameOf(user),
      isAdmin,
      isPro,
      adminKnown,
      gate,
      leftTo,
      demo,
      signOut,
    };
  }, [session, isAdmin, isPro, adminKnown, gate, leftTo, demo, signOut]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// A provider and its hook belong together; the fast-refresh rule would split them.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside <AuthProvider>");
  return value;
}
