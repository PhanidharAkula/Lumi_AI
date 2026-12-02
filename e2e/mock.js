// A made-up signed-in person and a database played by the test, for the
// screens that need an account. Nothing real is touched: the session is
// invented, and every request to the database, to storage and to the app's
// own API is answered from here and written down so the tests can check what
// was asked for.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The database address the app under test was built with. The runner builds
 *  the app against a made-up one and says so here; run by hand against the
 *  dev server, it is the one in `.env`. Only the address is read, to know
 *  under which name the app keeps its session. */
function databaseUrl() {
  if (process.env.E2E_SUPABASE_URL) return process.env.E2E_SUPABASE_URL;
  const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
  const env = fs.readFileSync(path.join(root, ".env"), "utf8");
  return /^VITE_SUPABASE_URL=(.*)$/m
    .exec(env)[1]
    .trim()
    .replace(/^["']|["']$/g, "");
}
export const STORAGE_KEY = `sb-${new URL(databaseUrl()).hostname.split(".")[0]}-auth-token`;
export const USER = "00000000-0000-4000-8000-000000000001";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = {
  id: USER,
  aud: "authenticated",
  role: "authenticated",
  email: "admin@example.test",
  user_metadata: { full_name: "Test Admin" },
  app_metadata: {},
  created_at: "2026-01-01T00:00:00Z",
};
export const session = () => ({
  access_token: `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ sub: USER, role: "authenticated", exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`,
  refresh_token: "made-up",
  token_type: "bearer",
  expires_in: 3600,
  expires_at: Math.floor(Date.now() / 1000) + 3600,
  user,
});
const iso = (daysAgo) =>
  new Date(Date.now() - daysAgo * 86400000).toISOString();
const REGIONS = ["United States", "India", "United Kingdom"];
const cors = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "*",
  "access-control-max-age": "3600",
  "access-control-expose-headers": "content-range",
};
const PRIMARY = { app_settings: ["key"], profiles: ["id"] };
export const ANSWER =
  "Osmosis is the movement of water across a membrane, from where there is less dissolved in it to where there is more.\n\n## Why it matters\n\n- It sets the volume of every cell.\n- It is why a red blood cell bursts in pure water and shrinks in strong salt solution.\n\nThe water moves on its own: no energy from the cell is needed, only a difference in concentration. There is more in [OpenStax Biology](https://openstax.org/details/books/biology-2e).";

function seed({
  admin = true,
  pro = false,
  classes = 1,
  cards = true,
  files = false,
  people = 12,
  maintenance = false,
  deletion = false,
  announcement = "",
  conversations = 0,
  aiPaused = false,
  signupsOpen = true,
  blocked = false,
} = {}) {
  return {
    profiles: [{ id: USER, is_admin: admin, is_pro: pro, is_blocked: blocked }],
    app_settings: [
      { key: "account_deletion_enabled", value: deletion },
      { key: "daily_token_limit", value: 200000 },
      { key: "maintenance_mode", value: maintenance },
      { key: "announcement", value: announcement },
      { key: "ai_paused", value: aiPaused },
      { key: "signups_open", value: signupsOpen },
    ],
    classes: Array.from({ length: classes }, (_, i) => ({
      id: `class-${i + 1}`,
      user_id: USER,
      name: i === 0 ? "Cell Biology" : `Class ${i + 1}`,
      description: null,
      created_at: iso(20 - i),
      updated_at: iso(20 - i),
    })),
    files:
      files && classes
        ? [
            {
              id: "file-1",
              class_id: "class-1",
              user_id: USER,
              name: "Lecture 1.txt",
              path: "class-1/lecture-1.txt",
              size: 1200,
              type: "text/plain",
              created_at: iso(9),
            },
          ]
        : [],
    quiz_history: [],
    notes: [],
    study_days: [],
    conversations: Array.from({ length: conversations }, (_, i) => ({
      id: `conv-${i + 1}`,
      user_id: USER,
      class_id: null,
      session_id: `conv-${i + 1}-session`,
      title: `Saved chat ${i + 1}`,
      question: "What is osmosis?",
      answer: ANSWER,
      messages_metadata: JSON.stringify({
        v: 2,
        messages: [
          {
            type: "user",
            content: "What is osmosis?",
            contextFiles: [],
            files: [],
          },
          { type: "assistant", content: ANSWER },
        ],
      }),
      context_classes: [],
      context_files: [],
      created_at: iso(i + 1),
      updated_at: iso(i + 1),
    })),
    flashcard_history:
      classes && cards
        ? [
            {
              id: "deck-1",
              class_id: "class-1",
              user_id: USER,
              num_cards: 3,
              card_style: "standard",
              source_files: [],
              created_at: iso(10),
              cards: [1, 2, 3].map((n) => ({
                id: n,
                front: `Question ${n}?`,
                back: `Answer ${n}.`,
                category: "Membranes",
              })),
            },
          ]
        : [],
    flashcard_srs:
      classes && cards
        ? [
            {
              id: "srs-1",
              deck_id: "deck-1",
              card_index: 0,
              ease: 2.5,
              interval_days: 3,
              repetitions: 2,
              due_at: iso(1),
              last_reviewed_at: iso(4),
            },
          ]
        : [],
    support_tickets: [1, 2].map((n) => ({
      id: `t${n}`,
      user_id: `u${n}`,
      email: `someone${n}@example.test`,
      category: n === 1 ? "bug" : "general",
      subject: `Message ${n}`,
      message: "A few lines about it.",
      status: "open",
      created_at: iso(n),
      updated_at: iso(n),
    })),
    __people: Array.from({ length: people }, (_, i) => ({
      user_id: `u${i}`,
      email: `person${i}@example.test`,
      full_name: `Person ${i}`,
      raw_user_meta_data: {},
      created_at: iso(i * 3),
      region: REGIONS[i % 3],
      is_admin: i === 0,
      classes_count: i % 3,
      files_count: i % 2,
      total_storage: 1000 * i,
    })),
  };
}

/**
 * Answer every database, storage and API request from here.
 * `mock.reset(options)` starts a test with fresh data; `mock.log` is every
 * request made since; `mock.set` changes how the API behaves.
 */
export async function installMock(context, base) {
  const mock = {
    tables: seed(),
    log: [],
    blobs: new Map(),
    behave: {
      delay: 0,
      chat: "ok",
      // What Lumi answers with (the usual answer when null), and how many
      // tokens the reply says the request sent: past 24,000 the app folds
      // the oldest turns into notes.
      answer: null,
      prompt: 900,
      // How long the notes of a folded conversation take to come back.
      notesDelay: 0,
      titleDelay: 0,
      cardsDelay: 0,
      cards: "ok",
      fail: null,
      renewal: "ok",
      usage: { used: 12000, limit: 200000 },
    },
    reset(options = {}) {
      // `kept`: what the account keeps for itself, e.g. { lumi_theme: "sage" }.
      user.user_metadata = { full_name: "Test Admin", ...(options.kept ?? {}) };
      this.tables = seed(options);
      this.log = [];
      this.blobs = new Map();
      this.behave = {
        delay: 0,
        chat: "ok",
        answer: null,
        prompt: 900,
        notesDelay: 0,
        titleDelay: 0,
        cardsDelay: 0,
        cards: "ok",
        fail: null,
        renewal: "ok",
        usage: { used: 12000, limit: 200000 },
        ...(options.behave ?? {}),
      };
    },
    set(change) {
      Object.assign(this.behave, change);
    },
    asked(test) {
      return this.log.filter(test);
    },
  };
  const origin = new URL(base).origin;
  await context.route(
    (url) =>
      url.hostname.endsWith("supabase.co") ||
      (url.origin === origin && url.pathname.startsWith("/api/")),
    async (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (req.method() === "OPTIONS")
        return route.fulfill({ status: 204, headers: cors });
      let body = null;
      try {
        body = req.postDataJSON();
      } catch {
        body = req.postData();
      }
      const entry = {
        at: Date.now(),
        method: req.method(),
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body,
        prefer: req.headers()["prefer"] ?? "",
        // The time zone the app says it is in, on the calls that count
        // against the day's limit.
        zone: req.headers()["x-lumi-zone"] ?? null,
        // Carrying only the app's public key: asked as nobody.
        anon:
          !!req.headers()["apikey"] &&
          req.headers()["authorization"] ===
            `Bearer ${req.headers()["apikey"]}`,
      };
      mock.log.push(entry);
      if (mock.behave.delay) await sleep(mock.behave.delay);
      const json = (data, status = 200) =>
        route.fulfill({
          status,
          contentType: "application/json",
          headers: { ...cors, "content-range": "0-0/*" },
          body: JSON.stringify(data),
        });
      const failing = mock.behave.fail;
      if (failing && failing.test(`${req.method()} ${url.pathname}`))
        return json(
          { message: "made to fail by the test", code: "XX000" },
          500
        );

      /* ── the app's own API ── */
      // The person's day, as the server works it out (api/_day.ts): the
      // date on their own clock and the instant it ends. The test browsers
      // are in this machine's zone, so that is midnight here. A test can
      // bring the end of the day forward (usage.resetsIn, in seconds).
      //
      // The tests expect "It starts again at midnight." That is not so on
      // the one night a year with no midnight in six zones (Santiago,
      // Havana, Beirut, Cairo, the Azores, Asuncion: the clocks go forward
      // at 0:00 and the app, rightly, says "at 1 am"), nor in a run that is
      // going as this machine's own midnight passes.
      const day = () => {
        const u = mock.behave.usage;
        const now = new Date();
        // The limit is weekly: it ends at the next Monday's midnight.
        const midnight = new Date(now);
        midnight.setHours(24, 0, 0, 0);
        while (midnight.getDay() !== 1)
          midnight.setDate(midnight.getDate() + 1);
        const ends =
          typeof u.resetsIn === "number"
            ? new Date(now.getTime() + u.resetsIn * 1000)
            : midnight;
        const two = (n) => String(n).padStart(2, "0");
        return {
          day: `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`,
          resetsAt: (u.resetsAt ? new Date(u.resetsAt) : ends).toISOString(),
          resetsIn: Math.max(1, Math.ceil((ends - now) / 1000)),
        };
      };
      // Stopped by an admin, as the server decides it (stoppedFor).
      const me = () => mock.tables.profiles.find((p) => p.id === USER);
      const setting = (key) =>
        mock.tables.app_settings.find((r) => r.key === key)?.value;
      const stopped = () =>
        me()?.is_blocked && !me()?.is_admin
          ? {
              code: "blocked",
              error:
                "Lumi is turned off for this account. Your classes, cards and tests are all here. Write to support@studywithlumi.com if you think this is a mistake.",
            }
          : setting("ai_paused") === true
            ? {
                code: "ai_paused",
                error:
                  "Lumi's answers, cards and tests are paused. Everything you've made is here, and reviewing works as usual.",
              }
            : null;
      if (url.pathname === "/api/usage") {
        const u = mock.behave.usage;
        return json({
          used: u.used,
          limit: u.limit,
          remaining: Math.max(0, u.limit - u.used),
          blocked: !!me()?.is_blocked && !me()?.is_admin,
          ...day(),
        });
      }
      if (
        (url.pathname === "/api/chat" ||
          (url.pathname === "/api/speak" && req.method() === "POST")) &&
        stopped()
      )
        return json(stopped(), 403);
      if (url.pathname === "/api/speak") {
        const me = mock.tables.profiles.find((p) => p.id === USER);
        if (!me?.is_pro)
          return json(
            {
              code: "pro_only",
              error: "Listening to answers is part of Pro.",
            },
            403
          );
        if (mock.behave.speak === "used")
          return json(
            {
              code: "listen_used",
              error: "You've used this week's listening time.",
              ...day(),
            },
            429
          );
        // Two seconds of silence, as a sound file a browser will play.
        const rate = 8000;
        const samples = rate * 2;
        const wav = Buffer.alloc(44 + samples);
        wav.write("RIFF", 0);
        wav.writeUInt32LE(36 + samples, 4);
        wav.write("WAVEfmt ", 8);
        wav.writeUInt32LE(16, 16);
        wav.writeUInt16LE(1, 20);
        wav.writeUInt16LE(1, 22);
        wav.writeUInt32LE(rate, 24);
        wav.writeUInt32LE(rate, 28);
        wav.writeUInt16LE(1, 32);
        wav.writeUInt16LE(8, 34);
        wav.write("data", 36);
        wav.writeUInt32LE(samples, 40);
        wav.fill(128, 44);
        return route.fulfill({
          status: 200,
          headers: { ...cors, "content-type": "audio/wav" },
          body: wav,
        });
      }
      // A Help message, emailed to the support inbox (api/support.ts).
      if (url.pathname === "/api/support") return json({ sent: true });
      if (url.pathname === "/api/stats" && req.method() === "POST") {
        // What each person cost this week: a figure for every other one.
        if (Array.isArray(body?.use))
          return json({
            use: Object.fromEntries(
              body.use
                .map((id, i) => [id, i % 2 ? 0 : (i + 1) * 1500])
                .filter(([, units]) => units > 0)
            ),
          });
        if (typeof body?.giveBack === "string")
          return json({
            outcome: body.giveBack.endsWith("1") ? "none" : "done",
          });
        return json({ error: "Invalid request body" }, 400);
      }
      if (url.pathname === "/api/stats") {
        return json({
          since: iso(30),
          total: 1284,
          questions: 1010,
          cards: 150,
          tests: 64,
          marked: 60,
          behind: 90,
        });
      }
      if (url.pathname === "/api/chat") {
        const job = body?.job;
        const sse = (text, extra = {}) =>
          route.fulfill({
            status: 200,
            headers: { ...cors, "content-type": "text/event-stream" },
            body:
              text
                .match(/[\s\S]{1,24}/g)
                .map((piece) => `data: ${JSON.stringify({ text: piece })}\n\n`)
                .join("") +
              `data: ${JSON.stringify({ done: { units: 100, day: day().day, prompt: 900, stop: "end_turn", ...extra } })}\n\ndata: [DONE]\n\n`,
          });
        if (job === "title") {
          if (mock.behave.titleDelay) await sleep(mock.behave.titleDelay);
          return json({
            text: "Osmosis, briefly",
            units: 5,
            day: day().day,
            stop: "end_turn",
          });
        }
        if (job === "chat") {
          if (mock.behave.chatDelay) await sleep(mock.behave.chatDelay);
          if (mock.behave.chat === "fail")
            return json(
              {
                error:
                  "Lumi couldn't respond just now. Please try again in a moment.",
              },
              500
            );
          if (mock.behave.chat === "quota") {
            // Refused because the day is used up, and the readout then says
            // so too, as the real one would: the two read the same count.
            mock.behave.usage = {
              ...mock.behave.usage,
              used: mock.behave.usage.limit,
            };
            const { resetsAt, resetsIn } = day();
            return json(
              {
                code: "budget_exhausted",
                error: "You've used this week's limit for Lumi.",
                resetsAt,
                resetsIn,
              },
              429
            );
          }
          // Refused for a reason that passes in a moment (api/chat.ts).
          if (mock.behave.chat === "too fast")
            return json(
              {
                code: "too_fast",
                error:
                  "You're going a little fast for Lumi. Please wait a moment and try again.",
              },
              429
            );
          return sse(mock.behave.answer ?? ANSWER, {
            prompt: mock.behave.prompt ?? 900,
          });
        }
        if (job === "summary") {
          // The notes a long conversation's oldest turns are folded into.
          if (mock.behave.notesDelay) await sleep(mock.behave.notesDelay);
          return json({
            text: "Working on osmosis. Settled: water moves toward more solute.",
            units: 5,
            day: day().day,
            stop: "end_turn",
          });
        }
        if (job === "test") {
          const n = Math.min(Number(body?.count) || 5, 20);
          return sse(
            JSON.stringify({
              questions: Array.from({ length: n }, (_, i) => ({
                type: "multiple-choice",
                question: `Made-up test question ${i + 1}?`,
                options: [
                  `Right answer ${i + 1}`,
                  "A wrong one",
                  "Another wrong one",
                  "A third wrong one",
                ],
                answer: `Right answer ${i + 1}`,
                explanation: `Because of reason ${i + 1}.`,
                points: 1,
              })),
            })
          );
        }
        if (job === "cards" || job === "answer_cards") {
          if (mock.behave.cardsDelay) await sleep(mock.behave.cardsDelay);
          if (mock.behave.cards === "fail")
            return json(
              { error: "Lumi couldn't write the cards just now. Try again." },
              500
            );
          // As the server does (api/_jobs.ts): cards are written from
          // material or from a topic the person named, never from a class
          // name alone.
          if (
            job === "cards" &&
            !String(body?.material ?? "").trim() &&
            !(body?.images ?? []).length &&
            !String(body?.focus ?? "").trim()
          )
            return json(
              {
                error:
                  "Add material to this class, or name a topic, and Lumi can write the cards.",
              },
              400
            );
          // A topic too unclear to write on: an empty list, not a guess.
          if (mock.behave.cards === "empty") return sse('{"cards":[]}');
          const n =
            job === "cards" ? Math.min(Number(body?.count) || 10, 30) : 4;
          return sse(
            JSON.stringify({
              cards: Array.from({ length: n }, (_, i) => ({
                front: `Made-up question ${i + 1} about ${body?.className ?? "it"}?`,
                back: `Made-up answer ${i + 1}.`,
                category: "Basics",
              })),
            })
          );
        }
        return json({ error: "not in this test" }, 404);
      }
      if (url.pathname.startsWith("/api/"))
        return json({ error: "not in this test" }, 404);

      /* ── sign-in ── */
      if (url.pathname.startsWith("/auth/v1/user")) {
        // What an account keeps for itself (its theme): written with PUT,
        // and there the next time the account is read, on any "device".
        if (req.method() === "PUT" && body?.data) {
          for (const [key, value] of Object.entries(body.data)) {
            if (value === null) delete user.user_metadata[key];
            else user.user_metadata[key] = value;
          }
        }
        return json(user);
      }
      if (url.pathname.startsWith("/auth/v1/logout"))
        return route.fulfill({ status: 204, headers: cors });
      if (url.pathname.startsWith("/auth/v1/token")) {
        if (mock.behave.renewal === "unreachable")
          return route.abort("internetdisconnected");
        return json(session());
      }
      if (url.pathname.startsWith("/auth/v1/")) return json({});

      /* ── storage ── */
      if (url.pathname.startsWith("/storage/v1/object/sign/"))
        return json({
          signedURL: `/object/served/${url.pathname.split("/object/sign/")[1]}?token=made-up`,
        });
      if (url.pathname.startsWith("/storage/v1/object/served/")) {
        const key = url.pathname.split("/object/served/")[1];
        return route.fulfill({
          status: 200,
          headers: { ...cors, "content-type": "text/plain" },
          body: mock.blobs.get(key) ?? "Stored text for the test.",
        });
      }
      // A file read with the person's own sign-in, in one request (no
      // signed address first): what the file preview asks for.
      if (
        url.pathname.startsWith("/storage/v1/object/files/") &&
        req.method() === "GET"
      ) {
        const key = url.pathname.split("/storage/v1/object/")[1];
        return route.fulfill({
          status: 200,
          headers: { ...cors, "content-type": "text/plain" },
          body: mock.blobs.get(key) ?? "Stored text for the test.",
        });
      }
      if (
        url.pathname.startsWith("/storage/v1/object/") &&
        req.method() === "POST"
      ) {
        const key = url.pathname.split("/storage/v1/object/")[1];
        mock.blobs.set(key, req.postDataBuffer() ?? Buffer.from(""));
        return json({ Key: key, Id: crypto.randomUUID() });
      }
      if (
        url.pathname.startsWith("/storage/v1/object/") &&
        req.method() === "DELETE"
      )
        return json([]);
      if (url.pathname.startsWith("/storage/v1/")) return json({});

      /* ── database functions ── */
      if (url.pathname.startsWith("/rest/v1/rpc/")) {
        const fn = url.pathname.split("/rpc/")[1];
        if (fn === "admin_get_user_stats") return json(mock.tables.__people);
        if (fn === "leave_pro") {
          const mine = mock.tables.profiles.find((x) => x.id === USER);
          const kept = mock.tables.files
            .filter((f) => f.user_id === USER)
            .reduce((sum, f) => sum + (Number(f.size) || 0), 0);
          if (mine) {
            mine.is_pro = false;
            mine.trim_by =
              kept > 100 * 1024 * 1024
                ? new Date(Date.now() + 30 * 86400000).toISOString()
                : null;
          }
          return json({ ok: true, is_pro: false });
        }
        if (fn === "signups_open")
          return json(
            mock.tables.app_settings.find((r) => r.key === "signups_open")
              ?.value !== false
          );
        if (fn === "admin_get_blocked_users")
          return json(
            mock.tables.__people
              .filter((x) => x.is_blocked)
              .map((x) => ({ user_id: x.user_id }))
          );
        if (fn === "admin_set_user_blocked") {
          const p = mock.tables.__people.find(
            (x) => x.user_id === body?.target_user_id
          );
          if (p?.is_admin && body?.make_blocked)
            return json({ ok: false, error: "admin" });
          if (p) p.is_blocked = !!body?.make_blocked;
          return json({ ok: true, is_blocked: !!body?.make_blocked });
        }
        if (fn === "admin_get_pro_users")
          return json(
            mock.tables.__people
              .filter((x) => x.is_pro)
              .map((x) => ({ user_id: x.user_id }))
          );
        if (fn === "admin_set_user_pro") {
          const p = mock.tables.__people.find(
            (x) => x.user_id === body?.target_user_id
          );
          if (p) p.is_pro = !!body?.make_pro;
          const mine = mock.tables.profiles.find(
            (x) => x.id === body?.target_user_id
          );
          if (mine) mine.is_pro = !!body?.make_pro;
          return json({ ok: true, is_pro: !!body?.make_pro });
        }
        if (fn === "admin_set_user_admin") {
          const p = mock.tables.__people.find(
            (x) => x.user_id === body?.target_user_id
          );
          if (p) p.is_admin = !!body?.make_admin;
          return json({ ok: true });
        }
        if (fn === "admin_delete_user") {
          mock.tables.__people = mock.tables.__people.filter(
            (x) => x.user_id !== body?.target_user_id
          );
          return json({ ok: true });
        }
        if (fn === "user_delete_own_account") return json({ ok: true });
        if (fn === "set_my_region") return json(null);
        return json(
          { code: "PGRST202", message: "Could not find the function" },
          404
        );
      }

      /* ── tables ── */
      // The real database's rule: a request that is not signed in gets no
      // rows, and no error either.
      if (entry.anon)
        return req.method() === "GET" || req.method() === "HEAD"
          ? json([])
          : json({ code: "42501", message: "not signed in" }, 401);
      const name = url.pathname.replace("/rest/v1/", "");
      const table = (mock.tables[name] ??= []);
      const filters = [...url.searchParams.entries()].filter(
        ([k]) =>
          ![
            "select",
            "order",
            "limit",
            "offset",
            "on_conflict",
            "columns",
          ].includes(k)
      );
      const matches = (row) =>
        filters.every(([col, cond]) => {
          if (cond.startsWith("eq.")) return String(row[col]) === cond.slice(3);
          if (cond.startsWith("neq."))
            return String(row[col]) !== cond.slice(4);
          if (cond.startsWith("in."))
            return cond
              .slice(4, -1)
              .split(",")
              .map((v) => v.replace(/^"|"$/g, ""))
              .includes(String(row[col]));
          if (cond.startsWith("is.null")) return row[col] == null;
          if (cond.startsWith("gte.")) return String(row[col]) >= cond.slice(4);
          if (cond.startsWith("lte.")) return String(row[col]) <= cond.slice(4);
          return true;
        });
      const single = (req.headers()["accept"] || "").includes(
        "vnd.pgrst.object"
      );
      const wants = /return=representation/.test(entry.prefer);
      const shape = (rows) =>
        single
          ? rows.length
            ? json(rows[0])
            : json({ code: "PGRST116", message: "no rows" }, 406)
          : json(rows);
      const stamp = new Date().toISOString();
      if (req.method() === "GET" || req.method() === "HEAD") {
        let rows = table.filter(matches).map((r) => ({ ...r }));
        const order = url.searchParams.get("order");
        if (order) {
          const [col, dir] = order.split(",")[0].split(".");
          rows.sort(
            (a, b) =>
              ((a[col] ?? "") < (b[col] ?? "")
                ? -1
                : (a[col] ?? "") > (b[col] ?? "")
                  ? 1
                  : 0) * (dir === "desc" ? -1 : 1)
          );
        }
        const limit = Number(url.searchParams.get("limit"));
        if (limit) rows = rows.slice(0, limit);
        // The one joined read the app makes: a chat with its class's name.
        if (/classes\(name\)/.test(url.searchParams.get("select") ?? ""))
          for (const row of rows) {
            const cls = mock.tables.classes.find((c) => c.id === row.class_id);
            row.classes = cls ? { name: cls.name } : null;
          }
        return shape(rows);
      }
      if (req.method() === "POST") {
        const incoming = Array.isArray(body) ? body : [body];
        const upsert = /resolution=merge-duplicates/.test(entry.prefer);
        const keys = (
          url.searchParams.get("on_conflict")?.split(",") ??
          PRIMARY[name] ?? ["id"]
        ).map((k) => k.trim());
        const out = [];
        for (const row of incoming) {
          const existing = upsert
            ? table.find((x) =>
                keys.every((k) => String(x[k]) === String(row[k]))
              )
            : null;
          if (existing) {
            Object.assign(existing, row, { updated_at: stamp });
            out.push(existing);
          } else {
            const made = {
              ...(PRIMARY[name] ? {} : { id: crypto.randomUUID() }),
              created_at: stamp,
              updated_at: stamp,
              ...(name === "support_tickets" ? { status: "open" } : {}),
              ...row,
            };
            table.push(made);
            out.push(made);
          }
        }
        return wants
          ? shape(out)
          : route.fulfill({ status: 201, headers: cors });
      }
      if (req.method() === "PATCH") {
        const rows = table.filter(matches);
        for (const r of rows) Object.assign(r, body, { updated_at: stamp });
        return wants
          ? shape(rows)
          : route.fulfill({ status: 204, headers: cors });
      }
      if (req.method() === "DELETE") {
        const rows = table.filter(matches);
        mock.tables[name] = table.filter((r) => !rows.includes(r));
        return wants
          ? shape(rows)
          : route.fulfill({ status: 204, headers: cors });
      }
      return json([]);
    }
  );
  await context.addInitScript(
    ([key, value]) => {
      if (!sessionStorage.getItem("__signed_out") && !localStorage.getItem(key))
        localStorage.setItem(key, value);
    },
    [STORAGE_KEY, JSON.stringify(session())]
  );
  return mock;
}
