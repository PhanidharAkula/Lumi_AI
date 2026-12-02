import { createClient } from "@supabase/supabase-js";
import type { Session, SupabaseClient, User } from "@supabase/supabase-js";
import type { Database } from "./database.types";
import { isDemo } from "@data/demo/mode";
import { createDemoClient, demoSession } from "@data/demo/client";
import { guardedFetch } from "./guardedFetch";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!supabaseUrl || !supabaseAnonKey) {
  console.error(
    "Missing Supabase environment variables! Check your .env file."
  );
}

/**
 * An AbortSignal that aborts after `ms`. Use to bound a specific query tighter
 * than the global request timeout (e.g. so a screen can fail fast and retry).
 */
export function timeoutSignal(ms: number): AbortSignal {
  const controller = new AbortController();
  setTimeout(() => {
    controller.abort(new DOMException("Request timed out", "TimeoutError"));
  }, ms);
  return controller.signal;
}

let real: SupabaseClient<Database> | null = null;
let sample: SupabaseClient<Database> | null = null;

/** The client for the real project. Made the first time it is needed, so a
 *  visit that opens in the demo and stays there never makes one. */
function realClient(): SupabaseClient<Database> {
  return (real ??= createClient<Database>(supabaseUrl, supabaseAnonKey, {
    auth: {
      persistSession: true,
      storage: localStorage,
    },
    global: {
      // Time limits on every request, and nothing asked for as nobody
      // while someone is signed in (see guardedFetch.ts).
      fetch: guardedFetch({
        publicKey: supabaseAnonKey,
        signedIn: () => keptSession() !== null,
      }),
    },
  }));
}

/** The stand-in that answers from sample data held in this tab. */
function sampleClient(): SupabaseClient<Database> {
  return (sample ??= createDemoClient() as unknown as SupabaseClient<Database>);
}

/**
 * The data client. Which one answers is decided each time it is used: the
 * sample data while the demo is on, the real project otherwise. In the demo
 * nothing reaches the database.
 *
 * It used to be chosen once, as the page loaded, which is why starting or
 * leaving the demo had to load the page again. Everything that uses it asks
 * for `supabase.something` at the moment of use, so the choice can be made
 * there.
 */
export const supabase: SupabaseClient<Database> = new Proxy(
  {} as SupabaseClient<Database>,
  {
    get(_target, property) {
      const client = isDemo() ? sampleClient() : realClient();
      const value = Reflect.get(client, property, client);
      return typeof value === "function" ? value.bind(client) : value;
    },
  }
);

// Outside the demo the real client is made straight away, as it always was:
// it is what notices a sign-in coming back from Google in the address.
if (!isDemo()) realClient();

/**
 * The signed-in user, from the session the SDK already holds. `auth.getUser()`
 * asks the server every time, which puts a network round trip in front of each
 * load and save for an answer the browser already has. The server still decides
 * what a request may touch (row-level security), so the id is all that is
 * needed here.
 */
export async function currentUser(): Promise<User | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user ?? null;
}

// The SDK persists the session as plain JSON under this key (it computes the
// same `sb-<project-ref>-auth-token` from the URL's first hostname segment).
const AUTH_STORAGE_KEY = (() => {
  try {
    return `sb-${new URL(supabaseUrl).hostname.split(".")[0]}-auth-token`;
  } catch {
    return "";
  }
})();

/**
 * Take the session off this browser without asking the server. For a sign-out
 * the server could not be told about: the SDK keeps the session in that case,
 * and the next refresh would open the account again.
 */
export function forgetStoredSession(): void {
  try {
    if (AUTH_STORAGE_KEY) localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    /* storage blocked: nothing was kept */
  }
}

/**
 * Read the persisted session straight from localStorage, synchronously.
 *
 * Used to SEED the app's auth state at boot so first paint reflects the real
 * logged-in/out state instantly and never waits on - or hangs on - the SDK's
 * async getSession()/init-time token refresh. A stalled call there used to pin
 * the entire app on the boot loader until a manual page refresh. The SDK still
 * validates + refreshes in the background and fires onAuthStateChange to correct
 * this, and every request is authorized server-side (RLS) regardless of the seed.
 */
export function readStoredSession(): Session | null {
  if (isDemo()) return demoSession as unknown as Session;
  return keptSession();
}

/** The real session this browser holds, demo or not. */
function keptSession(): Session | null {
  try {
    if (!AUTH_STORAGE_KEY) return null;
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (s && typeof s.access_token === "string" && s.user) return s as Session;
  } catch {
    /* unreadable / not-yet-written - treat as logged out (corrected on init) */
  }
  return null;
}

/**
 * The session this page load started with, if there was one. Read here, as
 * the module loads and before the SDK has done anything, so that a session
 * the SDK goes on to make (coming back from Google) is never mistaken for
 * one kept from an earlier visit.
 */
export const sessionAtStart: Session | null = readStoredSession();
