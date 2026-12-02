import { LegalLinks } from "@features/shared/LegalLinks";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@shared/lib/supabaseClient";
import { startsAgain } from "@shared/lib/budget";
import { useTokenBudget } from "@shared/lib/tokenBudget";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { useAuth } from "@data/auth";
import { ORDINARY_ANSWER } from "@data/modes";
import { storageSummary } from "@data/plan";
import { removeStored, useAppSettings, useStorage } from "@data/queries";
import { useAskToSignOut, useAskToSignOutEverywhere } from "@app/SignOut";
import { leaveDemo } from "@data/demo/mode";
import { Button } from "@ui/Button";
import { ConfirmDialog } from "@ui/Dialog";
import { toast } from "@ui/Toast";
import { count } from "@features/shared/format";
import {
  THEMES,
  previewTheme,
  themeToKeep,
  useThemeChoice,
  type KeptTheme,
  type ThemeChoice,
} from "@app/theme";
import { Lock } from "@phosphor-icons/react";
import { ComingSoon } from "@ui/ComingSoon";
import {
  chooseVoice,
  fetchListenTime,
  voiceChoice,
  type Voice,
} from "@features/ask/speech";

const REMINDER_KEY = "lumi:reminder-time";

/** A daily calendar event that links straight to the review. Works in every
 *  calendar app and needs no account, server or notification permission. */
