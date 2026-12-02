// The machinery of the control tests (see run.js for how they are run).
//
// A "state" is one screen in one condition (a page, a dialog open on it, a
// menu open). For each state the test lists every control actually on screen
// and runs a named test for each one: press it, check that what should happen
// does, and note how long the screen took to answer. A control on screen with
// no test is a failure, so nothing can be left out by forgetting it.
import playwright from "playwright-core";

export const { chromium, webkit, devices } = playwright;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const BASE = process.env.BASE || "http://localhost:5173";
export const ENGINE = process.env.ENGINE || "chrome";
export const PHONE = process.env.PHONE === "1";
export const WHO = `${ENGINE} ${PHONE ? "phone" : "desktop"}`;
export const CLASS = "/library/demo-class-bio";

/** Every control on screen (inside the open dialog or menu, if there is one),
 *  as "kind | name", numbered when two share both. Runs in the page. */
export const collect = (mark) => {
  const dialogs = document.querySelectorAll('[role="dialog"]');
  const menu = document.querySelector('[role="menu"]');
  // A menu is usually drawn beside its button, inside one wrapper. One that
  // is drawn over the page instead (so that a scrolling box cannot cut it
  // off) has the page itself as its parent, and then the state is the menu
  // and the button that opened it.
  const floating =
    !dialogs.length && menu && menu.parentElement === document.body;
  const scope = dialogs.length
    ? dialogs[dialogs.length - 1]
    : menu
      ? menu.parentElement
      : document.body;
  const visible = (el) => {
    if (el.matches('input[type="file"]')) return true; // hidden on purpose, opened by its button
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return (
      (r.width > 0 &&
        r.height > 0 &&
        s.visibility !== "hidden" &&
        s.display !== "none") ||
      el.classList.contains("sr-only")
    );
  };
  const nameOf = (el) => {
    const lb = el.getAttribute("aria-labelledby");
    if (lb)
      return lb
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent || "")
        .join(" ")
        .trim();
    if (el.getAttribute("aria-label"))
      return el.getAttribute("aria-label").trim();
    if (el.matches("input, textarea, select")) {
      if (el.id) {
        const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
        if (l) return l.textContent.trim();
      }
      const wrap = el.closest("label");
      if (wrap) return wrap.textContent.replace(/\s+/g, " ").trim();
      return (
        el.getAttribute("placeholder") ||
        el.getAttribute("title") ||
        ""
      ).trim();
    }
    return (
      (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim() ||
      (el.querySelector("img[alt]")?.alt ?? "")
    );
  };
  const out = [];
  const counts = new Map();
  const CONTROLS =
    'a[href], button, input:not([type=hidden]), textarea, select, summary, [role="button"], [role="link"], [role="tab"], [role="radio"], [role="switch"], [role="menuitem"], [role="menuitemradio"], [role="checkbox"], [role="slider"], [role="option"], [contenteditable="true"], [tabindex="0"]';
  const opener = document.querySelector(
    '[aria-haspopup="menu"][aria-expanded="true"]'
  );
  const all = floating
    ? [...(opener ? [opener] : []), ...menu.querySelectorAll(CONTROLS)]
    : scope.querySelectorAll(CONTROLS);
  for (const el of all) {
    if (!visible(el)) continue;
    // The toasts live outside any dialog; with a dialog open they are not part of it.
    const kind =
      el.getAttribute("role") ||
      (el.tagName === "A"
        ? "link"
        : el.tagName === "INPUT"
          ? `input:${el.type}`
          : el.tagName.toLowerCase());
    const base = `${kind} | ${nameOf(el).slice(0, 80)}`;
    const n = (counts.get(base) || 0) + 1;
    counts.set(base, n);
    const id = n > 1 ? `${base} #${n}` : base;
    if (mark) el.setAttribute("data-ctl", id);
    out.push({
      id,
      disabled: !!el.disabled || el.getAttribute("aria-disabled") === "true",
    });
  }
  return out;
};

/** The frame around every signed-in screen. Tested once, in its own state,
 *  and not again on each page. */
