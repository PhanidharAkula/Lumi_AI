import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { supabase } from "./supabaseClient";
import { isDemo } from "@data/demo/mode";
import {
  asOf,
  fromKept,
  fromServer,
  turned,
  withTotal,
  withUnits,
  type TokenBudget,
} from "./budget";
import { deviceZone } from "./zone";

export type { TokenBudget };

interface BudgetContextValue {
  budget: TokenBudget | null;
  refresh: () => void;
}

const BudgetContext = createContext<BudgetContextValue>({
  budget: null,
  refresh: () => {},
});

// Cache the last-known budget so the gauge shows a value instantly on open
// instead of popping in after /api/usage returns (refreshed in the background).
const BUDGET_CACHE_KEY = "lumiBudget";

/** The reading kept from the last visit, as it stands now: one whose day has
 *  ended since is a new day with nothing used (see `asOf`). */
function readBudgetCache(): TokenBudget | null {
  try {
    const raw = localStorage.getItem(BUDGET_CACHE_KEY);
    if (!raw) return null;
    const kept = fromKept(JSON.parse(raw));
    return kept ? asOf(kept, Date.now()) : null;
  } catch {
    /* ignore */
  }
  return null;
}

/** How stale the reading may get before an auth event is allowed to refetch
 *  it. The SDK reports the session again every time the tab regains focus,
 *  and each fetch is a function call plus an auth check on the server. It is
 *  also the least time between two readings asked for because the day has
 *  turned or the last try failed. */
const QUIET_MS = 60_000;
/** How often the reading is checked against the clock while the app is
 *  open. Two numbers are compared; the server is asked only when the day has
 *  turned. */
const TICK_MS = 60_000;
/** A reading that has not answered by now is given up, so the next can be
 *  asked for: one that hung held every later one up behind it. */
const READ_LIMIT_MS = 10_000;

/**
 * One shared daily allowance for the whole app. It is read from /api/usage on
 * mount and when someone signs in. After that, each answer says what it used
 * (a "lumi:usage" event carrying `units`), so the count is kept up to date
 * here without asking the server again after every message.
 *
 * The day is the person's own and ends at midnight on their clock. When it
 * ends the reading here becomes a new day's, with nothing used, and the
 * server is asked. A single long timer was not enough for that: it stops
 * while a laptop sleeps and is held back in a tab nobody is looking at. The
 * reading is checked once a minute instead, and whenever the tab is looked
 * at again or the connection comes back.
 */
