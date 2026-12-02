/**
 * The settings an admin controls for everyone (see Admin, Controls), and
 * whether the person signed in is an admin.
 *
 * Both are asked for once, when the app opens, and shared from the cache.
 * Each used to be fetched by whichever screen needed it, after that screen
 * was already on show: Settings drew "Delete my account" and swapped it for
 * "Contact support" when the answer came, and Admin put up a spinner to ask
 * what the app had already asked. The last answers are also kept in this
 * browser, so the next visit starts from them and not from a guess.
 *
 * Nothing here decides what anyone may do. The database's own rules do that;
 * this only decides what is drawn before the database has answered.
 */
import { supabase } from "@shared/lib/supabaseClient";

export interface AppSettings {
  /** Everyone but admins is shown the maintenance screen. */
  maintenance: boolean;
  /** People may delete their own account from Settings. */
  deletion: boolean;
  /** A note shown on Today. "" when there is none. */
  announcement: string;
  /** Lumi answers, writes and marks nothing for anyone (the server refuses
   *  every call); the screens say so where Lumi would be asked. */
  aiPaused: boolean;
  /** New accounts can be made (script 37 refuses them while this is off). */
  signupsOpen: boolean;
}

export const SETTINGS_KEY = ["app-settings"] as const;
export const adminKey = (userId: string | null) =>
  ["is-admin", userId] as const;

const SETTINGS_STORE = "lumi:app-settings";
const ADMIN_STORE = "lumi:is-admin";

/** The settings table's rows, as the app uses them. A missing row means the
 *  default: not in maintenance, deletion allowed, no note. */
export function settingsFrom(
  rows: { key: string; value: unknown }[] | null | undefined
): AppSettings {
  const map = new Map((rows ?? []).map((row) => [row.key, row.value]));
  const note = map.get("announcement");
  return {
    maintenance: map.get("maintenance_mode") === true,
    deletion: map.get("account_deletion_enabled") !== false,
    announcement: typeof note === "string" ? note.trim() : "",
    aiPaused: map.get("ai_paused") === true,
    signupsOpen: map.get("signups_open") !== false,
  };
}

function read<T>(key: string): T | undefined {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined; // storage blocked or unreadable: start without it
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage full or blocked: the next visit asks again, as before */
  }
}

/** The settings as they were the last time this browser read them. */
export function readStoredSettings(): AppSettings | undefined {
  const stored = read<Partial<AppSettings>>(SETTINGS_STORE);
  if (!stored || typeof stored !== "object") return undefined;
  return {
    maintenance: stored.maintenance === true,
    deletion: stored.deletion !== false,
    announcement:
      typeof stored.announcement === "string" ? stored.announcement : "",
    aiPaused: stored.aiPaused === true,
    signupsOpen: stored.signupsOpen !== false,
  };
}

export function storeSettings(settings: AppSettings): void {
  write(SETTINGS_STORE, settings);
}

export async function fetchAppSettings(): Promise<AppSettings> {
  const { data, error } = await supabase
    .from("app_settings")
    .select("key, value");
  if (error) throw error;
  const settings = settingsFrom(data);
  storeSettings(settings);
  return settings;
}

/**
 * Whether new accounts can be made (Admin, Controls), asked before anyone is
 * signed in: the sign-in page says so when they cannot. Open when it cannot
 * be told (script 37 not run, no connection): the sign-in service has the
 * last word either way.
 */
export async function fetchSignupsOpen(): Promise<boolean> {
  try {
    const { data, error } = await (supabase as any).rpc("signups_open");
    return error ? true : data !== false;
  } catch {
    return true;
  }
}

/** Whether this person was an admin the last time this browser asked. */
export function readStoredAdmin(userId: string | null): boolean | undefined {
  if (!userId) return undefined;
  const stored = read<{ id?: string; admin?: boolean }>(ADMIN_STORE);
  return stored?.id === userId ? stored.admin === true : undefined;
}

export function forgetStoredAdmin(): void {
  try {
    localStorage.removeItem(ADMIN_STORE);
    // The counts on Admin's tabs (see Admin), kept for the same admin, and
    // what Admin read, kept for its tab (see keepInTab).
    localStorage.removeItem("lumi:admin-counts");
    for (const key of Object.keys(sessionStorage)) {
      if (key.startsWith("lumi:admin-tab:")) sessionStorage.removeItem(key);
    }
  } catch {
    /* nothing was stored */
  }
}

async function fetchIsAdmin(userId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("profiles")
    .select("is_admin")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw error;
  const admin = data?.is_admin === true;
  write(ADMIN_STORE, { id: userId, admin });
  return admin;
}

/* ── On Pro ── */

const PRO_STORE = "lumi:pro";

/** Whether this person was on Pro the last time this browser asked. */
export function readStoredPro(userId: string | null): boolean | undefined {
  if (!userId) return undefined;
  const stored = read<{ id?: string; pro?: boolean }>(PRO_STORE);
  return stored?.id === userId ? stored.pro === true : undefined;
}

/**
 * Whether the person is on Pro, from their own profile. What it unlocks is
 * decided by the server, which reads the same column for itself; this is
 * only so the screen can show what is open to them. Not on Pro when it
 * cannot be told (the column is added by script 34).
 */
async function fetchIsPro(userId: string): Promise<boolean> {
  const { data, error } = await (supabase as any)
    .from("profiles")
    .select("is_pro")
    .eq("id", userId)
    .maybeSingle();
  // A read that failed (no connection, or a refresh that cut it off) says
  // nothing about the plan: what was known stands, here and in this
  // browser. It used to be kept as "not on Pro", and the next visit opened
  // on the free plan and changed a moment later. Only a database without the
  // column (script 34 not run) is an answer of "no".
  if (error && error.code !== "42703") throw error;
  const pro = !error && data?.is_pro === true;
  write(PRO_STORE, { id: userId, pro });
  return pro;
}

/** The date an account that left Pro over the free limit has to be under it
 *  by (see data/plan.ts), or null. Null too when it cannot be read. */
async function fetchTrimBy(userId: string): Promise<string | null> {
  const { data, error } = await (supabase as any)
    .from("profiles")
    .select("trim_by")
    .eq("id", userId)
    .maybeSingle();
  return !error && typeof data?.trim_by === "string" ? data.trim_by : null;
}

export const trimQuery = (userId: string | null) => ({
  queryKey: ["pro", userId, "trim"] as const,
  enabled: !!userId,
  queryFn: () => fetchTrimBy(userId!),
  staleTime: 5 * 60_000,
});

export const proQuery = (userId: string | null) => ({
  queryKey: ["pro", userId] as const,
  enabled: !!userId,
  queryFn: () => fetchIsPro(userId!),
  staleTime: 5 * 60_000,
  initialData: () => readStoredPro(userId),
  initialDataUpdatedAt: 0,
});

/* What is remembered is shown at once and checked again straight away: an
   update time of zero marks it as due. */

export const settingsQuery = (enabled: boolean) => ({
  queryKey: SETTINGS_KEY,
  enabled,
  queryFn: fetchAppSettings,
  staleTime: 60_000,
  initialData: readStoredSettings,
  initialDataUpdatedAt: 0,
});

export const adminQuery = (userId: string | null) => ({
  queryKey: adminKey(userId),
  enabled: !!userId,
  queryFn: () => fetchIsAdmin(userId!),
  staleTime: 5 * 60_000,
  initialData: () => readStoredAdmin(userId),
  initialDataUpdatedAt: 0,
});