export const SHELL = [
  /^button \| Skip to content$/,
  /^button \| Sign in( to use your own notes)?$/,
  /^link \| Lumi AI, go to Today$/,
  /^link \| (\d+\+? )?Today( \d+)?$/,
  /^link \| Library$/,
  /^link \| Ask$/,
  /^link \| Progress$/,
  /^button \| (Demo|Test)$/,
  // In the demo's frame and on the home page. Tested once (demo-study.js).
  /^button \| Switch to the (light|dark) theme$/,
  // At the foot of Settings and Help. Tested with those pages (legalTests).
  /^link \| (Privacy|Terms)$/,
];

/** Privacy and Terms at the foot of a page signed in: each opens its page,
 *  and that page's way back names the page it came from. */
export const legalTests = (page, from, backLabel) => [
  /^link \| (Privacy|Terms)$/,
  async (el, { name }) => {
    const heading = name === "Privacy" ? "Privacy Policy" : "Terms of Service";
    const startedAt = Date.now();
    await el.click();
    await page
      .getByRole("heading", { name: heading })
      .waitFor({ timeout: 6000 });
    const ms = Date.now() - startedAt;
    const back = page.getByRole("link", { name: backLabel, exact: true });
    if ((await back.count()) !== 1)
      throw new Error(`the way back does not say "${backLabel}"`);
    await back.click();
    await page.waitForURL((u) => u.pathname === from, { timeout: 6000 });
    return ms;
  },
  { each: true },
];

/** The light/dark button on the pages in front of the app and in the demo:
 *  one press goes dark, the next goes back. */
export const themeButton = (page) => async (el) => {
  const startedAt = Date.now();
  await el.click();
  await page.waitForFunction(
    () => document.documentElement.getAttribute("data-theme") === "dark",
    null,
    { timeout: 4000 }
  );
  const ms = Date.now() - startedAt;
  await page.getByRole("button", { name: "Switch to the light theme" }).click();
  await page.waitForFunction(
    () => document.documentElement.getAttribute("data-theme") === null,
    null,
    { timeout: 4000 }
  );
  return ms;
};

export const rows = [];
export function note(state, control, ok, ms, detail = "") {
  rows.push({
    who: WHO,
    state,
    control,
    ok,
    ms: typeof ms === "number" ? ms : null,
    detail,
  });
  console.log(
    `${ok ? "ok  " : "FAIL"} [${state}] ${control}${typeof ms === "number" ? `  ${ms} ms` : ""}${detail ? `  (${detail})` : ""}`
  );
}

/**
 * Do something, wait for the screen to answer, and return how long that took:
 * from the press itself (pointer down or key down, as the page saw it) to the
 * first moment `pred` holds, watched from inside the page so the test's own
 * round trips are not counted. `pred` runs in the page with `arg`.
 */
export async function react(
  page,
  act,
  pred,
  arg = null,
  { timeout = 6000 } = {}
) {
  const install = new Function(
    "a",
    `
    const c = (window.__ctl ??= {});
    c.at = 0; c.done = 0;
    const pred = ${pred.toString()};
    const check = () => {
      if (c.done || !c.at) return;
      let ok = false;
      try { ok = !!pred(a); } catch { ok = false; }
      if (ok) c.done = performance.now();
    };
    if (c.mo) c.mo.disconnect();
    c.mo = new MutationObserver(check);
    c.mo.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    if (!c.listening) {
      c.listening = true;
      const mark = () => { if (!window.__ctl.at) window.__ctl.at = performance.now(); };
      for (const type of ["pointerdown", "keydown", "drop", "change", "input"]) addEventListener(type, mark, true);
    }
    const loop = () => { check(); if (!c.done) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  `
  );
  await page.evaluate(install, arg);
  await act();
  try {
    await page.waitForFunction(
      () => window.__ctl && window.__ctl.done > 0,
      null,
      { timeout, polling: 25 }
    );
  } catch {
    const seen = await page
      .evaluate(() =>
        window.__ctl ? { at: window.__ctl.at, done: window.__ctl.done } : null
      )
      .catch(() => null);
    throw new Error(
      `nothing happened within ${timeout} ms${seen && !seen.at ? " (the press never reached the page)" : ""}`
    );
  }
  return page.evaluate(() => {
    window.__ctl.mo.disconnect();
    return Math.round(window.__ctl.done - window.__ctl.at);
  });
}

