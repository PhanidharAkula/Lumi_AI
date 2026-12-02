import { Link, useNavigate } from "react-router-dom";
import { Check, Minus, X } from "@phosphor-icons/react";
import { useBack } from "@app/origin";
import {
  chooseTheme,
  showBrowserTheme,
  themeForAccount,
  type KeptTheme,
} from "@app/theme";
import { announcePro } from "@app/shell/proStarted";
import { Wordmark } from "@ui/Wordmark";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { supabase } from "@shared/lib/supabaseClient";
import { useAuth } from "@data/auth";
import { ORDINARY_ANSWER, WEEKLY } from "@data/modes";
import {
  MAX_STORAGE_BYTES,
  MAX_STORAGE_LABEL,
  PLAN,
  PRO_STORAGE_BYTES,
  PRO_STORAGE_LABEL,
  usedLabel,
} from "@data/plan";
import { useStorage } from "@data/queries";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { Button, IconButton } from "@ui/Button";
import { ConfirmDialog } from "@ui/Dialog";
import { Highlight } from "@ui/Highlight";
import { PageSpinner } from "@ui/PageSpinner";
import { toast } from "@ui/Toast";
import { count } from "@features/shared/format";
import NotFound from "@features/marketing/NotFound";

/**
 * A stand-in until the owner sets the price. It is on this page and nowhere
 * else, and this page is seen by admins only.
 */
const PRO_PRICE = "$8";
/** Minutes a Pro account may listen in a week (LISTEN_WEEK_SEC on the
 *  server, in seconds). */
const LISTEN_MINUTES = 10;

const perWeek = (tokens: number) => count(tokens / ORDINARY_ANSWER);

/**
 * The difference, drawn. One line a plan, and the length of its stroke is
 * the amount: the same idea as everywhere else in the app, where the length
 * of a highlight is how much is remembered. `free` and `pro` are what is
 * written on the stroke; `share` is how long the free one is beside Pro's.
 */
const MEASURES: {
  what: string;
  free: string | null;
  pro: string;
  share: number;
}[] = [
  {
    what: "Questions, cards and practice tests",
    free: `${count(WEEKLY.free)} tokens a week, about ${perWeek(WEEKLY.free)} answers`,
    pro: `${count(WEEKLY.pro)} tokens a week, about ${perWeek(WEEKLY.pro)} answers`,
    share: WEEKLY.free / WEEKLY.pro,
  },
  {
    what: "Room for your files",
    free: MAX_STORAGE_LABEL,
    pro: PRO_STORAGE_LABEL,
    share: PLAN.storageBytes / PRO_STORAGE_BYTES,
  },
  {
    what: "Take more care",
    free: null,
    pro: "More careful answers to hard questions",
    share: 0,
  },
  {
    what: "Listen",
    free: null,
    pro: `Answers read aloud, ${LISTEN_MINUTES} minutes a week`,
    share: 0,
  },
  {
    what: "Themes",
    free: "Light and dark",
    pro: "Light and dark, plus four more",
    share: 0.4,
  },
];

/**
 * Free beside Pro, as it will be offered once there is something to buy.
 * It stands on its own, without the app's navigation, like the screens for
 * a review and a test: one thing to read, and a way back.
 * For now it is a page to look at: only admins reach it, and "Get Pro" says
 * that subscriptions are not open. Everything on it is read from the same
 * figures the app enforces, so the page cannot promise what the plans do
 * not give.
 */