function downloadReminder(time: string) {
  const [h = "19", m = "00"] = time.split(":");
  const now = new Date();
  const stamp = (d: Date) =>
    `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(
      d.getDate()
    ).padStart(2, "0")}`;
  const utc = now.toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Lumi AI//Daily review//EN",
    "BEGIN:VEVENT",
    "UID:daily-review@studywithlumi.com",
    `DTSTAMP:${utc}`,
    // No time zone on purpose: the event follows the device's local time.
    `DTSTART:${stamp(now)}T${h}${m}00`,
    "DURATION:PT10M",
    "RRULE:FREQ=DAILY",
    "SUMMARY:Review with Lumi",
    "DESCRIPTION:A few minutes keeps what you've learned from fading.\\nhttps://www.studywithlumi.com/today",
    "URL:https://www.studywithlumi.com/today",
    "BEGIN:VALARM",
    "TRIGGER:PT0M",
    "ACTION:DISPLAY",
    "DESCRIPTION:Review with Lumi",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
  const url = URL.createObjectURL(new Blob([ics], { type: "text/calendar" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = "lumi-daily-review.ics";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="mt-12">
      <h2 className="text-title font-bold">{title}</h2>
      <div className="mt-3">{children}</div>
    </section>
  );
}

/** Seconds of listening as they are read: "2 min 30 s", "10 minutes". */
const minutes = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  if (s === 0) return `${m} ${m === 1 ? "minute" : "minutes"}`;
  return m === 0 ? `${s} s` : `${m} min ${s} s`;
};

export default function Settings() {
  usePageMeta({ title: "Settings - Lumi AI", path: "/settings" });
  const { user, userId, demo, signOut, isPro } = useAuth();
  const askToSignOut = useAskToSignOut();
  const askToSignOutEverywhere = useAskToSignOutEverywhere();
  const { budget } = useTokenBudget();

  const [time, setTime] = useState(
    () => localStorage.getItem(REMINDER_KEY) || "19:00"
  );
  // Whether people may delete their own account is one of the app's
  // settings, read when the app opened. This page used to ask for it after
  // it was on screen, and drew "Delete my account" until the answer arrived,
  // which for an app with deletion turned off was the wrong button in red.
  // Now the section is drawn once, from what is known. `deletionOn` is
  // undefined only on a browser that has never read the settings, for the
  // moment before they arrive.
  const { data: settings, isError: settingsFailed } = useAppSettings();
  const deletionOn = settings
    ? settings.deletion
    : settingsFailed
      ? true
      : undefined;
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const deleteAccount = async () => {
    if (!userId) return;
    setDeleting(true);
    try {
      // Stored files first: once the rows are gone they can't be found or
      // removed. If this fails the account is left alone, to try again.
      const { data: files, error: filesError } = await supabase
        .from("files")
        .select("path")
        .eq("user_id", userId);
      if (filesError) throw filesError;
      await removeStored((files ?? []).map((f) => f.path));

      const { data, error } = await supabase.rpc("user_delete_own_account");
      const result = data as { ok?: boolean } | null;
      if (error || result?.ok === false) throw new Error("delete failed");

      toast("Your account and everything in it has been deleted.");
      // Out through the same door as signing out, and to the front page:
      // nothing of the account is left on this browser, and the next sign-in
      // starts on Today. (Signing out by hand here went by way of the
      // sign-in screen for a moment, and left this page noted as the one to
      // come back to.)
      void signOut("/");
    } catch {
      setDeleting(false);
      setConfirming(false);
      toast("Couldn't delete the account. Try again, or write to support.");
    }
  };

  const name = (user?.user_metadata?.full_name as string | undefined) ?? "";
  const [theme, chooseHere] = useThemeChoice();
  const [themeSoon, setThemeSoon] = useState(false);
  const setTheme = (choice: ThemeChoice) => {
    chooseHere(choice);
    if (demo || !user) return;
    // Light and dark stay in this browser. Only a Pro theme goes with the
    // account, to the next device.
    const data = themeToKeep(choice, user.user_metadata as KeptTheme, isPro);
    if (!data) return;
    void supabase.auth.updateUser({ data }).then(({ error }) => {
      if (error) toast("Couldn't keep that theme for your other devices.");
    });
  };

  // A short look at a theme that is not open to the account: five seconds,
  // counted down on its button, and then the page is as it was. Leaving
  // Settings ends it at once.
  const [look, setLook] = useState<{ id: ThemeChoice; left: number } | null>(
    null
  );
  const looking = look?.id ?? null;
  useEffect(() => {
    if (!looking) return;
    previewTheme(looking);
    const tick = window.setInterval(() => {
      setLook((now) =>
        now && now.left > 1 ? { ...now, left: now.left - 1 } : null
      );
    }, 1000);
    return () => {
      window.clearInterval(tick);
      previewTheme(null);
    };
  }, [looking]);

  // How much of the week's listening is used (Pro).
  const listened = useQuery({
    queryKey: ["listen-time", userId],
    queryFn: fetchListenTime,
    enabled: !demo && !!userId && isPro,
    staleTime: 30_000,
  });
  // The demo has no account and no plans: its Settings shows what is open
  // to everyone and nothing with a lock on it.
  const themes = demo ? THEMES.filter((t) => !t.pro) : THEMES;
  const [voice, setVoice] = useState<Voice>(voiceChoice);
  const [voiceSoon, setVoiceSoon] = useState(false);
  // The account's own choice, where it has made one (another device).
  const keptVoice = user?.user_metadata?.lumi_voice;
  useEffect(() => {
    if (keptVoice === "male" || keptVoice === "female") setVoice(keptVoice);
  }, [keptVoice]);
  const share = budget && budget.limit > 0 ? budget.used / budget.limit : null;
  const storage = useStorage();
  const stored = storage ? storage.used / storage.limit : 0;

  // How the app looks on this screen. It is kept in this browser, so it is
  // here in the demo as well, where there is no account to keep anything in.
  const appearance = (
    <Section title="Appearance">
      {/* A small picture of each theme: its paper, its ink and its
          marker. The ones that are part of Pro are shown to everyone, with
          a lock for an account that is not on it. */}
      <div
        role="radiogroup"
        aria-label="Theme"
        className="grid max-w-2xl grid-cols-2 gap-2 sm:grid-cols-6"
      >
        {themes.map((t) => {
          const selected = theme === t.id;
          const locked = t.pro && !isPro;
          return (
            <div key={t.id} className="flex flex-col gap-1">
              <button
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={locked ? `${t.label} (locked)` : t.label}
                onClick={() => (locked ? setThemeSoon(true) : setTheme(t.id))}
                className={`flex flex-col gap-2 rounded-control p-2 text-left transition-colors duration-100 ${
                  selected
                    ? "bg-ink text-paper"
                    : "bg-(--soft) text-ink hover:bg-rule active:bg-rule"
                }`}
              >
                <span
                  aria-hidden
                  className="flex h-12 items-center gap-1.5 rounded-[0.375rem] px-2"
                  style={{
                    background: t.paper,
                    border: "1px solid rgb(0 0 0 / 0.08)",
                  }}
                >
                  <span
                    className="h-3 w-7 rounded-[0.2rem]"
                    style={{ background: t.marker }}
                  />
                  <span
                    className="h-1.5 flex-1 rounded-full"
                    style={{ background: t.ink, opacity: 0.85 }}
                  />
                </span>
                <span className="flex items-center justify-between gap-1 px-0.5 text-caption font-semibold">
                  {t.label}
                  {locked && <Lock size={14} aria-hidden />}
                </span>
              </button>
              {/* Under a locked theme, its own Preview: a look at it for a
                few seconds. In the same cell, so it stays under its theme
                however the grid wraps (on a phone it used to sit in a row of
                its own, under all six). */}
              {locked && (
                <Button
                  variant="quiet"
                  size="sm"
                  aria-label={
                    look?.id === t.id
                      ? `Previewing ${t.label}, ${look.left} seconds left`
                      : `Preview ${t.label}`
                  }
                  disabled={look !== null && look.id !== t.id}
                  onClick={() =>
                    setLook(look?.id === t.id ? null : { id: t.id, left: 5 })
                  }
                >
                  <span className="tnum">
                    {look?.id === t.id ? look.left : "Preview"}
                  </span>
                </Button>
              )}
            </div>
          );
        })}
      </div>
      <ComingSoon
        open={themeSoon}
        onClose={() => setThemeSoon(false)}
        title="More themes"
      >
        Four more looks for the whole app: Sunset, Sage, Blossom and Midnight,
        each with its own paper, ink and marker.
      </ComingSoon>
      {/* The voice answers are read in (Listen, under an answer). Shown to
          everyone, with a lock for an account it is not open to. */}
      {!demo && (
        <div className="mt-8">
          <span
            id="voice-label"
            className="text-caption font-semibold text-ink"
          >
            Voice
          </span>
          <div
            role="radiogroup"
            aria-labelledby="voice-label"
            className="mt-1.5 grid max-w-2xl grid-cols-2 gap-2 sm:max-w-xs sm:gap-1.5"
          >
            {(["female", "male"] as const).map((v) => {
              const selected = isPro && voice === v;
              const label = v === "female" ? "Female" : "Male";
              return (
                <button
                  key={v}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  aria-label={isPro ? label : `${label} (locked)`}
                  onClick={() => {
                    if (!isPro) return setVoiceSoon(true);
                    chooseVoice(v);
                    setVoice(v);
                    // Kept with the account, like the theme.
                    if (user) {
                      void supabase.auth
                        .updateUser({ data: { lumi_voice: v } })
                        .then(({ error }) => {
                          if (error)
                            toast(
                              "Couldn't keep that voice for your other devices."
                            );
                        });
                    }
                  }}
                  className={`flex h-10 flex-1 items-center justify-center gap-1.5 rounded-control px-3 text-body font-semibold transition-colors duration-100 pointer-coarse:h-11 ${
                    selected
                      ? "bg-ink text-paper"
                      : "bg-(--soft) text-ink hover:bg-rule active:bg-rule"
                  }`}
                >
                  {label}
                  {!isPro && <Lock size={14} aria-hidden />}
                </button>
              );
            })}
          </div>
          <p className="mt-2 text-caption text-pencil">
            The voice that reads an answer when you press Listen.
          </p>
        </div>
      )}
      <ComingSoon
        open={voiceSoon}
        onClose={() => setVoiceSoon(false)}
        title="Voice"
      >
        Choose the voice that reads answers aloud when you press Listen: a
        female voice or a male one.
      </ComingSoon>
    </Section>
  );

  return (
    <div className="page-column">
      <h1 className="text-heading font-bold lg:text-display">Settings</h1>

      {demo ? (
        <>
          <p className="mt-3 text-lead text-pencil">
            You're in the demo, so there's no account here. Sign in to keep your
            own classes, cards and progress.
          </p>
          <div className="mt-7 flex gap-2">
            <Button onClick={() => leaveDemo("/login")}>Sign in</Button>
            <Button variant="soft" onClick={askToSignOut}>
              Leave the demo
            </Button>
          </div>
          {/* No themes here: light or dark is chosen on the home page, and
              the demo opens the way it was left. */}
        </>
      ) : (
        <>
          <Section title="Account">
            {name && <p className="text-lead text-ink">{name}</p>}
            <p className="text-body text-pencil">{user?.email}</p>
            {/* "Sign out" is this device. The second is for a phone that was
                lost, or a computer somewhere that was left signed in. */}
            <div className="mt-4 flex flex-wrap gap-2">
              <Button variant="soft" onClick={askToSignOut}>
                Sign out
              </Button>
              <Button variant="quiet" onClick={askToSignOutEverywhere}>
                Sign out of every device
              </Button>
            </div>
          </Section>

          {appearance}

          <Section title="Daily reminder">
            <p className="text-body text-pencil">
              Reviewing takes a few minutes, but only works if it happens. Add a
              repeating event to your calendar and it will remind you every day
              with a link to your review.
            </p>
            <div className="mt-4 flex flex-wrap items-end gap-2">
              <label className="flex flex-col gap-1.5">
                <span className="text-caption font-semibold text-ink">
                  Remind me at
                </span>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => {
                    setTime(e.target.value);
                    localStorage.setItem(REMINDER_KEY, e.target.value);
                  }}
                  className="tnum h-11 rounded-control bg-wash px-3.5 text-field text-ink focus:bg-paper focus:shadow-[inset_0_0_0_2px_var(--color-ink)]"
                />
              </label>
              <Button
                className="h-11"
                onClick={() => {
                  downloadReminder(time);
                  toast("Open the downloaded file to add it to your calendar.");
                }}
              >
                Add to calendar
              </Button>
            </div>
          </Section>

          {budget && share !== null && (
            <Section title="This week's use of Lumi">
              {/* In numbers. It said "0% used" and nothing else: nobody
                  could tell what the limit was, or how far a question went
                  towards it. */}
              <p className="tnum text-body text-pencil">
                {count(budget.used)} of {count(budget.limit)} tokens used this
                week, across chat, cards and tests. An ordinary answer uses
                about {ORDINARY_ANSWER}.{" "}
                {/* When, on their own clock. Midnight for nearly everyone;
                    said from the instant the server gave, so it is also right
                    where it is not (see startsAgain). */}
                {startsAgain(budget.resetsAt) ||
                  "It starts again every Monday."}
              </p>
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-wash"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.round(share * 100))}
                aria-label="Today's use of Lumi"
              >
                <div
                  className={`h-full rounded-full ${
                    share >= 0.9 ? "bg-red" : "bg-ink"
                  }`}
                  style={{ width: `${Math.min(100, share * 100)}%` }}
                />
              </div>
            </Section>
          )}

          {isPro && listened.data && (
            <Section title="This week's listening">
              <p className="tnum text-body text-pencil">
                {minutes(listened.data.used)} of {minutes(listened.data.limit)}{" "}
                listened this week.{" "}
                {startsAgain(listened.data.resetsAt) ||
                  "It starts again every Monday."}
              </p>
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-wash"
                role="progressbar"
                aria-label="Listening time used this week"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(
                  Math.min(1, listened.data.used / listened.data.limit) * 100
                )}
              >
                <div
                  className="h-full rounded-full bg-ink"
                  style={{
                    width: `${Math.min(1, listened.data.used / listened.data.limit) * 100}%`,
                  }}
                />
              </div>
            </Section>
          )}

          {storage && (
            // What their files weigh together, out of what they may keep.
            // Not drawn until the files have been read.
            <Section title="Storage">
              <p className="tnum text-body text-pencil">
                {storageSummary(storage.used)}
              </p>
              <div
                className="mt-3 h-2 overflow-hidden rounded-full bg-wash"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.round(stored * 100))}
                aria-label="Storage used"
              >
                <div
                  className={`h-full rounded-full ${
                    stored >= 0.9 ? "bg-red" : "bg-ink"
                  }`}
                  style={{ width: `${Math.min(100, stored * 100)}%` }}
                />
              </div>
            </Section>
          )}

          {deletionOn !== undefined && (
            <Section title="Delete account">
              <p className="text-body text-pencil">
                {deletionOn
                  ? "This removes your classes, files, cards, tests and chats for good."
                  : "To delete your account, write to support and we'll take care of it."}
              </p>
              <div className="mt-4">
                {deletionOn ? (
                  <Button
                    variant="quiet"
                    className="text-red hover:bg-red-wash active:bg-red-wash"
                    onClick={() => setConfirming(true)}
                  >
                    Delete my account
                  </Button>
                ) : (
                  <Button variant="soft" to="/support">
                    Contact support
                  </Button>
                )}
              </div>
            </Section>
          )}
        </>
      )}

      <LegalLinks />

      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        onConfirm={deleteAccount}
        busy={deleting}
        title="Delete your account?"
        message="Every class, file, card, test and chat will be removed. This can't be undone."
        confirmLabel="Delete everything"
        danger
      />
    </div>
  );
}
