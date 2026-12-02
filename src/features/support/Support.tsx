import { LegalLinks } from "@features/shared/LegalLinks";
import { useEffect, useId, useState, type FormEvent } from "react";
import { CaretDown } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import {
  createTicket,
  emailToSupport,
  type SupportTicket,
} from "@shared/services/supportService";
import { useAuth } from "@data/auth";
import { myTicketsKey, myTicketsQuery } from "./data";
import { Button } from "@ui/Button";
import { Choice } from "@ui/Choice";
import { Input, Textarea } from "@ui/Field";
import { toast } from "@ui/Toast";
import { datesFor } from "@features/shared/format";

type Category = "general" | "bug" | "feature";

const DRAFT_KEY = "lumi:help-draft";

function readDraft(): {
  category?: Category;
  subject?: string;
  message?: string;
} | null {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY) || "null");
  } catch {
    return null;
  }
}

/** Where this browser keeps whether "Your messages" is open. */
const MINE_OPEN = "lumi:help-messages-open";

const STATUS: Record<SupportTicket["status"], string> = {
  open: "Received",
  in_progress: "Being looked at",
  resolved: "Resolved",
};

/** An example in each empty box, one for each kind of message, so the page
 *  shows what a useful one looks like. */
const EXAMPLE = {
  general: {
    subject: "Can I share a class with a friend?",
    message:
      "We're in the same course and I've made cards for the first three chapters. Is there a way to give my friend a copy?",
  },
  bug: {
    subject: "Cards missing after adding a PDF",
    message:
      "I added the Chapter 4 slides as a PDF and asked for 20 cards. It said it was writing them, then the class was still empty.",
  },
  feature: {
    subject: "Printing a class",
    message:
      "Before an exam I like going through paper cards. Being able to print a whole class would help a lot.",
  },
};

