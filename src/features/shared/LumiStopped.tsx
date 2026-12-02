import { useAppSettings } from "@data/queries";
import { useTokenBudget } from "@shared/lib/tokenBudget";

/** Said where Lumi would be asked, while an admin has stopped it. The same
 *  words as the server's refusal (stoppedFor in api/_ratelimit.ts). */
// eslint-disable-next-line react-refresh/only-export-components
export const STOPPED = {
  blocked:
    "Lumi is turned off for this account. Your classes, cards and tests are all here. Write to support@studywithlumi.com if you think this is a mistake.",
  paused:
    "Lumi's answers, cards and tests are paused. Everything you've made is here, and reviewing works as usual.",
} as const;

/**
 * Whether Lumi is stopped for this person, and why: their account is
 * blocked (Admin, People), or Lumi is paused for everyone (Admin,
 * Controls). Null when it works. Only what is drawn: the server refuses the
 * call itself whatever the screen shows.
 */
// eslint-disable-next-line react-refresh/only-export-components
export function useLumiStopped(): keyof typeof STOPPED | null {
  const { budget } = useTokenBudget();
  const { data: settings } = useAppSettings();
  if (budget?.blocked) return "blocked";
  if (settings?.aiPaused) return "paused";
  return null;
}

/** The line itself, in a dialog or above the box where a question is
 *  written. Nothing when Lumi works. */
export function LumiStoppedNote({ className = "" }: { className?: string }) {
  const stopped = useLumiStopped();
  if (!stopped) return null;
  return (
    <p
      role="status"
      className={`on-wash rounded-card bg-wash px-4 py-3 text-body text-ink ${className}`}
    >
      {STOPPED[stopped]}
    </p>
  );
}