export function TokenBudgetProvider({ children }: { children: ReactNode }) {
  // The demo spends nothing and has no reading. It used to start with
  // whatever the account last signed in on this browser had kept, and say
  // "You've used 85% of today's limit" under a message box that costs
  // nothing to use.
  const [budget, setBudget] = useState<TokenBudget | null>(() =>
    isDemo() ? null : readBudgetCache()
  );
  const fetchedAt = useRef(0);
  const current = useRef(budget);
  current.current = budget;
  // The server has to be asked: the day turned, or the last try failed.
  const owed = useRef(false);
  // When an answer last said what it used. A reading that was asked for
  // before that and arrives after it may not have the whole answer in it.
  const reportedAt = useRef(0);

  // The reading on its way, and whose it is. Signing in reports the session
  // more than once in the same moment (the page opening, then the SDK saying
  // so), and each report asked the server again: three calls for one answer.
  const flying = useRef<{ token: string; done: Promise<void> } | null>(null);

  // Nobody is signed in: nothing is shown, nothing is owed, and a reading
  // still on its way is dropped when it lands. Left to land, it was put on
  // screen and kept in this browser after the person it was for had gone,
  // for whoever signed in next to see.
  const signedOut = useCallback(() => {
    owed.current = false;
    flying.current = null;
    current.current = null;
    setBudget(null);
  }, []);

  const refresh = useCallback(async () => {
    // The demo never calls the AI service, so there is no budget to read.
    if (isDemo()) return;
    fetchedAt.current = Date.now();
    try {
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();
      const token = session?.access_token;
      if (!token) {
        // "Nobody is signed in" and "could not tell" are not the same. A
        // sign-in that could not be renewed just now (a laptop opened with
        // no connection yet) comes back as no session and an error, with
        // the person still signed in. Taken for signing out, it wiped the
        // count from the screen and from this browser, and nothing asked
        // for it again.
        if (error) owed.current = true;
        else signedOut();
        return;
      }
      if (flying.current?.token === token) return await flying.current.done;

      // Is this reading still the one being waited for? Not once the person
      // has signed out, or somebody else has signed in: then it is neither
      // shown nor asked for again on their account.
      const wanted = () => flying.current?.token === token;
      const done = (async () => {
        const asked = Date.now();
        // The zone goes with the request: the server counts the person's own
        // day, and says when it ends.
        const zone = deviceZone();
        const headers: Record<string, string> = {
          Authorization: `Bearer ${token}`,
        };
        if (zone) headers["X-Lumi-Zone"] = zone;
        let resp: Response;
        try {
          resp = await fetch("/api/usage", {
            headers,
            signal:
              typeof AbortSignal.timeout === "function"
                ? AbortSignal.timeout(READ_LIMIT_MS)
                : undefined,
          });
        } catch {
          // No answer. What is on screen stays, and it is asked for again.
          if (wanted()) owed.current = true;
          return;
        }
        if (!resp.ok) {
          if (wanted()) owed.current = true;
          return;
        }
        // An answer that cannot be read is no answer: the connection went
        // between its first line and the rest, or the time ran out.
        let answer: unknown;
        try {
          answer = await resp.json();
        } catch {
          if (wanted()) owed.current = true;
          return;
        }
        const read = fromServer(answer, Date.now(), zone);
        if (!read || !wanted()) return;
        // An answer said what the day's count was while this was on its way.
        // That figure was taken after the answer was settled; this one may
        // have been taken before. The count on screen is kept, the rest of
        // the reading is taken, and the server is asked once more.
        const held = current.current;
        const behind =
          reportedAt.current > asked &&
          !!held &&
          held.day !== undefined &&
          held.day === read.day;
        const reading = behind
          ? {
              ...read,
              used: held.used,
              remaining: Math.max(0, read.limit - held.used),
            }
          : read;
        owed.current = behind;
        current.current = reading;
        setBudget(reading);
      })();
      flying.current = { token, done };
      try {
        await done;
      } finally {
        if (flying.current?.done === done) flying.current = null;
      }
    } catch {
      /* ignore - the bar just won't render */
    }
  }, [signedOut]);

  useEffect(() => {
    refresh();
    const onUsage = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { limit?: number; units?: number; day?: string; used?: number }
        | undefined;
      // An admin save carries the new limit; reflect it at once (a refetch
      // could read the still-cached old value and undo it).
      if (typeof detail?.limit === "number" && detail.limit > 0) {
        const limit = detail.limit;
        setBudget((b) =>
          b ? { ...b, limit, remaining: Math.max(0, limit - b.used) } : b
        );
        return;
      }
      // An answer says what it used, and what the day's count then was:
      // that count is shown as it stands (see withTotal). A server with no
      // store to count in gives no count, and the units are added to the
      // one already here. Neither is done when the answer is not known to
      // be for the day the count is for (it was let in a moment before
      // midnight, or the day has turned since the count was read), nor
      // when the device has changed zone since: then the server is asked.
      if (typeof detail?.units === "number" && detail.units >= 0) {
        reportedAt.current = Date.now();
        const held = current.current;
        // Nothing has been read yet. The reading on its way, or the next
        // try for it (see `check`), will have this answer in it.
        if (!held) return;
        const standing = asOf(held, Date.now());
        const next =
          (standing.zone ?? null) !== deviceZone()
            ? null
            : typeof detail.used === "number"
              ? withTotal(standing, detail.used, detail.day)
              : withUnits(standing, detail.units, detail.day);
        // Kept in step here too: two answers can report before the screen
        // has been drawn again, and the second must add to the first.
        current.current = next ?? standing;
        setBudget(current.current);
        if (next) return;
        owed.current = true;
      }
      // Anything else (a failed call, an older caller): ask the server.
      refresh();
    };
    window.addEventListener("lumi:usage", onUsage);
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!session) {
        signedOut();
        return;
      }
      // Refetch for a new sign-in, or when the reading has gone stale; not for
      // every focus of the tab.
      if (!current.current || Date.now() - fetchedAt.current > QUIET_MS) {
        void refresh();
      }
    });

    // Keeping the reading in step with the day. Nothing is asked of the
    // server unless the day has turned, the device has changed zone, or the
    // last try failed, and then not more than once in QUIET_MS. A first
    // reading that failed is tried for again here too: with none held there
    // was nothing to check, and Settings stayed without its count until the
    // page was reloaded.
    const check = () => {
      if (isDemo()) return;
      const held = current.current;
      const at = Date.now();
      if (held && turned(held, at)) {
        owed.current = true;
        current.current = asOf(held, at);
        setBudget(current.current);
      } else if (held && (held.zone ?? null) !== deviceZone()) {
        owed.current = true;
      }
      if (owed.current && at - fetchedAt.current > QUIET_MS) void refresh();
    };
    const tick = window.setInterval(check, TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);

    return () => {
      window.removeEventListener("lumi:usage", onUsage);
      sub.subscription.unsubscribe();
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
    };
  }, [refresh, signedOut]);

  // Persist the budget so the next open seeds the gauge instantly; clear it on
  // sign-out so a stale value never lingers. Not in the demo: it has no
  // reading, and "none" written here would remove the one kept for the
  // account that is signed in on this browser.
  useEffect(() => {
    if (isDemo()) return;
    try {
      if (budget)
        localStorage.setItem(BUDGET_CACHE_KEY, JSON.stringify(budget));
      else localStorage.removeItem(BUDGET_CACHE_KEY);
    } catch {
      /* ignore */
    }
  }, [budget]);

  return (
    <BudgetContext.Provider value={{ budget, refresh }}>
      {children}
    </BudgetContext.Provider>
  );
}

// A provider and its hook belong together; the fast-refresh rule would split them.
// eslint-disable-next-line react-refresh/only-export-components
export function useTokenBudget(): BudgetContextValue {
  return useContext(BudgetContext);
}