export default function Plans() {
  usePageMeta({ title: "Plans - Lumi AI", path: "/pro" });
  const { isAdmin, adminKnown, isPro, userId, user } = useAuth();
  const { go: close } = useBack("/today");
  const navigate = useNavigate();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // The strokes are drawn once, a moment after the page is up: one movement
  // for the whole page, top to bottom.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setDrawn(true), 80);
    return () => window.clearTimeout(t);
  }, []);
  const storage = useStorage();

  // The plan as this browser holds it, and the weekly limit that goes with
  // it, read again now (the server keeps a plan for a minute otherwise).
  const planChanged = async () => {
    await client.invalidateQueries({ queryKey: ["pro", userId] });
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      await fetch("/api/usage?fresh=1", {
        headers: session?.access_token
          ? { Authorization: `Bearer ${session.access_token}` }
          : {},
      });
    } catch {
      /* the readouts catch up within the minute */
    }
    window.dispatchEvent(new Event("lumi:usage"));
  };

  // Getting on Pro. There is nothing to pay with yet, so this is the admin's
  // own switch, and the database refuses it from anyone who is not one.
  const getPro = async () => {
    if (!userId || busy) return;
    setBusy(true);
    const { data, error } = await (supabase as any).rpc("admin_set_user_pro", {
      target_user_id: userId,
      make_pro: true,
    });
    setBusy(false);
    if (error || data?.ok === false) {
      toast("Couldn't put you on Pro. Try again.");
      return;
    }
    // Straight to Today, with the plan caught up behind it: waiting for
    // that first left this page on screen for a moment after the answer.
    // The Pro theme the account kept from before, if it has one, comes on
    // with the plan and not a second later, when the plan has been read
    // again (see the theme effect in data/auth.tsx, which then agrees).
    const theirs = themeForAccount(user?.user_metadata as KeptTheme, true);
    if (theirs) chooseTheme(theirs);
    navigate("/today");
    void planChanged();
    toast("You're on Pro.");
    // Once Today is on screen, the moment is marked (see ProWelcome).
    window.setTimeout(announcePro, 350);
  };

  // Leaving Pro is the person's own to do. Getting back takes an admin, for
  // as long as there are no subscriptions, and the question says so.
  const leavePro = async () => {
    if (!userId) return;
    setBusy(true);
    let { data, error } = await (supabase as any).rpc("leave_pro");
    // Before script 35 is run, an admin's own switch does the same.
    if (error?.code === "PGRST202" && isAdmin) {
      ({ data, error } = await (supabase as any).rpc("admin_set_user_pro", {
        target_user_id: userId,
        make_pro: false,
      }));
    }
    setBusy(false);
    setLeaving(false);
    if (error || data?.ok === false) {
      toast("Couldn't change your plan. Try again.");
      return;
    }
    // Back to this browser's own light or dark with the plan. Left to the
    // plan being read again, Today opened in the Pro theme and changed a
    // second later: from a dark browser, a light page for a moment.
    showBrowserTheme();
    navigate("/today");
    void planChanged();
    toast("You're back on Free.");
  };

  if (!adminKnown) return <PageSpinner label="Checking access" />;
  // For admins, and for anyone on Pro (to see their plan and leave it).
  if (!isAdmin && !isPro) return <NotFound />;

  return (
    // One screen, nothing to scroll, on a laptop or larger: the plan on the
    // left, what it changes on the right. On a phone the two stack and the
    // page scrolls, as any page there does.
    <div className="safe-x mx-auto flex min-h-dvh w-full max-w-290 flex-col lg:h-dvh lg:overflow-hidden">
      <header className="flex h-14 shrink-0 items-center justify-between px-5 lg:mt-6 lg:h-11 lg:px-12">
        <Link to="/today" aria-label="Lumi AI, go to Today">
          <Wordmark />
        </Link>
        <IconButton label="Close" onClick={close}>
          <X size={20} />
        </IconButton>
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="flex min-h-0 flex-1 flex-col px-5 pb-12 pt-8 outline-none lg:overflow-y-auto lg:px-12 lg:pb-6 lg:pt-2"
      >
        <div className="lg:my-auto">
          {/* The one loud line on the page: the plan's name under the
              marker. */}
          <h1 className="text-[2.5rem] font-bold leading-[1.05] tracking-tight sm:text-[3.5rem] xl:text-[4rem]">
            Study more, with <Highlight duration={900}>Pro</Highlight>
          </h1>
          <p className="mt-3 max-w-2xl text-lead text-pencil">
            Five times the questions, five times the room, and Lumi at its most
            careful, out loud.
          </p>

          {/* Free beside Pro: the same rows on both, so they can be read
              across. Pro is a sheet of the marker's own colour. */}
          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <section
              aria-label="Free"
              className={`flex flex-col rounded-sheet bg-wash p-6 transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none sm:p-8 ${
                drawn ? "opacity-100" : "translate-y-2 opacity-0"
              }`}
            >
              <div className="flex min-h-18 items-end justify-between gap-4">
                <div>
                  <h2 className="text-lead font-bold">Free</h2>
                  <p className="tnum mt-1 flex items-baseline gap-2">
                    <span className="text-[3rem] font-bold leading-none">
                      $0
                    </span>
                  </p>
                </div>
                {isPro ? (
                  <Button
                    variant="soft"
                    loading={busy}
                    onClick={() => setLeaving(true)}
                  >
                    Go back to Free
                  </Button>
                ) : (
                  <p className="pb-1 text-body font-semibold text-pencil">
                    Your plan
                  </p>
                )}
              </div>
              <ul className="mt-4 flex flex-col">
                {MEASURES.map((m, i) => (
                  <li
                    key={m.what}
                    // Row for row with the card beside it.
                    className={`flex min-h-13 flex-col justify-center border-t border-rule py-2 transition-opacity duration-500 motion-reduce:transition-none ${
                      drawn ? "opacity-100" : "opacity-0"
                    }`}
                    style={{ transitionDelay: `${250 + i * 110}ms` }}
                  >
                    <p className="text-caption text-pencil">{m.what}</p>
                    {m.free === null ? (
                      <p className="flex items-center gap-2 text-body text-faint">
                        <Minus size={16} className="shrink-0" />
                        Not included
                      </p>
                    ) : (
                      <p className="flex items-center gap-2 text-body text-ink">
                        <Check size={16} weight="bold" className="shrink-0" />
                        {m.free}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </section>

            <section
              aria-label="Pro"
              className={`flex origin-bottom flex-col rounded-sheet bg-marker p-6 text-on-marker transition-[opacity,transform] duration-500 ease-out motion-reduce:transition-none sm:p-8 ${
                drawn ? "opacity-100" : "translate-y-2 opacity-0"
              }`}
            >
              <div className="flex min-h-18 items-end justify-between gap-4">
                <div>
                  <h2 className="text-lead font-bold">Pro</h2>
                  <p className="tnum mt-1 flex items-baseline gap-2">
                    <span className="text-[3rem] font-bold leading-none">
                      {PRO_PRICE}
                    </span>
                    <span className="text-body">a month</span>
                  </p>
                </div>
                {isPro ? (
                  <p className="pb-1 text-body font-semibold">Your plan</p>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void getPro()}
                    className="h-10 rounded-control bg-on-marker px-4 text-body font-semibold text-white pointer-coarse:h-11 transition-transform duration-100 hover:scale-[1.03] active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none"
                  >
                    {busy ? "One moment" : "Get Pro"}
                  </button>
                )}
              </div>
              <ul className="mt-4 flex flex-col">
                {MEASURES.map((m, i) => (
                  <li
                    key={m.what}
                    className={`flex min-h-13 flex-col justify-center border-t border-on-marker/15 py-2 transition-opacity duration-500 motion-reduce:transition-none ${
                      drawn ? "opacity-100" : "opacity-0"
                    }`}
                    style={{ transitionDelay: `${250 + i * 110}ms` }}
                  >
                    <p className="text-caption opacity-70">{m.what}</p>
                    <p className="flex items-center gap-2 text-body font-semibold">
                      <Check size={16} weight="bold" className="shrink-0" />
                      {m.pro}
                    </p>
                  </li>
                ))}
              </ul>
            </section>
          </div>

          <p className="mt-4 text-caption text-pencil">
            Both plans start the week again on Monday. You can go back to Free
            at any time.
          </p>
        </div>
      </main>
      <ConfirmDialog
        open={leaving}
        onClose={() => setLeaving(false)}
        onConfirm={leavePro}
        busy={busy}
        title="Go back to Free?"
        message={`Take more care and Listen switch off, and your weekly limit and storage go back to the free plan's.${
          storage && storage.used > MAX_STORAGE_BYTES
            ? ` You're keeping ${usedLabel(storage.used)}, more than the free plan's ${MAX_STORAGE_LABEL}: you'll have 30 days to delete down to it, and after that the newest files over the limit may be removed.`
            : ""
        }`}
        confirmLabel="Go back to Free"
      />
    </div>
  );
}
