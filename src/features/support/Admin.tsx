import { SearchField } from "@ui/SearchField";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { DotsThree, DownloadSimple } from "@phosphor-icons/react";
import { supabase } from "@shared/lib/supabaseClient";
import type { Json } from "@shared/lib/database.types";
import {
  adminSetTicketStatus,
  type SupportTicket,
  type TicketStatus,
} from "@shared/services/supportService";
import { usePageMeta } from "@shared/hooks/usePageMeta";
import { oneOf, useUrlChoice, useUrlState } from "@shared/hooks/useUrlState";
import { useAuth } from "@data/auth";
import {
  MAX_STORAGE_BYTES,
  MAX_STORAGE_LABEL,
  PROJECT_STORAGE_BYTES,
  PROJECT_STORAGE_LABEL,
  sizeLabel,
  usedLabel,
} from "@data/plan";
import { useAppSettings } from "@data/queries";
import {
  SETTINGS_KEY,
  adminQuery,
  storeSettings,
  type AppSettings,
} from "@data/settings";
import {
  ADMIN_PEOPLE,
  ADMIN_TICKETS,
  adminAskedQuery,
  adminPeopleQuery,
  adminTicketsQuery,
  type AskedCounts,
  type People as PeopleData,
  type Person,
} from "./data";
import { Button, IconButton } from "@ui/Button";
import { Choice } from "@ui/Choice";
import { ConfirmDialog } from "@ui/Dialog";
import { Textarea } from "@ui/Field";
import { Menu, MenuItem } from "@ui/Menu";
import { Select } from "@ui/Select";
import { PageSpinner } from "@ui/PageSpinner";
import { Switch } from "@ui/Switch";
import { Tabs } from "@ui/Tabs";
import { useMediaQuery } from "@ui/overlay";
import { toast } from "@ui/Toast";
import {
  count,
  fileSize,
  fullDate,
  plural,
  shortDate,
} from "@features/shared/format";

const SECTIONS = ["overview", "people", "messages", "controls"] as const;
const DAY = 86_400_000;
const PER_PAGE = 20;

/* ── Overview ────────────────────────────────────────────────────────────── */

function Bar({ share, warn = false }: { share: number; warn?: boolean }) {
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-wash">
      <div
        className={`h-full rounded-full ${warn ? "bg-red" : "bg-ink"}`}
        style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }}
      />
    </div>
  );
}

