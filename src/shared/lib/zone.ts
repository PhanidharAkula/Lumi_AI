/**
 * The time zone this device is set to, by name ("Asia/Kolkata"), or null
 * when the browser will not say.
 *
 * It goes with every request that counts against the day's limit, so that
 * the day is the person's own (see api/_day.ts). Read each time it is
 * needed, not once: a laptop carried across a border changes its answer
 * while the app is open.
 */
export function deviceZone(): string | null {
  try {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    return typeof zone === "string" && zone ? zone : null;
  } catch {
    return null;
  }
}
