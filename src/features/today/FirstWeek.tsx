import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Check } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@shared/lib/supabaseClient";
import { useAuth } from "@data/auth";
import { useQuizzes, useSrs } from "@data/queries";
import { Button } from "@ui/Button";
import { guideIsDue } from "./firstWeekDue";

/** Kept with the account once the guide is finished or put away, so it is
 *  gone on every device, and in this browser so it is gone at once. */
const KEPT = "lumi_guide";
const localKey = (userId: string) => `lumi:guide:${userId}`;

interface Step {
  id: string;
  title: string;
  about: string;
  to: string;
  done: boolean;
}

/**
 * The first week. Once a new account has its first cards, Today says in
 * three lines what the app is for: review, test yourself, ask. Each line
 * leads to the thing and is ticked when it has been done, from what the
 * account really holds (a reviewed card, a finished test, a saved chat), so
 * it is right on a second device too. It goes away for good when all three
 * are done, when it is put away, or when the week is over.
 *
 * Not a tour: nothing is pointed at and nothing has to be clicked through.
 */
export function FirstWeek({ firstClassId }: { firstClassId: string | null }) {
  const { user, userId, demo } = useAuth();
  const [putAway, setPutAway] = useState(() => {
    try {
      return !!userId && localStorage.getItem(localKey(userId)) === "done";
    } catch {
      return false;
    }
  });
  const due =
    !demo &&
    !!userId &&
    !putAway &&
    guideIsDue(user?.created_at, user?.user_metadata?.[KEPT], Date.now());

  const srs = useSrs();
  const quizzes = useQuizzes();
  const asked = useQuery({
    queryKey: ["asked", userId],
    enabled: due,
    staleTime: 60_000,
    queryFn: async (): Promise<boolean> => {
      const { count, error } = await supabase
        .from("conversations")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId!);
      if (error) throw error;
      return (count ?? 0) > 0;
    },
  });

  const known =
    srs.data !== undefined &&
    quizzes.data !== undefined &&
    asked.data !== undefined;
  const steps: Step[] = [
    {
      id: "review",
      title: "Review your cards",
      about:
        "A few minutes a day. Each card comes back right before you'd forget it.",
      to: "/review",
      done: (srs.data?.length ?? 0) > 0,
    },
    {
      id: "test",
      title: "Take a practice test",
      about: "Questions written from your own material, marked as you go.",
      to: firstClassId ? `/library/${firstClassId}?tab=tests` : "/library",
      done: (quizzes.data?.length ?? 0) > 0,
    },
    {
      id: "ask",
      title: "Ask Lumi a question",
      about: "It answers from your notes and says where the answer came from.",
      to: "/ask",
      done: asked.data === true,
    },
  ];
  const finished = known && steps.every((step) => step.done);

  const keep = () => {
    if (!userId) return;
    try {
      localStorage.setItem(localKey(userId), "done");
    } catch {
      /* It is still kept with the account. */
    }
    void supabase.auth.updateUser({ data: { [KEPT]: "done" } });
  };

  // All three done: there is nothing left to say, on any device.
  useEffect(() => {
    if (due && finished) keep();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [due, finished]);

  if (!due || !known || finished) return null;

  return (
    <section className="mt-14" aria-label="Your first week">
      <div className="flex items-center justify-between">
        <h2 className="text-title font-bold">Your first week</h2>
        <Button
          variant="quiet"
          size="sm"
          onClick={() => {
            keep();
            setPutAway(true);
          }}
        >
          Hide this
        </Button>
      </div>
      <ol className="mt-2 flex flex-col">
        {steps.map((step) => (
          <li key={step.id}>
            <Link
              to={step.to}
              className="-mx-3 flex items-start gap-3 rounded-control px-3 py-3 transition-colors duration-100 hover:bg-wash active:bg-wash"
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full ${
                  step.done
                    ? "bg-marker text-on-marker"
                    : "shadow-[inset_0_0_0_2px_var(--color-rule)]"
                }`}
              >
                {step.done && <Check size={14} weight="bold" />}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span
                  className={`text-lead font-semibold ${
                    step.done ? "text-pencil" : "text-ink"
                  }`}
                >
                  {step.title}
                  {step.done && <span className="sr-only"> (done)</span>}
                </span>
                <span className="text-body text-pencil">{step.about}</span>
              </span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