function Overview({
  people,
  detailed,
  asked,
}: {
  people: Person[];
  detailed: boolean;
  /** How often Lumi has been asked. "unread" when the count could not be
   *  had, which is not the same as none. */
  asked: AskedCounts | "reading" | "unread";
}) {
  const now = Date.now();
  const total = people.length;
  const joinedWithin = (days: number) =>
    people.filter((p) => now - Date.parse(p.joined) < days * DAY).length;

  // Each step is the people who got at least that far, so every step is a
  // subset of the one before it. Cards can be made without uploading anything,
  // which is why "added material" is a step only while that is all the data
  // there is (before migration 32); after it, it is reported on its own line.
  const withClass = people.filter((p) => p.classes > 0);
  const withFiles = withClass.filter((p) => p.files > 0);
  const withCards = withClass.filter((p) => (p.decks ?? 0) > 0);
  const reviewed = withCards.filter((p) => (p.reviewed ?? 0) > 0);
  const cameBack = reviewed.filter(
    (p) => p.lastActive && Date.parse(p.lastActive) - Date.parse(p.joined) > DAY
  );
  const steps = detailed
    ? [
        { label: "Signed up", did: "signed up", count: total },
        {
          label: "Created a class",
          did: "created a class",
          count: withClass.length,
        },
        { label: "Have cards", did: "made cards", count: withCards.length },
        {
          label: "Reviewed a card",
          did: "reviewed a card",
          count: reviewed.length,
        },
        {
          label: "Came back another day",
          did: "came back another day",
          count: cameBack.length,
        },
      ]
    : [
        { label: "Signed up", did: "signed up", count: total },
        {
          label: "Created a class",
          did: "created a class",
          count: withClass.length,
        },
        {
          label: "Added material",
          did: "added material",
          count: withFiles.length,
        },
      ];
  let worst = 1;
  for (let i = 2; i < steps.length; i++) {
    const lost = steps[i - 1]!.count - steps[i]!.count;
    if (lost > steps[worst - 1]!.count - steps[worst]!.count) worst = i;
  }
  const lostAtWorst = steps[worst - 1]!.count - steps[worst]!.count;

  const activeWithin = (days: number) =>
    people.filter(
      (p) => p.lastActive && now - Date.parse(p.lastActive) < days * DAY
    ).length;

  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const days = Array.from({ length: 30 }, (_, i) => {
    const from = start.getTime() - (29 - i) * DAY;
    return people.filter((p) => {
      const t = Date.parse(p.joined);
      return t >= from && t < from + DAY;
    }).length;
  });
  const maxDay = Math.max(1, ...days);

  // What everyone's files weigh together, beside what the storage plan
  // holds for the whole project. It is the one figure that can stop the app
  // for everybody, and it was only to be had by adding up the People table.
  const stored = people.reduce((sum, p) => sum + p.storage, 0);
  const keeping = people.filter((p) => p.storage > 0);
  const most = Math.max(0, ...keeping.map((p) => p.storage));
  const overLimit = keeping.filter((p) => p.storage > MAX_STORAGE_BYTES).length;

  const regions = Object.entries(
    people.reduce<Record<string, number>>((acc, p) => {
      acc[p.region] = (acc[p.region] ?? 0) + 1;
      return acc;
    }, {})
  ).sort((a, b) => b[1] - a[1]);

  return (
    <div className="flex flex-col gap-12">
      <section>
        <h2 className="tnum text-title font-bold">
          {total} {plural(total, "person has", "people have")} signed up
        </h2>
        <p className="tnum mt-1 text-body text-pencil">
          {joinedWithin(7)} in the last 7 days, {joinedWithin(30)} in the last
          30.
        </p>
      </section>

      <section>
        <h2 className="text-title font-bold">Where people stop</h2>
        <p className="mt-1 text-body text-pencil">
          {total === 0
            ? "No sign-ups."
            : lostAtWorst > 0
              ? `The biggest drop: ${lostAtWorst} ${plural(lostAtWorst, "person", "people")} ${
                  steps[worst - 1]!.did
                } but never ${steps[worst]!.did}.`
              : "Nobody has dropped off between these steps."}
        </p>
        <ol className="mt-5 flex flex-col gap-4">
          {steps.map((s) => (
            <li key={s.label}>
              <div className="tnum mb-1.5 flex items-baseline justify-between text-body">
                <span className="text-ink">{s.label}</span>
                <span className="text-pencil">
                  {s.count}
                  {total > 0 ? `, ${Math.round((s.count / total) * 100)}%` : ""}
                </span>
              </div>
              <Bar share={total ? s.count / total : 0} />
            </li>
          ))}
        </ol>
        {detailed ? (
          withClass.length > 0 && (
            <p className="tnum mt-4 text-caption text-pencil">
              {withFiles.length} of the {withClass.length}{" "}
              {plural(withClass.length, "person", "people")} with a class added
              their own material.
            </p>
          )
        ) : (
          <p className="mt-4 text-caption text-pencil">
            Run migrations 31 and 32 to see the rest: who has cards, who has
            reviewed, and who came back.
          </p>
        )}
      </section>

      <section aria-label="Times Lumi was asked">
        {typeof asked === "string" ? (
          <>
            <h2 className="text-title font-bold">Times Lumi was asked</h2>
            <p className="mt-1 text-body text-pencil">
              {asked === "reading"
                ? "Counting."
                : "The count couldn't be read just now."}
            </p>
          </>
        ) : (
          <>
            <h2 className="tnum text-title font-bold">
              Lumi was asked {count(asked.total)}{" "}
              {plural(asked.total, "time", "times")}
            </h2>
            <p className="tnum mt-1 text-body text-pencil">
              {asked.total === 0
                ? "Nothing has been counted."
                : `${count(asked.questions)} ${plural(asked.questions, "question", "questions")} in chat, ${count(asked.cards)} ${plural(asked.cards, "set", "sets")} of cards, ${count(asked.tests)} practice ${plural(asked.tests, "test", "tests")} and ${count(asked.marked)} ${plural(asked.marked, "round", "rounds")} of marking.`}
            </p>
            <p className="mt-3 text-caption text-pencil">
              {asked.since
                ? `Counted since ${shortDate(asked.since)}. Anything asked before that day is not in this number.`
                : "Counting starts with the next thing someone asks."}
            </p>
          </>
        )}
      </section>

      {detailed && (
        <section>
          <h2 className="text-title font-bold">Who came back</h2>
          <p className="tnum mt-1 text-body text-pencil">
            {activeWithin(7)} active in the last 7 days, {activeWithin(30)} in
            the last 30.
          </p>
        </section>
      )}

      <section aria-label="Storage">
        <h2 className="tnum text-title font-bold">
          {sizeLabel(stored)} stored
        </h2>
        <p className="tnum mt-1 text-body text-pencil">
          {/* The figure can pass the plan: it is a sum of rows, and the
              storage service does not stop the moment it is full. */}
          {stored > PROJECT_STORAGE_BYTES ? "More than" : "Of"} the{" "}
          {PROJECT_STORAGE_LABEL} the storage plan holds for everyone together.{" "}
          {keeping.length === 0
            ? "Nobody has added a file."
            : `${keeping.length} ${plural(keeping.length, "person keeps", "people keep")} files, and the most one keeps is ${usedLabel(most)}.`}
          {overLimit > 0 &&
            ` ${overLimit} ${plural(overLimit, "is", "are")} over the ${MAX_STORAGE_LABEL} each person may keep.`}
        </p>
        <div className="mt-4">
          <Bar
            share={stored / PROJECT_STORAGE_BYTES}
            warn={stored >= 0.9 * PROJECT_STORAGE_BYTES}
          />
        </div>
        <p className="mt-3 text-caption text-pencil">
          Added up from the files in people's classes. The storage service's own
          figure can be higher: files left behind by deleted accounts still take
          up room there.
        </p>
      </section>

      <section>
        <h2 className="text-title font-bold">Sign-ups, last 30 days</h2>
        <div
          className="mt-4 flex h-24 items-end gap-1"
          role="img"
          aria-label="Sign-ups per day over the last 30 days"
        >
          {days.map((n, i) => (
            <div
              key={i}
              data-tip={`${n} on ${shortDate(start.getTime() - (29 - i) * DAY)}`}
              className={`flex-1 rounded-[3px] ${n ? "bg-ink" : "bg-wash"}`}
              style={{ height: n ? `${Math.max(10, (n / maxDay) * 100)}%` : 4 }}
            />
          ))}
        </div>
      </section>

      {regions.length > 0 && (
        <section>
          <h2 className="text-title font-bold">Where they are</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {regions.map(([region, count]) => (
              <li
                key={region}
                className="tnum flex items-baseline justify-between text-body"
              >
                <span className="text-ink">{region}</span>
                <span className="text-pencil">{count}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/* ── People ──────────────────────────────────────────────────────────────── */

const SORTS: Record<string, (a: Person, b: Person) => number> = {
  newest: (a, b) => Date.parse(b.joined) - Date.parse(a.joined),
  oldest: (a, b) => Date.parse(a.joined) - Date.parse(b.joined),
  name: (a, b) =>
    (a.name || a.email)
      .toLowerCase()
      .localeCompare((b.name || b.email).toLowerCase()),
  files: (a, b) => b.files - a.files,
  storage: (a, b) => b.storage - a.storage,
  active: (a, b) =>
    Date.parse(b.lastActive ?? "1970") - Date.parse(a.lastActive ?? "1970"),
};

function exportCsv(rows: Person[]) {
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    "Name,Email,Region,Admin,Joined,Classes,Files,Storage,Last active",
    ...rows.map((p) =>
      [
        esc(p.name),
        esc(p.email),
        esc(p.region),
        p.isAdmin ? "Yes" : "No",
        esc(fullDate(p.joined)),
        p.classes,
        p.files,
        esc(fileSize(p.storage)),
        esc(p.lastActive ? fullDate(p.lastActive) : ""),
      ].join(",")
    ),
  ];
  const url = URL.createObjectURL(
    new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" })
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `lumi-people-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function People({
  people,
  detailed,
  selfId,
  onToggleAdmin,
  onTogglePro,
  onDelete,
}: {
  people: Person[];
  detailed: boolean;
  selfId: string | null;
  onToggleAdmin: (p: Person) => void;
  onTogglePro: (p: Person) => void;
  onDelete: (p: Person) => void;
}) {
  // What is being looked at lives in the address (see useUrlState), so a
  // refresh comes back to the same people, filtered and sorted the same way,
  // on the same page of the list.
  const { params, set } = useUrlState();
  const regions = useMemo(
    () => [...new Set(people.map((p) => p.region))].sort(),
    [people]
  );
  // The box itself is ordinary state, so typing in it is never held up by
  // the address changing underneath.
  const [search, setSearchText] = useState(() => params.get("q") ?? "");
  const joined = oneOf(params.get("joined"), ["all", "1", "7", "30"], "all");
  const role = oneOf(params.get("role"), ["all", "admin", "member"], "all");
  const region = oneOf(params.get("region"), ["all", ...regions], "all");
  const sort = oneOf(params.get("sort"), Object.keys(SORTS), "newest");
  const page = Math.max(1, Number(params.get("page")) || 1);
  // Any change to what is listed goes back to its first page.
  const filter = (key: string, value: string, base: string) =>
    set({ [key]: value === base ? null : value, page: null });
  const setSearch = (text: string) => {
    setSearchText(text);
    set({ q: text.trim() || null, page: null });
  };
  const narrowed =
    search.trim() !== "" ||
    joined !== "all" ||
    role !== "all" ||
    region !== "all";
  const clearAll = () => {
    setSearchText("");
    set({ q: null, joined: null, role: null, region: null, page: null });
  };
  const setJoined = (v: string) => filter("joined", v, "all");
  const setRole = (v: string) => filter("role", v, "all");
  const setRegion = (v: string) => filter("region", v, "all");
  const setSort = (v: string) => filter("sort", v, "newest");
  const setPage = (n: number) => set({ page: n > 1 ? n : null });

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = Date.now();
    const span =
      joined === "7" ? 7 : joined === "30" ? 30 : joined === "1" ? 1 : 0;
    return people
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.email.toLowerCase().includes(q)
      )
      .filter((p) => !span || now - Date.parse(p.joined) < span * DAY)
      .filter((p) => role === "all" || (role === "admin") === p.isAdmin)
      .filter((p) => region === "all" || p.region === region)
      .sort(SORTS[sort] ?? SORTS.newest);
  }, [people, search, joined, role, region, sort]);

  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const current = Math.min(page, pages);
  const shown = rows.slice((current - 1) * PER_PAGE, current * PER_PAGE);

  // Next and Previous start the new page at its top. Left where it was, the
  // first thing on screen after Next was the foot of the next page. The
  // window is put there, not scrolled there, and in the same frame the new
  // rows are drawn: done at the press, the top of the old page showed for a
  // moment first, because the address changing is drawn a moment later.
  // (Not on a change of filter. The filters are at the top already, and the
  // page should not move under a hand that is on them.)
  const turningTo = useRef<number | null>(null);
  const turnTo = (n: number) => {
    turningTo.current = n;
    setPage(n);
  };
  useLayoutEffect(() => {
    const asked = turningTo.current === current;
    turningTo.current = null;
    if (asked) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [current]);

  return (
    <div>
      {/* The search takes the width of the page, and the filters the line
          under it. Side by side they filled a line and two thirds of the
          next, with a ragged right edge on both. */}
      <SearchField
        value={search}
        onChange={setSearch}
        placeholder="Find by name or email"
        compact
      />
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Select
          label="Joined"
          value={joined}
          onChange={setJoined}
          options={[
            { value: "all", label: "Joined any time" },
            { value: "1", label: "Joined today" },
            { value: "7", label: "Last 7 days" },
            { value: "30", label: "Last 30 days" },
          ]}
        />
        <Select
          label="Role"
          value={role}
          onChange={setRole}
          options={[
            { value: "all", label: "Everyone" },
            { value: "admin", label: "Admins" },
            { value: "member", label: "Members" },
          ]}
        />
        {regions.length > 1 && (
          <Select
            label="Region"
            value={region}
            onChange={setRegion}
            options={[
              { value: "all", label: "All regions" },
              ...regions.map((r) => ({ value: r, label: r })),
            ]}
          />
        )}
        <Select
          label="Sort"
          value={sort}
          onChange={setSort}
          options={[
            { value: "newest", label: "Newest first" },
            { value: "oldest", label: "Oldest first" },
            { value: "name", label: "By name" },
            { value: "files", label: "Most files" },
            { value: "storage", label: "Most storage" },
            ...(detailed
              ? [{ value: "active", label: "Recently active" }]
              : []),
          ]}
        />
        {/* Drawn like the filters it sits beside. As a button of the usual
            kind its heavier letters stood out against their lighter ones,
            and against its own thin icon. */}
        <button
          type="button"
          onClick={() => exportCsv(rows)}
          // At the far end of the line: it acts on the list, where the
          // others beside it narrow or order it.
          className="flex h-10 sm:ml-auto items-center gap-2 rounded-control bg-(--soft) pl-3 pr-3.5 text-field text-ink transition-colors duration-100 hover:bg-rule active:bg-rule pointer-coarse:h-11"
        >
          <DownloadSimple size={16} className="shrink-0 text-pencil" />
          Export CSV
        </button>
      </div>

      {/* Always there, so the table does not move up and down as a search
          or a filter comes and goes. */}
      <p className="tnum mt-4 flex items-center gap-3 text-body text-pencil">
        <span role="status">
          {rows.length === people.length
            ? `${people.length} ${plural(people.length, "person", "people")}`
            : `${rows.length} of ${people.length} match`}
        </span>
        {/* Back to everyone, in one press: the search and the three filters
            are four things to undo by hand. The order they are sorted in is
            not a filter and stays. */}
        {narrowed && (
          <button
            type="button"
            onClick={clearAll}
            className="rounded-control underline-offset-4 hover:text-ink hover:underline"
          >
            Clear
          </button>
        )}
      </p>

      {/* The table scrolls sideways on a narrow screen. (The menu beside
          each person is drawn over the page for that reason: see `floating`
          on Menu.) */}
      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-180 border-collapse text-left text-body [&_td]:whitespace-nowrap [&_th]:whitespace-nowrap">
          <thead>
            <tr className="border-b border-ink text-caption font-semibold text-ink">
              <th className="py-2 pr-4 font-semibold">Person</th>
              <th className="py-2 pr-4 font-semibold">Joined</th>
              <th className="py-2 pr-4 font-semibold">Region</th>
              <th className="py-2 pr-4 text-right font-semibold">Classes</th>
              <th className="py-2 pr-4 text-right font-semibold">Files</th>
              {detailed && (
                <>
                  <th className="py-2 pr-4 font-semibold">Last active</th>
                </>
              )}
              <th className="py-2 pr-4 text-right font-semibold">Storage</th>
              <th className="w-10 py-2" />
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="tnum border-b border-rule align-top">
                <td className="py-3 pr-4">
                  <span className="block font-semibold text-ink">
                    {p.name || p.email.split("@")[0]}
                    {p.isAdmin && (
                      <span className="font-normal text-pencil">, admin</span>
                    )}
                    {p.isPro && (
                      <span className="font-normal text-pencil">, Pro</span>
                    )}
                  </span>
                  <span className="block text-caption text-pencil">
                    {p.email}
                  </span>
                </td>
                <td className="py-3 pr-4 text-pencil">{fullDate(p.joined)}</td>
                <td className="py-3 pr-4 text-pencil">{p.region}</td>
                <td className="py-3 pr-4 text-right">{p.classes}</td>
                <td className="py-3 pr-4 text-right">{p.files}</td>
                {detailed && (
                  <>
                    <td className="py-3 pr-4 text-pencil">
                      {p.lastActive ? fullDate(p.lastActive) : "Never"}
                    </td>
                  </>
                )}
                <td className="py-3 pr-4 text-right text-pencil">
                  {fileSize(p.storage)}
                </td>
                <td className="py-1.5">
                  {
                    <Menu
                      floating
                      trigger={(props) => (
                        <IconButton
                          label={`Options for ${p.email}`}
                          size="sm"
                          {...props}
                        >
                          <DotsThree size={20} weight="bold" />
                        </IconButton>
                      )}
                    >
                      <MenuItem onSelect={() => onTogglePro(p)}>
                        {p.isPro ? "Take off Pro" : "Put on Pro"}
                      </MenuItem>
                      {/* Their own row: the plan only. An admin does not
                          take their own access away or delete themselves
                          from here. */}
                      {p.id !== selfId && (
                        <MenuItem onSelect={() => onToggleAdmin(p)}>
                          {p.isAdmin ? "Remove admin access" : "Make admin"}
                        </MenuItem>
                      )}
                      {p.id !== selfId && (
                        <MenuItem danger onSelect={() => onDelete(p)}>
                          Delete account
                        </MenuItem>
                      )}
                    </Menu>
                  }
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="tnum mt-4 flex items-center justify-between text-body text-pencil">
          {/* Said aloud when it changes: the page that Next brought is at
              the top of the screen, a long way from the button. */}
          <span aria-live="polite">
            Page {current} of {pages}
          </span>
          <div className="flex gap-2">
            <Button
              variant="soft"
              size="sm"
              disabled={current <= 1}
              onClick={() => turnTo(current - 1)}
            >
              Previous
            </Button>
            <Button
              variant="soft"
              size="sm"
              disabled={current >= pages}
              onClick={() => turnTo(current + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Messages ────────────────────────────────────────────────────────────── */

const CATEGORY: Record<string, string> = {
  general: "Question",
  account: "Account",
  bug: "Problem",
  feature: "Idea",
  other: "Other",
};

function Messages({
  tickets,
  onStatus,
}: {
  tickets: SupportTicket[];
  onStatus: (id: string, status: TicketStatus) => void;
}) {
  const [filter, setFilter] = useUrlChoice<"all" | TicketStatus>(
    "show",
    ["open", "in_progress", "resolved", "all"],
    "open"
  );
  const shown = tickets.filter((t) => filter === "all" || t.status === filter);

  return (
    <div>
      <Choice
        label="Show"
        value={filter}
        onChange={setFilter}
        options={[
          { value: "open", label: "New" },
          { value: "in_progress", label: "In progress" },
          { value: "resolved", label: "Resolved" },
          { value: "all", label: "All" },
        ]}
      />
      {shown.length === 0 ? (
        <p className="mt-8 text-body text-pencil">Nothing here.</p>
      ) : (
        <ul className="mt-8 flex flex-col gap-10">
          {shown.map((t) => (
            <li key={t.id}>
              <p className="text-caption text-pencil">
                {CATEGORY[t.category] ?? t.category}, {shortDate(t.created_at)},{" "}
                {t.email ?? "no email"}
              </p>
              <h3 className="mt-1 text-lead font-semibold text-ink">
                {t.subject}
              </h3>
              <p className="mt-2 whitespace-pre-wrap text-body text-ink">
                {t.message}
              </p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {(
                  [
                    ["open", "New"],
                    ["in_progress", "In progress"],
                    ["resolved", "Resolved"],
                  ] as [TicketStatus, string][]
                ).map(([value, label]) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={t.status === value ? "primary" : "soft"}
                    onClick={() => t.status !== value && onStatus(t.id, value)}
                  >
                    {label}
                  </Button>
                ))}
                {t.email && (
                  <a
                    href={`mailto:${t.email}?subject=${encodeURIComponent(`Re: ${t.subject}`)}`}
                    className="inline-flex h-8 items-center rounded-control px-3 text-caption font-semibold text-ink hover:bg-wash active:bg-wash pointer-coarse:h-10"
                  >
                    Reply by email
                  </a>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── Controls ────────────────────────────────────────────────────────────── */

function Setting({
  title,
  children,
  control,
}: {
  title: string;
  children: React.ReactNode;
  control: React.ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-6">
      <div>
        <h3 className="text-lead font-semibold text-ink">{title}</h3>
        <p className="mt-1 text-body text-pencil">{children}</p>
      </div>
      {control}
    </div>
  );
}

/** The settings are already in the cache (the app reads them as it opens),
 *  so this opens with its switches in the right position. It waits only on a
 *  browser that has never read them. */
/** Something this page needs could not be read. Said, with a way to ask
 *  again: two of the three places this is used sat on a spinner for good. */
function Unread({
  what,
  busy,
  onRetry,
}: {
  what: string;
  busy?: boolean;
  onRetry: () => void;
}) {
  return (
    <div className="max-w-xl">
      <p className="text-lead text-pencil">
        {what} Check your connection, then try again.
      </p>
      <div className="mt-5">
        <Button variant="soft" loading={busy} onClick={onRetry}>
          Try again
        </Button>
      </div>
    </div>
  );
}

function Controls() {
  const { data, isError, isFetching, refetch } = useAppSettings();
  if (!data) {
    // With no settings to show there is nothing to switch. A failed read
    // used to leave the spinner turning with "taking longer than usual".
    return isError ? (
      <Unread
        what="Couldn't load the settings."
        busy={isFetching}
        onRetry={() => void refetch()}
      />
    ) : (
      <PageSpinner label="Loading settings" />
    );
  }
  return <ControlsForm initial={data} />;
}

function ControlsForm({ initial }: { initial: AppSettings }) {
  const client = useQueryClient();
  const [maintenance, setMaintenance] = useState(initial.maintenance);
  const [deletion, setDeletion] = useState(initial.deletion);
  const [announcement, setAnnouncement] = useState(initial.announcement);
  const [draft, setDraft] = useState(initial.announcement);
  // Maintenance mode locks everyone out, so switching it on asks first.
  const [confirmingMaintenance, setConfirmingMaintenance] = useState(false);
  // Which of the two buttons is waiting for the database, so that it shows
  // it. They used to sit unchanged until the answer came back.
  const [saving, setSaving] = useState<"announcement" | null>(null);

  // A saved change is put into the shared copy as well, so the rest of the
  // app (Today's note, Settings, the maintenance check) has it at once.
  const share = (change: Partial<AppSettings>) => {
    const current = client.getQueryData<AppSettings>(SETTINGS_KEY) ?? initial;
    const next = { ...current, ...change };
    client.setQueryData(SETTINGS_KEY, next);
    storeSettings(next);
  };

  const save = async (
    key: string,
    value: unknown,
    change: Partial<AppSettings>
  ): Promise<boolean> => {
    const { error } = await supabase.from("app_settings").upsert({
      key,
      value: value as Json,
      updated_at: new Date().toISOString(),
    });
    if (error) toast("Couldn't save that setting. Try again.");
    else share(change);
    return !error;
  };

  const setMaintenanceMode = async (next: boolean) => {
    setMaintenance(next);
    if (!(await save("maintenance_mode", next, { maintenance: next })))
      setMaintenance(!next);
  };

  return (
    <div className="flex flex-col gap-10">
      <p className="text-body text-pencil">
        These apply to everyone using Lumi, as soon as you change them.
      </p>

      <Setting
        title="Maintenance mode"
        control={
          <Switch
            label="Maintenance mode"
            checked={maintenance}
            onChange={(next) => {
              if (next) setConfirmingMaintenance(true);
              else void setMaintenanceMode(false);
            }}
          />
        }
      >
        Everyone except admins sees a "back soon" page instead of the app.
      </Setting>

      <ConfirmDialog
        open={confirmingMaintenance}
        onClose={() => setConfirmingMaintenance(false)}
        onConfirm={() => {
          setConfirmingMaintenance(false);
          void setMaintenanceMode(true);
        }}
        title="Turn on maintenance mode?"
        message="Everyone except admins will be shut out of Lumi, starting now, until you turn this off again."
        confirmLabel="Turn it on"
        danger
      />

      <Setting
        title="Let people delete their own account"
        control={
          <Switch
            label="Let people delete their own account"
            checked={deletion}
            onChange={async (next) => {
              setDeletion(next);
              if (
                !(await save("account_deletion_enabled", next, {
                  deletion: next,
                }))
              )
                setDeletion(!next);
            }}
          />
        }
      >
        When off, Settings points people to support instead.
      </Setting>

      <div>
        <Textarea
          label="Announcement"
          hint="Shown at the top of everyone's Today page until they dismiss it. Leave empty for none."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Practice tests can have up to 30 questions."
          maxLength={400}
        />
        <div className="mt-3">
          <Button
            variant="soft"
            disabled={draft.trim() === announcement}
            loading={saving === "announcement"}
            onClick={async () => {
              const next = draft.trim();
              setSaving("announcement");
              const done = await save("announcement", next, {
                announcement: next,
              });
              setSaving(null);
              if (done) {
                setAnnouncement(next);
                toast(
                  next ? "Announcement published." : "Announcement removed."
                );
              }
            }}
          >
            {draft.trim()
              ? announcement
                ? "Update"
                : "Publish"
              : announcement
                ? "Remove"
                : "Publish"}
          </Button>
        </div>
      </div>
    </div>
  );
}

/* ── The page ────────────────────────────────────────────────────────────── */

export default function Admin() {
  usePageMeta({ title: "Admin - Lumi AI", path: "/admin" });
  const { userId, demo, isAdmin, adminKnown } = useAuth();
  const client = useQueryClient();
  // The same question the app asked as it opened (one copy, shared). Read
  // here only for when it could not be answered at all.
  const access = useQuery(adminQuery(demo ? null : userId));
  // Whether this person is an admin was asked when the app opened (and is
  // remembered from the last visit), so the page does not ask again behind a
  // spinner. The database still refuses every admin request from anyone who
  // is not one.
  const allowed = !demo && !!userId && isAdmin;
  // People and messages are fetched side by side and kept, so the page is
  // on screen at once and a second visit shows them at once too.
  const peopleQuery = useQuery({ ...adminPeopleQuery, enabled: allowed });
  const ticketsQuery = useQuery({ ...adminTicketsQuery, enabled: allowed });
  const askedQuery = useQuery({ ...adminAskedQuery, enabled: allowed });
  const people = peopleQuery.data?.people ?? [];
  const detailed = peopleQuery.data?.detailed ?? false;
  const tickets = ticketsQuery.data ?? [];
  const setPeople = (change: (list: Person[]) => Person[]) =>
    client.setQueryData<PeopleData>(ADMIN_PEOPLE, (data) =>
      data ? { ...data, people: change(data.people) } : data
    );
  const setTickets = (change: (list: SupportTicket[]) => SupportTicket[]) =>
    client.setQueryData<SupportTicket[]>(ADMIN_TICKETS, (list) =>
      list ? change(list) : list
    );

  // Which tab is open is part of the address: refreshing on People used to
  // come back on Overview.
  const [section, setSection] = useUrlChoice("tab", SECTIONS, "overview");
  const [toggling, setToggling] = useState<Person | null>(null);
  const [removing, setRemoving] = useState<Person | null>(null);
  const [busy, setBusy] = useState(false);
  const narrow = useMediaQuery("(max-width: 639px)");

  const setStatus = async (id: string, status: TicketStatus) => {
    const before = tickets;
    setTickets((list) => list.map((t) => (t.id === id ? { ...t, status } : t)));
    const { error } = await adminSetTicketStatus(id, status);
    if (error) {
      setTickets(() => before);
      toast("Couldn't update that message. Try again.");
    }
  };

  const confirmToggle = async () => {
    const person = toggling;
    if (!person) return;
    setBusy(true);
    const next = !person.isAdmin;
    const { data, error } = await supabase.rpc("admin_set_user_admin", {
      target_user_id: person.id,
      make_admin: next,
    });
    setBusy(false);
    setToggling(null);
    if (error || (data as { ok?: boolean } | null)?.ok === false) {
      toast("Couldn't change admin access. Try again.");
      return;
    }
    setPeople((list) =>
      list.map((p) => (p.id === person.id ? { ...p, isAdmin: next } : p))
    );
  };

  // Pro is a switch with nothing to lose either way, so it does not ask
  // first. It is the same column a subscription will set one day.
  const togglePro = async (person: Person) => {
    const next = !person.isPro;
    const { data, error } = await (supabase as any).rpc("admin_set_user_pro", {
      target_user_id: person.id,
      make_pro: next,
    });
    if (error || (data as { ok?: boolean } | null)?.ok === false) {
      toast(
        error?.code === "PGRST202"
          ? "Pro accounts need database script 34 to be run first."
          : "Couldn't change that account's plan. Try again."
      );
      return;
    }
    setPeople((list) =>
      list.map((p) => (p.id === person.id ? { ...p, isPro: next } : p))
    );
    // Their own plan, as this browser holds it, is read again.
    if (person.id === userId) {
      void client.invalidateQueries({ queryKey: ["pro", userId] });
      // And the weekly limit that goes with it: the server keeps a plan for
      // a minute, so it is asked to read it now, and then the readouts ask
      // for the new figure. (The storage figure changed at once and the
      // limit only after a refresh.)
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
        /* the readouts ask again below, and within the minute at the latest */
      }
      window.dispatchEvent(new Event("lumi:usage"));
    }
    toast(
      next
        ? `${person.name || person.email} is on Pro.`
        : `${person.name || person.email} is off Pro.`
    );
  };

  const confirmRemove = async () => {
    const person = removing;
    if (!person) return;
    setBusy(true);
    try {
      // This removes the account and its rows. It cannot remove the files the
      // person uploaded: the access rules show an admin nobody else's files,
      // in the table or in storage. The dialog says so.
      const { data, error } = await supabase.rpc("admin_delete_user", {
        target_user_id: person.id,
      });
      if (error || (data as { ok?: boolean } | null)?.ok === false)
        throw new Error("failed");
      setPeople((list) => list.filter((p) => p.id !== person.id));
      toast(`${person.email} deleted.`);
    } catch {
      toast("Couldn't delete that account. Try again.");
    } finally {
      setBusy(false);
      setRemoving(null);
    }
  };

  if (!adminKnown) {
    if (!access.isError) return <PageSpinner label="Checking access" />;
    // Whether this person is an admin could not be found out. The spinner
    // used to turn for good here.
    return (
      <div className="page-column">
        <h1 className="text-heading font-bold lg:text-display">Admin</h1>
        <div className="mt-8">
          <Unread
            what="Couldn't check your access."
            busy={access.isFetching}
            onRetry={() => void access.refetch()}
          />
        </div>
      </div>
    );
  }

  if (!allowed) {
    return (
      <div className="page-column">
        <h1 className="text-heading font-bold lg:text-display">
          This page is for admins
        </h1>
        <p className="mt-3 text-lead text-pencil">
          Your account doesn't have admin access.
        </p>
        <div className="mt-7">
          <Button to="/today">Go to Today</Button>
        </div>
      </div>
    );
  }

  const open = tickets.filter((t) => t.status === "open").length;

  return (
    <div className="page-column">
      <h1 className="text-heading font-bold lg:text-display">Admin</h1>
      <Tabs
        id="admin"
        className="mt-6"
        value={section}
        onChange={setSection}
        items={[
          { value: "overview", label: "Overview" },
          {
            value: "people",
            label: "People",
            // No count until there is one: "0" for a moment would be wrong.
            count: narrow || !peopleQuery.data ? undefined : people.length,
          },
          {
            value: "messages",
            label: "Messages",
            // On a phone only a waiting message earns the space. And no
            // count until the messages have been read: "0" for messages
            // that could not be read is a wrong answer, not an unknown one.
            count:
              !ticketsQuery.data || (narrow && open === 0) ? undefined : open,
          },
          { value: "controls", label: "Controls" },
        ]}
      />

      <div className="mt-8">
        {section === "controls" ? (
          <Controls />
        ) : (section === "messages" ? ticketsQuery : peopleQuery).isError ? (
          <Unread
            what="Couldn't load the admin data."
            onRetry={() => {
              void peopleQuery.refetch();
              void ticketsQuery.refetch();
            }}
          />
        ) : (section === "messages" ? ticketsQuery : peopleQuery).isPending ? (
          // Only the part that is still on its way waits. The page, its tabs
          // and the Controls tab are already usable.
          <PageSpinner
            label={
              section === "messages" ? "Loading messages" : "Loading people"
            }
          />
        ) : (
          <>
            {section === "overview" && (
              <Overview
                people={people}
                detailed={detailed}
                asked={
                  askedQuery.data ?? (askedQuery.isError ? "unread" : "reading")
                }
              />
            )}
            {section === "people" && (
              <People
                people={people}
                detailed={detailed}
                selfId={userId}
                onToggleAdmin={setToggling}
                onTogglePro={togglePro}
                onDelete={setRemoving}
              />
            )}
            {section === "messages" && (
              <Messages tickets={tickets} onStatus={setStatus} />
            )}
          </>
        )}
      </div>

      <ConfirmDialog
        open={toggling !== null}
        onClose={() => setToggling(null)}
        onConfirm={confirmToggle}
        busy={busy}
        title={
          toggling?.isAdmin
            ? "Remove admin access?"
            : "Make this person an admin?"
        }
        message={
          toggling?.isAdmin
            ? `${toggling.email} will lose access to this page.`
            : `${toggling?.email} will be able to see everyone's account details, delete accounts and change these controls.`
        }
        confirmLabel={toggling?.isAdmin ? "Remove access" : "Make admin"}
      />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={confirmRemove}
        busy={busy}
        title="Delete this account?"
        message={`${removing?.email} ${
          (removing?.classes ?? 0) > 0
            ? `and everything in it (${removing?.classes} ${plural(
                removing?.classes ?? 0,
                "class",
                "classes"
              )}, with their cards, tests and chats) will be removed for good.`
            : "will be removed for good. The account has no classes in it."
        }${
          (removing?.files ?? 0) > 0
            ? ` The ${removing?.files} ${plural(
                removing?.files ?? 0,
                "file",
                "files"
              )} this person uploaded will stay in Supabase storage: only the owner of a file can remove it through the app. Delete those from the Supabase dashboard.`
            : ""
        }`}
        confirmLabel="Delete account"
        danger
      />
    </div>
  );
}
