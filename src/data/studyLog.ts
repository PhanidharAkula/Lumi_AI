/**
 * A record of which days someone studied.
 *
 * Why this exists: a card's row only remembers its *latest* review. Review the
 * same cards on Monday and Tuesday and Monday's trace is overwritten, so a
 * streak worked out from those rows shrinks as you keep studying. The log is
 * append-only: one row per person per day.
 *
 * It writes to two places:
 *  - this device's localStorage (always available), and
 *  - the `study_days` table, once migration 31 has been run. Until then the
 *    table is simply missing; that is detected once and the log stays local.
 */
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@shared/lib/supabaseClient";
import { useAuth } from "./auth";
import { dayKey } from "./memory";
import { queryClient } from "./queryClient";

const localKey = (userId: string | null) =>
  `lumi:study-days:${userId ?? "anon"}`;

export function readLocalStudyDays(userId: string | null): string[] {
  try {
    const raw = localStorage.getItem(localKey(userId));
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((d) => typeof d === "string") : [];
  } catch {
    return [];
  }
}

function writeLocalStudyDay(userId: string | null, day: string) {
  try {
    const days = new Set(readLocalStudyDays(userId));
    if (days.has(day)) return;
    days.add(day);
    // A year of history is plenty for streaks and the activity view.
    const kept = [...days].sort().slice(-400);
    localStorage.setItem(localKey(userId), JSON.stringify(kept));
  } catch {
    /* storage unavailable: the server log (if present) still records it */
  }
}

/**
 * null = not checked yet, false = the table isn't there. A missing table is
 * remembered for the browser session, so a project that hasn't run the
 * migration answers one 404 per session instead of one per page load. A new
 * session checks again, which is how the table is picked up once it exists.
 */
const MISSING = "lumi:study-days:missing";

function wasMissing(): boolean {
  try {
    return sessionStorage.getItem(MISSING) === "1";
  } catch {
    return false;
  }
}

let tableReady: boolean | null = wasMissing() ? false : null;

function markMissing(): void {
  tableReady = false;
  try {
    sessionStorage.setItem(MISSING, "1");
  } catch {
    /* storage blocked: it will simply be checked again next load */
  }
}

const isMissingTable = (error: { code?: string; message?: string } | null) =>
  !!error &&
  (error.code === "PGRST205" ||
    error.code === "42P01" ||
    /study_days/.test(error.message ?? ""));

// The table isn't in the generated types until the migration is applied.
const studyDays = () => (supabase as any).from("study_days");

const logKey = (userId: string | null) => ["study-log", userId] as const;

export function useStudyLog() {
  const { userId } = useAuth();
  return useQuery({
    queryKey: logKey(userId),
    enabled: !!userId && tableReady !== false,
    staleTime: 5 * 60_000,
    retry: false,
    queryFn: async (): Promise<string[]> => {
      const { data, error } = await studyDays()
        .select("day")
        .eq("user_id", userId);
      if (error) {
        if (isMissingTable(error)) markMissing();
        return [];
      }
      tableReady = true;
      return ((data ?? []) as { day: string }[]).map((r) => r.day);
    },
  });
}

/**
 * Record that `reviews` cards were studied today. Safe to call often: it
 * never throws and never blocks the study flow.
 */
export async function logStudy(
  userId: string | null,
  reviews: number
): Promise<void> {
  if (!userId || reviews <= 0) return;
  const day = dayKey(Date.now());
  writeLocalStudyDay(userId, day);
  if (tableReady === false) return;
  try {
    const { data, error } = await studyDays()
      .select("reviews")
      .eq("user_id", userId)
      .eq("day", day)
      .maybeSingle();
    if (error) {
      if (isMissingTable(error)) markMissing();
      return;
    }
    tableReady = true;
    const total = (Number(data?.reviews) || 0) + reviews;
    await studyDays().upsert(
      { user_id: userId, day, reviews: total },
      { onConflict: "user_id,day" }
    );
    queryClient.setQueryData<string[]>(logKey(userId), (prev = []) =>
      prev.includes(day) ? prev : [...prev, day]
    );
  } catch {
    /* offline: the local copy has it */
  }
}
