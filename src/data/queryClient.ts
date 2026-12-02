import { QueryClient } from "@tanstack/react-query";
import { sessionNotRenewed } from "./errors";

/**
 * Whether a read that failed is asked for again straight away.
 *
 * A stalled first request on a cold connection usually succeeds on a second
 * try, so most failures get two more. Two kinds get none, because another
 * try in the next second cannot go differently: with no connection at all
 * (the screen then says so at once, where it used to spin through the
 * retries first), and while the session is waiting to be renewed (see the
 * Supabase client; the read is asked for again when it has been).
 */
export function worthRetrying(failures: number, error: unknown): boolean {
  if (sessionNotRenewed(error)) return false;
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return false;
  }
  return failures < 2;
}

/**
 * One cache for everything the app reads. Screens share it, so moving between
 * Today, a class and Progress shows data instantly and refreshes it in the
 * background instead of putting up a loader on every navigation.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 30 * 60_000,
      retry: worthRetrying,
      retryDelay: (attempt) => Math.min(700 * 2 ** attempt, 4000),
      refetchOnWindowFocus: true,
      // Asked for even when the browser says it is offline. The default
      // holds the request back until the connection returns, with nothing
      // to show for it: opened with no connection, a screen stayed on its
      // spinner for as long as that lasted. Sent anyway, it fails at once
      // and the screen says "check your connection"; and when the
      // connection is back, it is asked for again without a press.
      networkMode: "always",
      refetchOnReconnect: true,
    },
    // A save made with no connection fails there and then, and says so. Held
    // back instead, it would be sent whenever the connection returned (or
    // never, if the tab was closed first) with the screen having moved on.
    mutations: { retry: 0, networkMode: "always" },
  },
});
