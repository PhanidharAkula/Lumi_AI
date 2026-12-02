/**
 * What the Help and Admin screens read, as cached queries.
 *
 * Both screens used to fetch their own data each time they opened, and Admin
 * made its four requests one after another: is this person an admin, then the
 * people, then their activity, then the messages. On a connection where one
 * request takes 130 ms that is over half a second of spinner and empty page
 * on every visit. Here the requests run side by side, the answers are kept
 * for the next visit, and they can be started before the click that opens
 * the screen (see AccountMenu in the app shell).
 */
import type { QueryClient } from "@tanstack/react-query";
import { supabase } from "@shared/lib/supabaseClient";
import {
  adminGetAllTickets,
  getMyTickets,
  type SupportTicket,
} from "@shared/services/supportService";

export interface Person {
  id: string;
  email: string;
  name: string;
  joined: string;
  region: string;
  isAdmin: boolean;
  /** On Pro (script 34). */
  isPro: boolean;
  /** Lumi is turned off for them by an admin (script 37). */
  isBlocked: boolean;
  classes: number;
  files: number;
  storage: number;
  /** From admin_get_activity_stats, when that function exists. */
  decks?: number;
  reviewed?: number;
  tests?: number;
  chats?: number;
  lastActive?: string | null;
}

export interface People {
  people: Person[];
  /** The activity figures are there (migration 32 has been run). */
  detailed: boolean;
}

export const ADMIN_PEOPLE = ["admin", "people"] as const;
export const ADMIN_TICKETS = ["admin", "tickets"] as const;
export const myTicketsKey = (userId: string | null) =>
  ["my-tickets", userId] as const;

/** Set once the optional activity function has answered "no such function",
 *  so it is not asked for again each time the list refreshes. A reload asks
 *  once more, which is how it is found after migration 32 has been run. */
let activityMissing = false;
const NO_SUCH_FUNCTION = "PGRST202";
let proMissing = false;
let blockedMissing = false;

async function fetchPeople(): Promise<People> {
  // The second and third are optional (they exist once migrations 32 and 34
  // have been run), so they are asked for alongside the first, not after it,
  // and their failure is not the page's failure. (Who is on Pro used to be
  // asked for after the other two: a second wait, and the list's spinner
  // came and went in a flash.)
  type Optional = Promise<{ data: unknown; error: { code?: string } | null }>;
  const none = { data: null, error: { code: NO_SUCH_FUNCTION } };
  const [stats, activity, listed, blockedRows] = await Promise.all([
    supabase.rpc("admin_get_user_stats"),
    activityMissing
      ? { data: null, error: { code: NO_SUCH_FUNCTION } }
      : ((supabase as any).rpc("admin_get_activity_stats") as Promise<{
          data: unknown;
          error: { code?: string } | null;
        }>),
    proMissing
      ? none
      : ((supabase as any).rpc("admin_get_pro_users") as Optional),
    blockedMissing
      ? none
      : ((supabase as any).rpc("admin_get_blocked_users") as Optional),
  ]);
  if (stats.error) throw stats.error;
  if (activity.error?.code === NO_SUCH_FUNCTION) activityMissing = true;
  // Who is on Pro. Until script 34 has been run there is nobody to list.
  const pro = new Set<string>();
  if (listed.error?.code === NO_SUCH_FUNCTION) proMissing = true;
  for (const row of (listed.data as { user_id?: string }[] | null) ?? []) {
    if (row?.user_id) pro.add(row.user_id);
  }
  // Who is blocked. Until script 37 has been run, nobody can be.
  const blocked = new Set<string>();
  if (blockedRows.error?.code === NO_SUCH_FUNCTION) blockedMissing = true;
  for (const row of (blockedRows.data as { user_id?: string }[] | null) ?? []) {
    if (row?.user_id) blocked.add(row.user_id);
  }

  const people: Person[] = (stats.data ?? []).map((u) => ({
    id: u.user_id,
    email: u.email ?? "",
    name:
      u.full_name ||
      ((u.raw_user_meta_data as { full_name?: string } | null)?.full_name ??
        ""),
    joined: u.created_at,
    region: u.region || "Unknown",
    isAdmin: u.is_admin === true,
    isPro: pro.has(u.user_id),
    isBlocked: blocked.has(u.user_id),
    classes: Number(u.classes_count) || 0,
    files: Number(u.files_count) || 0,
    storage: Number(u.total_storage) || 0,
  }));

  const detailed = !activity.error && Array.isArray(activity.data);
  if (detailed) {
    const byId = new Map<string, any>(
      (activity.data as any[]).map((row) => [row.user_id, row])
    );
    for (const person of people) {
      const a = byId.get(person.id);
      if (!a) continue;
      person.decks = Number(a.decks_count) || 0;
      person.reviewed = Number(a.cards_reviewed) || 0;
      person.tests = Number(a.tests_count) || 0;
      person.chats = Number(a.chats_count) || 0;
      person.lastActive = a.last_active_at ?? null;
    }
  }
  return { people, detailed };
}