/** The same for something that loads a new page: timed from outside. */
export async function reactNav(page, act, until, { timeout = 10000 } = {}) {
  const t0 = Date.now();
  await act();
  const end = Date.now() + timeout;
  for (;;) {
    let ok = false;
    try {
      ok = await until();
    } catch {
      ok = false;
    }
    if (ok) return Date.now() - t0;
    if (Date.now() > end)
      throw new Error(`the new page never arrived (${pathOf(page)})`);
    await sleep(20);
  }
}

/**
 * Test every control of one state. `tests` is a list of [pattern, test]: the
 * pattern picks controls by "kind | name", the test gets a handle on the
 * control and throws if the right thing did not happen. With `{ each: true }`
 * as a third item the test runs on every control the pattern matches.
 */
export async function state(page, name, setup, tests, { ignore = SHELL } = {}) {
  try {
    await setup();
  } catch (e) {
    note(
      name,
      "(could not reach this state)",
      false,
      null,
      String(e.message).split("\n")[0].slice(0, 200)
    );
    return;
  }
  const found = await page.evaluate(collect, false);
  const covered = new Set();
  for (const [pattern, test, options = {}] of tests) {
    const matching = found.filter((c) =>
      typeof pattern === "string" ? c.id === pattern : pattern.test(c.id)
    );
    if (matching.length === 0) {
      note(
        name,
        String(pattern),
        false,
        null,
        "no such control on this screen"
      );
      continue;
    }
    const targets = options.each
      ? matching
      : [matching.find((c) => !covered.has(c.id)) ?? matching[0]];
    for (const c of targets) covered.add(c.id);
    for (const target of targets) {
      try {
        await setup();
        await page.evaluate(collect, true);
        const el = page
          .locator(
            `[data-ctl="${target.id.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"]`
          )
          .first();
        if ((await el.count()) === 0)
          throw new Error("the control was not there the second time");
        const ms = await test(el, {
          page,
          id: target.id,
          disabled: target.disabled,
          name: target.id.split(" | ").slice(1).join(" | "),
        });
        note(
          name,
          target.id + (target.disabled ? " (disabled)" : ""),
          true,
          ms
        );
      } catch (e) {
        note(
          name,
          target.id,
          false,
          null,
          String(e.message).split("\n")[0].slice(0, 240)
        );
      }
    }
  }
  for (const c of found) {
    if (covered.has(c.id) || ignore.some((re) => re.test(c.id))) continue;
    note(name, c.id, false, null, "UNTESTED: no test covers this control");
  }
}

/** A check that is not tied to one control on screen (a key, a gesture). */
export async function extra(name, what, run) {
  try {
    note(name, what, true, await run());
  } catch (e) {
    note(
      name,
      what,
      false,
      null,
      String(e.message).split("\n")[0].slice(0, 240)
    );
  }
}

export function must(ok, message) {
  if (!ok) throw new Error(message);
}
export const pathOf = (page) => {
  const u = new URL(page.url());
  return u.pathname + u.search;
};
export const h1 = async (page) =>
  (
    (await page
      .locator("h1")
      .first()
      .innerText()
      .catch(() => "")) || ""
  )
    .replace(/\s+/g, " ")
    .trim();

/* Things to wait for, as page-side predicates for `react`. */
export const P = {
  at: (want) => location.pathname + location.search === want,
  atRe: (src) => new RegExp(src).test(location.pathname + location.search),
  /** Arrived, and the new screen's heading is on the page. */
  page: ([want, heading]) =>
    location.pathname + location.search === want &&
    [...document.querySelectorAll("h1")].some((h) =>
      h.textContent.replace(/\s+/g, " ").includes(heading)
    ),
  pageRe: ([src, heading]) =>
    new RegExp(src).test(location.pathname + location.search) &&
    [...document.querySelectorAll("h1")].some((h) =>
      h.textContent.replace(/\s+/g, " ").includes(heading)
    ),
  dialog: (title) =>
    [...document.querySelectorAll('[role="dialog"]')].some((d) =>
      (
        d.querySelector("h2")?.textContent ??
        d.getAttribute("aria-label") ??
        ""
      ).includes(title)
    ),
  noDialog: () => document.querySelectorAll('[role="dialog"]').length === 0,
  menu: () => !!document.querySelector('[role="menu"]'),
  noMenu: () => !document.querySelector('[role="menu"]'),
  text: (t) => document.body.innerText.includes(t),
  noText: (t) => !document.body.innerText.includes(t),
  sel: (s) => !!document.querySelector(s),
  noSel: (s) => !document.querySelector(s),
  toast: (t) =>
    [
      ...document.querySelectorAll('[role="status"][aria-live="polite"] > div'),
    ].some((d) => d.textContent.includes(t)),
};