export default function Support() {
  usePageMeta({ title: "Help and feedback - Lumi AI", path: "/support" });
  const { demo, userId } = useAuth();
  const client = useQueryClient();
  // A message part-written survives a refresh (kept for this tab only, and
  // cleared once it is sent).
  // Whether "Your messages" is open: open unless this browser was left
  // with it folded.
  const mineId = useId();
  const [showMine, setShowMineState] = useState(() => {
    try {
      return localStorage.getItem(MINE_OPEN) !== "0";
    } catch {
      return true;
    }
  });
  const setShowMine = (open: boolean) => {
    setShowMineState(open);
    try {
      localStorage.setItem(MINE_OPEN, open ? "1" : "0");
    } catch {
      /* storage blocked: it folds for this visit only */
    }
  };
  const [draft] = useState(readDraft);
  const [category, setCategory] = useState<Category>(
    draft?.category ?? "general"
  );
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [message, setMessage] = useState(draft?.message ?? "");
  useEffect(() => {
    try {
      if (subject || message) {
        sessionStorage.setItem(
          DRAFT_KEY,
          JSON.stringify({ category, subject, message })
        );
      } else sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      /* storage blocked: a refresh starts the form empty, as before */
    }
  }, [category, subject, message]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  // Earlier messages come from the shared cache: kept from the last visit,
  // and already on their way when the account menu was opened.
  const earlier = useQuery(myTicketsQuery(demo ? null : userId));
  const tickets = earlier.data ?? [];
  // They could not be read at all. Drawn as "none", someone who had written
  // last week saw no trace of it and no reason why.
  const earlierUnread = earlier.isError && earlier.data === undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !message.trim()) {
      setError("Add a subject and a few words about it.");
      return;
    }
    setSending(true);
    setError(null);
    const { data, error: failed } = await createTicket({
      category,
      subject,
      message,
    });
    setSending(false);
    if (failed || !data) {
      setError("Couldn't send that. Check your connection and try again.");
      return;
    }
    client.setQueryData<SupportTicket[]>(myTicketsKey(userId), (list) => [
      data,
      ...(list ?? []),
    ]);
    // And to the support inbox, where it is answered (not waited for).
    void emailToSupport(data.id);
    setSubject("");
    setMessage("");
    toast("Sent. Thanks for writing in.");
  };

  return (
    <div className="page-column">
      <h1 className="text-heading font-bold lg:text-display">
        Help and feedback
      </h1>
      {/* Two sentences, two lines, the width of the form under them. Held
          to a shorter measure, the first broke after "A person" and left
          half the column empty beside fields that fill it. */}
      <p className="mt-3 text-lead text-pencil">
        <span className="lg:block">
          Something broken, confusing or missing? Write a few lines. A person
          reads every message.
        </span>{" "}
        <span className="lg:block">
          You can also email{" "}
          <a
            href="mailto:support@studywithlumi.com"
            className="text-ink underline decoration-rule decoration-2 underline-offset-3 hover:decoration-ink"
          >
            support@studywithlumi.com
          </a>
          .
        </span>
      </p>

      {demo ? (
        <p className="mt-8 text-body text-ink">
          Sending messages is off in the demo. The email address above always
          works.
        </p>
      ) : (
        <form onSubmit={submit} className="mt-9 flex flex-col gap-5" noValidate>
          <Choice
            label="What is it about"
            value={category}
            onChange={setCategory}
            disabled={sending}
            options={[
              { value: "general", label: "A question" },
              { value: "bug", label: "A problem" },
              { value: "feature", label: "An idea" },
            ]}
          />
          <Input
            label="Subject"
            value={subject}
            onChange={(e) => {
              setSubject(e.target.value);
              setError(null);
            }}
            maxLength={140}
            disabled={sending}
            autoComplete="off"
            placeholder={EXAMPLE[category].subject}
          />
          <Textarea
            label="Message"
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setError(null);
            }}
            className="min-h-36"
            placeholder={EXAMPLE[category].message}
            maxLength={4000}
            disabled={sending}
            hint="If something went wrong, say what you did and what happened instead."
            error={error}
          />
          <div>
            <Button type="submit" loading={sending}>
              Send message
            </Button>
          </div>
        </form>
      )}

      {earlierUnread && (
        <section className="mt-14" aria-label="Your messages">
          <h2 className="text-title font-bold">Your messages</h2>
          <p className="mt-3 text-body text-pencil">
            Couldn't load the messages you've sent before. They are still saved.
          </p>
          <div className="mt-4">
            <Button
              variant="soft"
              size="sm"
              loading={earlier.isFetching}
              onClick={() => void earlier.refetch()}
            >
              Try again
            </Button>
          </div>
        </section>
      )}

      {tickets.length > 0 && (
        <section className="mt-14" aria-label="Your messages">
          <h2 className="text-title font-bold">
            {/* Folds away, and this browser remembers which way it was
                left. Open the first time. */}
            <button
              type="button"
              aria-expanded={showMine}
              aria-controls={mineId}
              onClick={() => setShowMine(!showMine)}
              className="-mx-2 flex items-center gap-2 rounded-control px-2 py-1 hover:bg-wash active:bg-wash"
            >
              Your messages
              <span className="tnum text-lead font-normal text-pencil">
                {tickets.length}
              </span>
              <CaretDown
                size={18}
                weight="bold"
                className={`text-pencil transition-transform duration-150 ${
                  showMine ? "rotate-180" : ""
                }`}
              />
            </button>
          </h2>
          <div id={mineId} hidden={!showMine}>
            {/* One message to a row, between rules: when it was sent above
              the subject, and where it stands in a label of its own on the
              right. */}
            <ul className="mt-4 divide-y divide-rule border-y border-rule">
              {tickets.map((t) => (
                <li
                  key={t.id}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 py-5"
                >
                  <div className="min-w-0">
                    <p className="tnum text-caption text-pencil">
                      Sent{" "}
                      {datesFor(tickets.map((m) => m.created_at))(t.created_at)}
                    </p>
                    <p className="mt-0.5 text-lead font-semibold text-ink wrap-anywhere">
                      {t.subject}
                    </p>
                    <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-body text-pencil wrap-anywhere">
                      {t.message}
                    </p>
                  </div>
                  <span
                    className={`mt-0.5 shrink-0 rounded-full px-2.5 py-1 text-caption font-semibold ${
                      t.status === "resolved"
                        ? "bg-(--soft) text-pencil"
                        : "on-wash bg-wash text-ink"
                    }`}
                  >
                    {STATUS[t.status] ?? t.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <LegalLinks />
    </div>
  );
}