async function fetchAllTickets(): Promise<SupportTicket[]> {
  const { data, error } = await adminGetAllTickets();
  if (error) throw new Error(error);
  return data;
}

async function fetchMyTickets(): Promise<SupportTicket[]> {
  const { data, error } = await getMyTickets();
  if (error) throw new Error(error);
  return data;
}

/* ── Kept for this tab ──
 *
 * What Admin last read, kept in this tab only (sessionStorage), so a refresh
 * draws the page at once and the fresh copy replaces it a moment later. Not
 * in the browser for good, as the study data is: these are other people's
 * names and addresses, and they go when the tab is closed or the admin signs
 * out (see forgetStoredAdmin). */
const TAB_PREFIX = "lumi:admin-tab:";

function keptInTab<T>(name: string): T | undefined {
  try {
    const raw = sessionStorage.getItem(TAB_PREFIX + name);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** Keep what was read (or changed) for the next refresh of this tab. */
export function keepInTab(name: string, value: unknown): void {
  try {
    sessionStorage.setItem(TAB_PREFIX + name, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the next refresh waits, as before */
  }
}

/** Kept, then read again: shown at once and asked for straight away. */
const inTab = <T>(name: string, read: () => Promise<T>) => ({
  queryFn: async () => {
    const value = await read();
    keepInTab(name, value);
    return value;
  },
  initialData: () => keptInTab<T>(name),
  initialDataUpdatedAt: 0,
});

export const adminPeopleQuery = {
  queryKey: ADMIN_PEOPLE,
  ...inTab("people", fetchPeople),
  staleTime: 60_000,
};

/** How many times Lumi has been asked, as the server has counted them. */
export interface AskedCounts {
  /** When counting began (the first call counted). */
  since: string | null;
  /** Everything people asked for: the four below, added up. */
  total: number;
  questions: number;
  cards: number;
  tests: number;
  marked: number;
}

export const ADMIN_ASKED = ["admin", "asked"] as const;

async function fetchAsked(): Promise<AskedCounts> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const resp = await fetch("/api/stats", {
    headers: session?.access_token
      ? { Authorization: `Bearer ${session.access_token}` }
      : {},
  });
  if (!resp.ok) throw new Error(`stats ${resp.status}`);
  return (await resp.json()) as AskedCounts;
}

export const adminAskedQuery = {
  queryKey: ADMIN_ASKED,
  ...inTab("asked", fetchAsked),
  staleTime: 60_000,
  retry: 1,
};

/* ── What each person has cost this week ── */

export const ADMIN_USE = ["admin", "use"] as const;

/** What each account has cost Lumi in its current week, in the units the
 *  allowance is counted in, by account id (none: nothing this week). */
async function fetchUse(ids: string[]): Promise<Record<string, number>> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  const resp = await fetch("/api/stats", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(session?.access_token
        ? { Authorization: `Bearer ${session.access_token}` }
        : {}),
    },
    body: JSON.stringify({ use: ids }),
  });
  if (!resp.ok) throw new Error(`use ${resp.status}`);
  return ((await resp.json()) as { use?: Record<string, number> }).use ?? {};
}

export const adminUseQuery = (ids: string[]) => ({
  queryKey: [...ADMIN_USE, ids.length] as const,
  ...inTab("use", () => fetchUse(ids)),
  staleTime: 60_000,
  retry: 1,
});

/** Give an account its week's allowance back (see giveWeekBack). */
export async function giveWeekBack(
  id: string
): Promise<"done" | "none" | "failed"> {
  try {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    const resp = await fetch("/api/stats", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(session?.access_token
          ? { Authorization: `Bearer ${session.access_token}` }
          : {}),
      },
      body: JSON.stringify({ giveBack: id }),
    });
    if (!resp.ok) return "failed";
    const outcome = ((await resp.json()) as { outcome?: string }).outcome;
    return outcome === "done" || outcome === "none" ? outcome : "failed";
  } catch {
    return "failed";
  }
}

export const adminTicketsQuery = {
  queryKey: ADMIN_TICKETS,
  ...inTab("tickets", fetchAllTickets),
  staleTime: 60_000,
};

export const myTicketsQuery = (userId: string | null) => ({
  queryKey: myTicketsKey(userId),
  queryFn: fetchMyTickets,
  enabled: !!userId,
  staleTime: 60_000,
});

/** Start loading what Help shows, ahead of the click that opens it. */
export function prefetchMyTickets(
  client: QueryClient,
  userId: string | null
): void {
  if (userId) void client.prefetchQuery(myTicketsQuery(userId));
}

/** Start loading what Admin shows, ahead of the click that opens it. */
export function prefetchAdmin(client: QueryClient): void {
  void client.prefetchQuery(adminPeopleQuery);
  void client.prefetchQuery(adminTicketsQuery);
}