/** The Chrome installed on this machine, or failing that the Chromium that
 *  `npx playwright-core install chromium` puts in place. */
async function launchChrome() {
  try {
    return await chromium.launch({ channel: "chrome" });
  } catch {
    return chromium.launch();
  }
}

/** Open a browser window for this run: Chrome or Safari's engine, desktop or
 *  phone. The clipboard is replaced by a note of what was copied, since a
 *  headless browser refuses the real one. */
export async function open({ ua = null } = {}) {
  const browser =
    ENGINE === "webkit" ? await webkit.launch() : await launchChrome();
  const device = PHONE
    ? ENGINE === "webkit"
      ? devices["iPhone 13"]
      : devices["Pixel 7"]
    : { viewport: { width: 1280, height: 800 } };
  const context = await browser.newContext({
    ...device,
    ...(ua ? { userAgent: ua } : {}),
    acceptDownloads: true,
  });
  await context.addInitScript(() => {
    if (window.name.startsWith("__fresh")) {
      try {
        localStorage.clear();
        sessionStorage.clear();
        if (window.name === "__fresh:demo")
          sessionStorage.setItem("lumi:demo", "1");
      } catch {
        /* blocked */
      }
      window.name = "";
    }
    window.__copied = [];
    const record = async (items) => {
      for (const item of items) {
        const entry = {};
        for (const type of item.types)
          entry[type] = await (await item.getType(type)).text();
        window.__copied.push(entry);
      }
    };
    try {
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__copied.push({ "text/plain": String(text) });
          },
          write: async (items) => {
            await record(items);
          },
          readText: async () => window.__copied.at(-1)?.["text/plain"] ?? "",
        },
      });
    } catch {
      /* leave the browser's own */
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e).slice(0, 200)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text().slice(0, 200));
  });
  return { browser, context, page, errors };
}

/** Start the demo afresh (its sample data as new, nothing left over from the
 *  last test) and open `address` in it. */
export async function demoAt(page, address, { wait = "h1" } = {}) {
  await freshStart(page, "__fresh:demo");
  await page.goto(BASE + address);
  if (wait) await page.locator(wait).first().waitFor({ timeout: 10000 });
  await settle(page);
}

/** The next page opened in this tab starts with nothing kept from before. */
export async function freshStart(page, how = "__fresh") {
  if (page.url() === "about:blank" || !/^https?:/.test(page.url()))
    await page.goto(BASE + "/privacy");
  await page.evaluate((how) => {
    window.name = how;
  }, how);
}

/** Wait until the page has stopped changing (data in, animations over). */
export async function settle(page, quiet = 250, max = 4000) {
  await page
    .evaluate(
      ([quiet, max]) =>
        new Promise((resolve) => {
          let timer = setTimeout(resolve, quiet);
          const mo = new MutationObserver(() => {
            clearTimeout(timer);
            timer = setTimeout(done, quiet);
          });
          const done = () => {
            mo.disconnect();
            resolve();
          };
          mo.observe(document.body, {
            subtree: true,
            childList: true,
            characterData: true,
          });
          setTimeout(done, max);
        }),
      [quiet, max]
    )
    .catch(() => {});
}

export function summarize(title) {
  const failed = rows.filter((r) => !r.ok);
  const times = rows
    .filter((r) => r.ok && typeof r.ms === "number")
    .sort((a, b) => b.ms - a.ms);
  console.log(
    `\n=== ${title} (${WHO}): ${rows.length} checks, ${rows.length - failed.length} passed, ${failed.length} failed ===`
  );
  if (times.length) {
    console.log(
      `answer after the press: median ${times[Math.floor(times.length / 2)].ms} ms, slowest ${times[0].ms} ms`
    );
    for (const t of times.filter((t) => t.ms > 200).slice(0, 25))
      console.log(`  over 200 ms: ${t.ms} ms  [${t.state}] ${t.control}`);
  }
  for (const f of failed)
    console.log(`  FAILED [${f.state}] ${f.control}  (${f.detail})`);
  return failed.length;
}
