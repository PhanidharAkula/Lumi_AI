// Every control on the screens that need an account: the signed-in frame,
// Today's note and first run, Settings, Help, Admin, and the parts of Ask the
// demo does not have. A made-up admin on a database played by the test.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BASE,
  P,
  PHONE,
  SHELL,
  open,
  state,
  extra,
  react,
  must,
  pathOf,
  h1,
  settle,
  sleep,
  summarize,
  freshStart,
  legalTests,
} from "./lib.js";
import { installMock, session, STORAGE_KEY, USER } from "./mock.js";

const { browser, context, page, errors } = await open();
const mock = await installMock(context, BASE);
// A note of every heading that is drawn, kept from one page load to the
// next, for the tests that ask for it: a screen that flashes past on the way
// to another shows up as an entry.
await context.addInitScript(() => {
  if (sessionStorage.getItem("__seen") === null) return;
  const look = () => {
    const now = document.querySelector("h1")?.textContent.trim() ?? "";
    const seen = JSON.parse(sessionStorage.getItem("__seen") || "[]");
    if (now && seen.at(-1) !== now) {
      seen.push(now);
      sessionStorage.setItem("__seen", JSON.stringify(seen));
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
});
const watchHeadings = () =>
  page.evaluate(() => sessionStorage.setItem("__seen", "[]"));
const headingsSeen = async () => {
  const seen = await page.evaluate(() =>
    JSON.parse(sessionStorage.getItem("__seen") || "[]")
  );
  await page.evaluate(() => sessionStorage.removeItem("__seen"));
  return seen;
};
const dialog = () => page.locator('[role="dialog"]').last();
const goes = (address, heading) => (el) =>
  react(page, () => el.click(), P.page, [address, heading]);
const opens = (title) => (el) => react(page, () => el.click(), P.dialog, title);
const FILE = (
  name = "notes.txt",
  text = "Osmosis is the movement of water across a membrane. ".repeat(20),
  mimeType = "text/plain"
) => ({ name, mimeType, buffer: Buffer.from(text) });
const NOT_ACCOUNT = SHELL.filter((re) => !/Demo\|Test/.test(re.source));
const toastSays = (text) =>
  page
    .locator('[role="status"][aria-live="polite"] > div')
    .filter({ hasText: text })
    .waitFor({ timeout: 5000 });
const wrote = (method, path) =>
  mock.asked((r) => r.method === method && r.path.endsWith(path));
async function at(address, options = {}, wait = "h1") {
  mock.reset(options);
  await freshStart(page);
  await page.goto(BASE + address);
  if (wait) await page.locator(wait).first().waitFor({ timeout: 10000 });
  await settle(page);
  mock.log.length = 0;
}

/* ── The frame, signed in ─────────────────────────────────────────────── */
const SETTINGS_OWN = [
  /^button \| (Sign out|Sign out of every device|Add to calendar)$/,
  /^input:time/,
  /^link \| Contact support$/,
  /^radio \| (Light|Dark|Sunset \(locked\)|Sage \(locked\)|Blossom \(locked\)|Midnight \(locked\))$/,
  /^button \| Preview (Sunset|Sage|Blossom|Midnight)$/,
  /^radio \| (Female|Male) \(locked\)$/,
];
await state(
  page,
  "frame (signed in)",
  () => at("/settings"),
  [["button | Test", (el) => react(page, () => el.click(), P.menu)]],
  { ignore: [...NOT_ACCOUNT, ...SETTINGS_OWN] }
);
const openAccount = async (options) => {
  await at("/settings", options);
  await page.getByRole("button", { name: "Test", exact: true }).click();
  await page.getByRole("menu").waitFor();
  await sleep(220);
};
await state(
  page,
  "account menu (an admin)",
  () => openAccount(),
  [
    ["button | Test", (el) => react(page, () => el.click(), P.noMenu)],
    [
      "menuitem | Settings",
      async (el) => {
        // Already on Settings here: the menu closes and the page stays.
        const ms = await react(page, () => el.click(), P.noMenu);
        must(pathOf(page) === "/settings", `it went to ${pathOf(page)}`);
        return ms;
      },
    ],
    ["menuitem | Help and feedback", goes("/support", "Help and feedback")],
    ["menuitem | Admin", goes("/admin", "Admin")],
    ["menuitem | Plans", goes("/pro", "Study more")],
    [
      "menuitem | Sign out",
      async (el) => {
        // It asks first. Nothing has happened until the answer is yes.
        const ms = await opens("Sign out?")(el);
        await sleep(250);
        must(
          pathOf(page) === "/settings" &&
            wrote("POST", "/auth/v1/logout").length === 0 &&
            (await page.evaluate(
              (key) => !!localStorage.getItem(key),
              STORAGE_KEY
            )),
          "it signed out before the question was answered"
        );
        must(
          await page.evaluate(() => !document.querySelector('[role="menu"]')),
          "the menu stayed open behind the dialog"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
const askingToSignOut = async (address = "/ask") => {
  await at(address, { files: true }, address === "/ask" ? "textarea" : "h1");
  if (address === "/ask") {
    // A chat about a class is open, and a question is half written.
    await page.goto(BASE + "/ask?class=class-1");
    await page.locator("textarea").fill("a question not sent yet");
    await page.waitForFunction(
      () =>
        Object.keys(localStorage).filter((k) => k.startsWith("lumiAI_"))
          .length === 2,
      null,
      { timeout: 4000 }
    );
    mock.log.length = 0;
  }
  await page.getByRole("button", { name: "Test", exact: true }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "sign out?",
  askingToSignOut,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          pathOf(page).startsWith("/ask") &&
            wrote("POST", "/auth/v1/logout").length === 0,
          "Cancel signed out, or left the page"
        );
        await sleep(200);
        must(
          await page.evaluate(
            () =>
              document.activeElement?.getAttribute("aria-haspopup") === "menu"
          ),
          "the keyboard did not go back to the account button"
        );
        return ms;
      },
    ],
    [
      "button | Sign out",
      async (el) => {
        const said = await dialog().innerText();
        must(
          /signed out on this device/.test(said) && !/every/.test(said),
          `the dialog says: ${said.replace(/\s+/g, " ").slice(0, 120)}`
        );
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the keyboard is not on the confirming button"
        );
        const ms = await react(page, () => el.click(), P.page, [
          "/login",
          "Sign in",
        ]);
        await page.waitForFunction(
          (key) => !localStorage.getItem(key),
          STORAGE_KEY,
          { timeout: 5000 }
        );
        // This device only: the person's phone stays signed in.
        const told = wrote("POST", "/auth/v1/logout");
        must(
          told.length === 1 && told[0].query.scope === "local",
          `what the server was told: ${JSON.stringify(told.map((r) => r.query))}`
        );
        const left = await page.evaluate(
          (key) => ({
            session: localStorage.getItem(key),
            admin: localStorage.getItem("lumi:is-admin"),
            cache: Object.keys(localStorage).filter((k) =>
              k.startsWith("lumi:cache:")
            ),
            // The chat that was open and a question half written: the next
            // person to sign in here must not find them.
            chat: Object.keys(localStorage).filter((k) =>
              k.startsWith("lumiAI_")
            ),
            // The page that was left is not kept: the next sign-in, whoever
            // it is, opens Today and not the chat.
            back: sessionStorage.getItem("lumi:return-to"),
          }),
          STORAGE_KEY
        );
        must(
          !left.session &&
            !left.admin &&
            left.cache.length === 0 &&
            left.chat.length === 0 &&
            !left.back,
          `left behind on this browser: ${JSON.stringify(left)}`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "sign out?",
  "Escape closes the question and stays signed in",
  async () => {
    await askingToSignOut();
    await page.keyboard.press("Escape");
    await dialog().waitFor({ state: "detached", timeout: 3000 });
    must(
      pathOf(page).startsWith("/ask") &&
        wrote("POST", "/auth/v1/logout").length === 0,
      "Escape signed out, or left the page"
    );
  }
);
await extra(
  "account menu (an admin)",
  "it says whose account it is, and Settings in it opens Settings from elsewhere",
  async () => {
    await at("/support");
    await page.getByRole("button", { name: "Test", exact: true }).click();
    await page.getByRole("menu").waitFor();
    must(
      (await page.getByRole("menu").innerText()).includes("admin@example.test"),
      "the menu does not show the account's address"
    );
    return react(
      page,
      () => page.getByRole("menuitem", { name: "Settings" }).click(),
      P.page,
      ["/settings", "Settings"]
    );
  }
);
await state(
  page,
  "account menu (not an admin)",
  () => openAccount({ admin: false }),
  [
    ["button | Test", (el) => react(page, () => el.click(), P.noMenu)],
    ["menuitem | Settings", (el) => react(page, () => el.click(), P.noMenu)],
    ["menuitem | Help and feedback", goes("/support", "Help and feedback")],
    ["menuitem | Sign out", opens("Sign out?")],
  ],
  { ignore: [] }
);

/* ── Today: a note from the admin, and the way into a review ──────────── */
const NOTE = "Exams start Monday. Good luck.";
await state(
  page,
  "today (signed in, with a note)",
  () => at("/today", { announcement: NOTE }),
  [
    [
      "button | Dismiss",
      async (el) => {
        must(
          (await page.getByText(NOTE).count()) === 1,
          "the note is not shown"
        );
        const ms = await react(page, () => el.click(), P.noText, NOTE);
        await page.reload();
        await page.locator("main h1").waitFor();
        await settle(page);
        must(
          (await page.getByText(NOTE).count()) === 0,
          "the note came back after a refresh"
        );
        return ms;
      },
    ],
    [
      "link | Start review",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            location.pathname === "/review" &&
            document
              .querySelector('[aria-label="Session progress"] + span')
              ?.textContent.trim() === "1 of 3"
        );
        await page.keyboard.press("Space");
        await sleep(250);
        await page.keyboard.press("3");
        await sleep(500);
        must(
          wrote("POST", "/rest/v1/flashcard_srs").length === 1,
          "the grade was not saved"
        );
        return ms;
      },
    ],
    [
      "button | New class",
      async (el) => {
        await el.click();
        await dialog().getByLabel("Name").fill("Organic Chemistry");
        const ms = await react(
          page,
          () => page.keyboard.press("Enter"),
          ([re, heading]) =>
            new RegExp(re).test(location.pathname) &&
            [...document.querySelectorAll("h1")].some((h) =>
              h.textContent.includes(heading)
            ),
          ["^/library/[0-9a-f-]{36}$", "Organic Chemistry"]
        );
        const sent = wrote("POST", "/rest/v1/classes");
        must(
          sent.length === 1 && sent[0].body.name === "Organic Chemistry",
          `what was saved: ${JSON.stringify(sent.map((r) => r.body))}`
        );
        return ms;
      },
    ],
    [/^link \| Cell Biology /, goes("/library/class-1", "Cell Biology")],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await extra(
  "today (signed in, with a note)",
  "a different note shows again after the first was dismissed",
  async () => {
    await at("/today", { announcement: NOTE });
    await page.getByRole("button", { name: "Dismiss" }).click();
    await sleep(200);
    mock.tables.app_settings.find((r) => r.key === "announcement").value =
      "Room change: hall B.";
    await page.reload();
    await page.locator("main h1").waitFor();
    await settle(page);
    must(
      (await page.getByText("Room change: hall B.").count()) === 1,
      "the new note is not shown"
    );
  }
);
await state(
  page,
  "today (classes but no cards yet)",
  () => at("/today", { cards: false }),
  [["link | Open the library", goes("/library", "Library")]],
  {
    ignore: NOT_ACCOUNT.concat([
      /^button \| (Test|New class)$/,
      /^link \| Cell Biology /,
    ]),
  }
);

/* ── First run: nothing yet ───────────────────────────────────────────── */
const firstRun = (behave) => at("/today", { classes: 0, behave });
const chosen = () => page.locator("main form ul > li").allInnerTexts();
await state(
  page,
  "first run",
  () => firstRun(),
  [
    [
      "input:text | Class",
      async (el) => {
        must(
          (await h1(page)) === "Test, what are you studying?",
          `the heading says "${await h1(page)}"`
        );
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the field does not have the keyboard"
        );
        await el.pressSequentially("Organic Chemistry");
        must(
          (await el.inputValue()) === "Organic Chemistry",
          "typing did not land"
        );
      },
    ],
    [
      /^button \| Add notes, slides or readings/,
      async (el) => {
        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser", { timeout: 5000 }),
          el.click(),
        ]);
        const ms = await react(
          page,
          () => chooser.setFiles(FILE()),
          () =>
            [...document.querySelectorAll("main form ul > li")].some((li) =>
              li.textContent.includes("notes.txt")
            )
        );
        must(
          /notes\.txt\s*1 KB/.test((await chosen()).join(" ")),
          `listed as ${JSON.stringify(await chosen())}`
        );
        return ms;
      },
    ],
    [
      /^input:file \| $/,
      async (el) => {
        await el.setInputFiles([
          FILE("a.txt"),
          FILE("b.txt", "Different words here. ".repeat(10)),
        ]);
        await sleep(200);
        await el.setInputFiles(FILE("a.txt"));
        await sleep(200);
        must(
          (await chosen()).length === 2,
          `the same file was listed twice: ${JSON.stringify(await chosen())}`
        );
      },
    ],
    [
      "button | Create the class",
      async (el) => {
        // With nothing added there is nothing to write cards from: the
        // class is made, and it opens ready for material. No cards.
        must(
          !/class name/.test(await page.locator("main").innerText()),
          "the screen still offers cards from the class name"
        );
        await el.click();
        await page
          .getByText("Tell Lumi what the class is called.")
          .waitFor({ timeout: 3000 });
        must(
          wrote("POST", "/rest/v1/classes").length === 0,
          "a class was made with no name"
        );
        await page.getByLabel("Class", { exact: true }).fill("hh");
        const ms = await react(
          page,
          () => el.click(),
          ([re, heading]) =>
            new RegExp(re).test(location.pathname + location.search) &&
            [...document.querySelectorAll("h1")].some((h) =>
              h.textContent.includes(heading)
            ),
          ["^/library/[0-9a-f-]{36}\\?tab=materials$", "hh"]
        );
        await sleep(600);
        must(
          wrote("POST", "/rest/v1/classes").length === 1 &&
            wrote("POST", "/api/chat").length === 0 &&
            wrote("POST", "/rest/v1/flashcard_history").length === 0,
          "cards were written for a class with nothing in it"
        );
        must(
          await page.getByText("Add notes, slides or readings").isVisible(),
          "the place to add material is not on screen"
        );
        return ms;
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
const withFile = async (behave) => {
  await firstRun(behave);
  await page.locator('main input[type="file"]').setInputFiles(FILE());
  await page.getByRole("button", { name: "Remove notes.txt" }).waitFor();
};
await state(
  page,
  "first run: a file chosen",
  withFile,
  [
    [
      "button | Remove notes.txt",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          P.text,
          "Nothing to hand?"
        );
        must((await chosen()).length === 0, "the file is still listed");
        must(
          (
            await page.locator('main button[type="submit"]').innerText()
          ).trim() === "Create the class",
          "with the file gone the button still promises cards"
        );
        return ms;
      },
    ],
    [
      "button | Make my first cards",
      async (el) => {
        await el.click();
        await page
          .getByText("Tell Lumi what the class is called.")
          .waitFor({ timeout: 3000 });
        must(
          wrote("POST", "/rest/v1/classes").length === 0,
          "a class was made with no name"
        );
        await page
          .getByLabel("Class", { exact: true })
          .fill("Organic Chemistry");
        const ms = await react(
          page,
          () => el.click(),
          P.text,
          "Making your first cards"
        );
        must(
          /Uploading 1 file/.test(await page.locator("main ol").innerText()) &&
            /Reading your material/.test(
              await page.locator("main ol").innerText()
            ),
          "the steps do not say the file is being read"
        );
        await page.waitForFunction(
          () => location.pathname === "/review",
          null,
          { timeout: 15000 }
        );
        await page.getByText("1 of 10").waitFor({ timeout: 5000 });
        const job = wrote("POST", "/api/chat")
          .map((r) => r.body)
          .find((b) => b.job === "cards");
        must(
          job &&
            job.className === "Organic Chemistry" &&
            job.count === 12 &&
            String(job.material ?? "").includes("Osmosis is the movement"),
          `what Lumi was asked: ${JSON.stringify({ ...job, material: String(job?.material ?? "").slice(0, 40) })}`
        );
        must(
          wrote("POST", "/rest/v1/files").length === 1 &&
            mock.asked(
              (r) =>
                r.method === "POST" &&
                r.path.includes("/storage/v1/object/files/")
            ).length === 1,
          "the file was not stored and recorded once"
        );
        const deck = wrote("POST", "/rest/v1/flashcard_history")[0]?.body;
        must(
          deck &&
            deck.cards.length === 12 &&
            deck.source_files?.[0] === "notes.txt",
          `the deck saved: ${JSON.stringify({ n: deck?.cards?.length, from: deck?.source_files })}`
        );
        return ms;
      },
    ],
  ],
  {
    ignore: NOT_ACCOUNT.concat([/^button \| (Test|Add notes)/, /^input:/]),
  }
);
const working = async () => {
  await withFile({ cardsDelay: 3000 });
  await page.getByLabel("Class", { exact: true }).fill("Organic Chemistry");
  await page.getByRole("button", { name: "Make my first cards" }).click();
  await page.getByText("Making your first cards").waitFor();
  await sleep(500);
};
await state(
  page,
  "first run: Lumi is writing",
  working,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          ([re, heading]) =>
            new RegExp(re).test(location.pathname) &&
            [...document.querySelectorAll("h1")].some((h) =>
              h.textContent.includes(heading)
            ),
          ["^/library/[0-9a-f-]{36}$", "Organic Chemistry"]
        );
        await sleep(3200);
        must(
          (await page
            .locator('[role="status"][aria-live="polite"] > div')
            .count()) === 0,
          "stopping was reported as a failure"
        );
        must(
          wrote("POST", "/rest/v1/flashcard_history").length === 0,
          "cards were saved after Cancel"
        );
        return ms;
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await extra(
  "first run",
  "if Lumi cannot write the cards, it says so and opens the class that was made",
  async () => {
    await withFile({ cards: "fail" });
    await page.getByLabel("Class", { exact: true }).fill("Organic Chemistry");
    await page.getByRole("button", { name: "Make my first cards" }).click();
    await toastSays("Lumi couldn't write the cards just now. Try again.");
    await page.waitForFunction(
      () => /^\/library\/[0-9a-f-]{36}$/.test(location.pathname),
      null,
      { timeout: 5000 }
    );
  }
);
await extra(
  "first run",
  "a file over 50 MB is turned away when it is chosen, and the others stay",
  async () => {
    // It used to sit in the list looking accepted, and was refused only
    // after the button had been pressed, part-way through making the class.
    await firstRun();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-first-"));
    const big = path.join(dir, "whole-textbook.pdf");
    const small = path.join(dir, "week-1.txt");
    fs.writeFileSync(big, Buffer.alloc(51 * 1024 * 1024));
    fs.writeFileSync(small, "Osmosis is the movement of water. ".repeat(20));
    try {
      await page.locator('main input[type="file"]').setInputFiles([big, small]);
      await toastSays('"whole-textbook.pdf" is over 50 MB.');
      await page.getByRole("button", { name: "Remove week-1.txt" }).waitFor();
      const listed = await chosen();
      must(
        listed.length === 1 && listed[0].includes("week-1.txt"),
        `the list holds: ${listed.join(" | ")}`
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "first run",
  "a file Lumi cannot read makes the class and no cards, and says why",
  async () => {
    await firstRun();
    await page.getByLabel("Class", { exact: true }).fill("Archive");
    await page
      .locator('main input[type="file"]')
      .setInputFiles(FILE("backup.zip", "PK....", "application/zip"));
    await page.getByRole("button", { name: "Make my first cards" }).click();
    await toastSays("Lumi can't read that kind of file");
    await page.waitForFunction(
      () =>
        /^\/library\/[0-9a-f-]{36}$/.test(location.pathname) &&
        location.search === "?tab=materials",
      null,
      { timeout: 5000 }
    );
    must(
      wrote("POST", "/api/chat").length === 0,
      "cards were asked for with nothing to read"
    );
  }
);

/* ── Settings ─────────────────────────────────────────────────────────── */
await state(
  page,
  "settings",
  () => at("/settings"),
  [
    [
      "button | Sign out",
      async (el) => {
        const ms = await opens("Sign out?")(el);
        await dialog().getByRole("button", { name: "Sign out" }).click();
        await page.waitForFunction(
          (key) => location.pathname === "/login" && !localStorage.getItem(key),
          STORAGE_KEY,
          { timeout: 5000 }
        );
        must(
          wrote("POST", "/auth/v1/logout").length === 1,
          "the sign-out was not sent"
        );
        return ms;
      },
    ],
    ["button | Sign out of every device", opens("Sign out of every device?")],
    [
      "input:time | Remind me at",
      async (el) => {
        must(
          (await el.inputValue()) === "19:00",
          `it starts at ${await el.inputValue()}`
        );
        await el.fill("07:30");
        await sleep(100);
        await page.reload();
        await page.getByRole("heading", { name: "Settings" }).waitFor();
        await settle(page);
        must(
          (await page.locator('input[type="time"]').inputValue()) === "07:30",
          "the time was not kept"
        );
      },
    ],
    [
      "button | Add to calendar",
      async (el) => {
        await page.locator('input[type="time"]').fill("07:30");
        const [dl] = await Promise.all([
          page.waitForEvent("download", { timeout: 6000 }),
          el.click(),
        ]);
        must(
          dl.suggestedFilename() === "lumi-daily-review.ics",
          `saved as ${dl.suggestedFilename()}`
        );
        const text = fs.readFileSync(await dl.path(), "utf8");
        must(
          /DTSTART:\d{8}T073000/.test(text) &&
            text.includes("RRULE:FREQ=DAILY") &&
            text.includes("https://www.studywithlumi.com/today") &&
            text.includes("BEGIN:VALARM"),
          `the calendar file: ${text.slice(0, 200)}`
        );
        await toastSays("Open the downloaded file to add it to your calendar.");
      },
    ],
    ["link | Contact support", goes("/support", "Help and feedback")],
    [
      /^radio \| (Light|Dark)$/,
      async (el, { name }) => {
        const dark = name === "Dark";
        const theme = () =>
          page.evaluate(() =>
            document.documentElement.getAttribute("data-theme")
          );
        const chosen = async () =>
          (
            await page
              .locator('[role="radiogroup"] [aria-checked="true"]')
              .allInnerTexts()
          ).join();
        await el.click();
        // The page cross-fades to the new theme, and is done in well under
        // half a second.
        await sleep(450);
        must((await chosen()) === name, `chosen: ${await chosen()}`);
        must(
          (await theme()) === (dark ? "dark" : null),
          `with ${name} chosen the page's theme is ${await theme()}`
        );
        const paper = () =>
          page.evaluate(() => getComputedStyle(document.body).backgroundColor);
        const before = await paper();
        // It is kept in this browser: the page opens that way again.
        await page.reload();
        await page.getByRole("heading", { name: "Settings" }).waitFor();
        await settle(page);
        must(
          (await chosen()) === name &&
            (await theme()) === (dark ? "dark" : null),
          `after a reload ${await chosen()} is chosen and the theme is ${await theme()}`
        );
        must(
          (await paper()) === before,
          `the page is ${await paper()} after a reload; it was ${before}`
        );
      },
      { each: true },
    ],
    [
      // Open to accounts on Pro. For anyone else each is shown with a lock,
      // and pressing it says what it is.
      /^radio \| (Sunset|Sage|Blossom|Midnight) \(locked\)$/,
      async (el) => {
        const ms = await opens("More themes")(el);
        must(
          await page.evaluate(
            () => !document.documentElement.getAttribute("data-palette")
          ),
          "a locked theme was put on"
        );
        return ms;
      },
      { each: true },
    ],
    [/^radio \| (Female|Male) \(locked\)$/, opens("Voice"), { each: true }],
    [
      // A short look at a locked theme: on at once, and off by itself.
      /^button \| Preview (Sunset|Sage|Blossom|Midnight)$/,
      async (el, { name }) => {
        const palette = name.replace("Preview ", "").toLowerCase();
        const shown = () =>
          page.evaluate(() =>
            document.documentElement.getAttribute("data-palette")
          );
        const startedAt = Date.now();
        await el.click();
        await page.waitForFunction(
          (want) =>
            document.documentElement.getAttribute("data-palette") === want,
          palette,
          { timeout: 3000 }
        );
        const ms = Date.now() - startedAt;
        await page.waitForFunction(
          () => !document.documentElement.getAttribute("data-palette"),
          null,
          { timeout: 9000 }
        );
        must((await shown()) === null, `the look stayed on: ${await shown()}`);
        must(
          (await page.evaluate(() => localStorage.getItem("lumiTheme"))) !==
            palette,
          "a look at a theme was kept as the choice"
        );
        return ms;
      },
      { each: true },
    ],
    legalTests(page, "/settings", "Settings"),
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await extra(
  "today",
  "it greets the person by their first name, before saying what is due",
  async () => {
    await at("/today", {}, "main h1");
    const lead = (
      await page.locator("main h1 + p").first().innerText()
    ).replace(/\s+/g, " ");
    must(
      /^Good (morning|afternoon|evening), Test\. /.test(lead),
      `under the headline it says "${lead}"`
    );
  }
);
await extra(
  "settings",
  "the dark theme is on the page before the app has started, so it never opens white",
  async () => {
    await at("/settings");
    await page.getByRole("radio", { name: "Dark" }).click();
    await sleep(400);
    // Every script of the app is held back. Only the small file in the
    // page's head runs, and that alone has to make the page dark.
    const held = (route) =>
      /\/theme\.js(\?|$)/.test(route.request().url())
        ? route.continue()
        : route.abort();
    await page.route(/\.(js|mjs|tsx?)(\?.*)?$/, held);
    try {
      await page.reload({ waitUntil: "domcontentloaded" });
      await sleep(300);
      const seen = await page.evaluate(() => ({
        theme: document.documentElement.getAttribute("data-theme"),
        bar: document
          .querySelector('meta[name="theme-color"]')
          ?.getAttribute("content"),
        drawn: document.getElementById("root")?.childElementCount ?? 0,
      }));
      must(
        seen.drawn === 0,
        "the app drew although its scripts were held back, so this proves nothing"
      );
      must(
        seen.theme === "dark" && seen.bar === "#141b2b",
        `before the app started the theme was ${seen.theme} and the browser's bar ${seen.bar}`
      );
    } finally {
      await page.unroute(/\.(js|mjs|tsx?)(\?.*)?$/, held);
    }
  }
);
await extra(
  "settings",
  "the theme is the one chosen, whatever the device is set to",
  async () => {
    await at("/settings");
    const theme = () =>
      page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    try {
      must(
        (await page.getByRole("radio", { name: "Device" }).count()) === 0,
        "a Device theme is still offered"
      );
      await page.getByRole("radio", { name: "Light" }).click();
      await sleep(300);
      // The device goes dark with the app open: the page does not follow.
      await page.emulateMedia({ colorScheme: "dark" });
      await sleep(400);
      must((await theme()) === null, `Light became ${await theme()}`);
      await page.getByRole("radio", { name: "Dark" }).click();
      await sleep(400);
      await page.emulateMedia({ colorScheme: "light" });
      await sleep(400);
      must((await theme()) === "dark", `Dark became ${await theme()}`);
    } finally {
      await page.emulateMedia({ colorScheme: "light" });
      await page.getByRole("radio", { name: "Light" }).click();
      await sleep(300);
    }
  }
);
await extra(
  "settings",
  "in the dark theme the words on a highlight are dark and the words past it are light",
  async () => {
    // The highlighter is as bright by night as by day, so the letters on it
    // cannot stay light. Checked on Today, where a class name is highlighted
    // part of the way.
    await at("/settings");
    await page.getByRole("radio", { name: "Dark" }).click();
    await sleep(400);
    const seen = await page.evaluate(() => {
      const mark = document.querySelector('[aria-label="Lumi AI"] .hl');
      const style = getComputedStyle(mark);
      return {
        clip: style.backgroundClip || style.webkitBackgroundClip,
        fill: style.webkitTextFillColor,
      };
    });
    must(
      /^text/.test(seen.clip) && /0\)$|transparent/.test(seen.fill),
      `the highlight's letters are painted ${seen.fill} and clipped to ${seen.clip}`
    );
  }
);
await extra(
  "settings",
  "it shows who is signed in and today's use",
  async () => {
    await at("/settings");
    const text = await page.locator("main").innerText();
    must(
      text.includes("Test Admin") && text.includes("admin@example.test"),
      "the account is not shown"
    );
    // In numbers, with the limit: it used to say "6% used" and nobody
    // could tell what the limit was.
    // And when it starts again, on the person's own clock.
    must(
      /12,000 of 200,000 tokens used this week, across chat, cards and tests\. An ordinary answer uses about 100\. It starts again on Monday\./.test(
        text.replace(/\s+/g, " ")
      ),
      `today's use reads: ${text.match(/Today's use of Lumi[^]{0,200}/)?.[0]}`
    );
    must(
      (await page
        .getByRole("progressbar", { name: "Today's use of Lumi" })
        .getAttribute("aria-valuenow")) === "6",
      "the bar does not stand at 6"
    );
    must(
      /To delete your account, write to support/.test(text) &&
        (await page
          .getByRole("button", { name: "Delete my account" })
          .count()) === 0,
      "deletion is offered although it is turned off"
    );
  }
);
await extra(
  "settings",
  "signing out still signs this browser out when the server cannot be reached, and does not wait for it",
  async () => {
    await at("/settings", { behave: { fail: /auth\/v1\/logout/, delay: 400 } });
    await page.evaluate(() => sessionStorage.setItem("__signed_out", "1")); // the test must not put a session back itself
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    await dialog().waitFor();
    await sleep(250);
    const ms = await react(
      page,
      () => dialog().getByRole("button", { name: "Sign out" }).click(),
      P.page,
      ["/login", "Sign in"]
    );
    must(
      ms < 150,
      `the sign-in page took ${ms} ms to show with a slow, failing server`
    );
    await page.waitForFunction(
      (key) => !localStorage.getItem(key),
      STORAGE_KEY,
      { timeout: 6000 }
    );
    await sleep(600);
    await page.reload();
    await page.locator("h1").first().waitFor();
    await settle(page);
    must(
      pathOf(page) === "/login" && (await h1(page)) === "Sign in",
      `after a refresh the page is ${pathOf(page)}: the account opened again`
    );
    return ms;
  }
);
const everyDevice = async (behave) => {
  await at("/settings", { behave });
  await page.getByRole("button", { name: "Sign out of every device" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "sign out of every device?",
  () => everyDevice(),
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          pathOf(page) === "/settings" &&
            wrote("POST", "/auth/v1/logout").length === 0,
          "Cancel signed out, or left the page"
        );
        return ms;
      },
    ],
    [
      "button | Sign out everywhere",
      async (el) => {
        must(
          /every other phone, tablet and computer/.test(
            await dialog().innerText()
          ),
          "the dialog does not say what it does"
        );
        await page.evaluate(() => sessionStorage.setItem("__signed_out", "1"));
        const ms = await react(page, () => el.click(), P.page, [
          "/login",
          "Sign in",
        ]);
        const told = wrote("POST", "/auth/v1/logout");
        must(
          told.length === 1 && told[0].query.scope === "global",
          `what the server was told: ${JSON.stringify(told.map((r) => r.query))}`
        );
        must(
          !(await page.evaluate(
            (key) => localStorage.getItem(key),
            STORAGE_KEY
          )),
          "this browser is still signed in"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "sign out of every device?",
  "when the server cannot be told, nothing changes and it says so",
  async () => {
    // Signing out here first would leave the person believing their other
    // devices had been signed out too.
    await everyDevice({ fail: /auth\/v1\/logout/ });
    await dialog().getByRole("button", { name: "Sign out everywhere" }).click();
    await toastSays("Couldn't sign out of every device.");
    await sleep(300);
    must(
      pathOf(page) === "/settings" &&
        !!(await page.evaluate(
          (key) => localStorage.getItem(key),
          STORAGE_KEY
        )) &&
        (await dialog().count()) === 0,
      "it signed out here, or left the dialog up"
    );
  }
);
await state(
  page,
  "settings, with deletion allowed",
  () => at("/settings", { deletion: true }),
  [["button | Delete my account", opens("Delete your account?")]],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/, ...SETTINGS_OWN]) }
);
const deleting = async () => {
  await at("/settings", { deletion: true });
  await page.getByRole("button", { name: "Delete my account" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "delete your account?",
  deleting,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          wrote("POST", "/rpc/user_delete_own_account").length === 0,
          "the account was deleted anyway"
        );
        return ms;
      },
    ],
    [
      "button | Delete everything",
      async (el) => {
        await page.evaluate(() => {
          window.__paths = [];
          const look = () => {
            if (window.__paths.at(-1) !== location.pathname)
              window.__paths.push(location.pathname);
            requestAnimationFrame(look);
          };
          look();
        });
        const ms = await react(
          page,
          () => el.click(),
          () => location.pathname === "/"
        );
        await sleep(500);
        const paths = await page.evaluate(() => window.__paths);
        must(
          !paths.includes("/login") && pathOf(page) === "/",
          `on the way out the address went ${paths.join(" then ")}`
        );
        must(
          (await page.evaluate(() =>
            sessionStorage.getItem("lumi:return-to")
          )) === null,
          "Settings was kept as the page to come back to"
        );
        must(
          wrote("POST", "/rpc/user_delete_own_account").length === 1,
          "the request to delete was not sent"
        );
        must(
          mock.asked(
            (r) => r.method === "GET" && r.path.endsWith("/rest/v1/files")
          ).length >= 1,
          "the stored files were not looked up first"
        );
        await toastSays("Your account and everything in it has been deleted.");
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "delete your account?",
  "if it fails, it says so and nothing is signed out",
  async () => {
    await at("/settings", {
      deletion: true,
      behave: { fail: /rpc\/user_delete_own_account/ },
    });
    await page.getByRole("button", { name: "Delete my account" }).click();
    await dialog().getByRole("button", { name: "Delete everything" }).click();
    await toastSays(
      "Couldn't delete the account. Try again, or write to support."
    );
    await sleep(400);
    must(
      pathOf(page) === "/settings" && (await dialog().count()) === 0,
      "it left Settings, or the dialog stayed"
    );
  }
);

/* ── Help and feedback ────────────────────────────────────────────────── */
await state(
  page,
  "help",
  () => at("/support"),
  [
    [
      /^link \| support@studywithlumi\.com$/,
      async (el) =>
        must(
          (await el.getAttribute("href")) ===
            "mailto:support@studywithlumi.com",
          "wrong address"
        ),
    ],
    [
      /^radio \| (A question|A problem|An idea)$/,
      async (el, { name }) => {
        await el.click();
        must(
          (
            await page
              .locator('main [role="radio"][aria-checked="true"]')
              .allInnerTexts()
          ).join() === name,
          "not the one choice marked"
        );
      },
      { each: true },
    ],
    [
      "input:text | Subject",
      async (el) => {
        await el.fill("Cards not saving");
        must(
          (await el.inputValue()) === "Cards not saving" &&
            (await el.getAttribute("maxlength")) === "140",
          "typing did not land, or there is no length limit"
        );
      },
    ],
    [
      "textarea | Message",
      async (el) => {
        await el.fill("I made ten cards and five are missing.");
        must(
          (await el.inputValue()).startsWith("I made ten"),
          "typing did not land"
        );
      },
    ],
    [
      "button | Send message",
      async (el) => {
        await el.click();
        await page
          .getByText("Add a subject and a few words about it.")
          .waitFor({ timeout: 3000 });
        must(
          wrote("POST", "/rest/v1/support_tickets").length === 0,
          "an empty message was sent"
        );
        await page.getByRole("radio", { name: "A problem" }).click();
        await page
          .getByLabel("Subject", { exact: true })
          .fill("Cards not saving");
        await page
          .getByLabel("Message", { exact: true })
          .fill("I made ten cards and five are missing.");
        const ms = await react(
          page,
          () => el.click(),
          P.toast,
          "Sent. Thanks for writing in."
        );
        const sent =
          wrote("POST", "/rest/v1/support_tickets")[0]?.body?.[0] ??
          wrote("POST", "/rest/v1/support_tickets")[0]?.body;
        must(
          sent &&
            sent.category === "bug" &&
            sent.subject === "Cards not saving" &&
            sent.message === "I made ten cards and five are missing." &&
            sent.email === "admin@example.test",
          `what was sent: ${JSON.stringify(sent)}`
        );
        must(
          (await page.getByLabel("Subject", { exact: true }).inputValue()) ===
            "" &&
            (await page.getByLabel("Message", { exact: true }).inputValue()) ===
              "",
          "the form was not emptied"
        );
        // And the support inbox is asked to have it, once, by its id.
        const saved = mock.tables.support_tickets.find(
          (x) => x.subject === "Cards not saving"
        );
        for (let i = 0; i < 30; i++) {
          if (mock.asked((r) => r.path === "/api/support").length) break;
          await sleep(100);
        }
        const mailed = mock.asked((r) => r.path === "/api/support");
        must(
          mailed.length === 1 && mailed[0].body?.id === saved?.id,
          `the support inbox was asked ${mailed.length} times, for ${mailed[0]?.body?.id}`
        );
        must(
          /Your messages[\s\S]*Cards not saving[\s\S]*Received/.test(
            await page.locator("main").innerText()
          ),
          "the message is not listed as received"
        );
        return ms;
      },
    ],
    legalTests(page, "/support", "Help and feedback"),
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await extra(
  "help",
  "Your messages is open the first time, folds with its heading, and is left the way it was on the next visit",
  async () => {
    mock.reset({});
    mock.tables.support_tickets.push({
      id: "mine",
      user_id: USER,
      email: "admin@example.test",
      category: "bug",
      subject: "Cards not saving",
      message: "I made ten cards and five are missing.",
      status: "open",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    });
    await freshStart(page);
    await page.goto(BASE + "/support");
    const fold = page.getByRole("button", { name: /^Your messages 1$/ });
    await fold.waitFor({ timeout: 8000 });
    const listed = () => page.getByText("Cards not saving").isVisible();
    must(
      (await fold.getAttribute("aria-expanded")) === "true" && (await listed()),
      "it does not start open"
    );
    await fold.click();
    must(
      (await fold.getAttribute("aria-expanded")) === "false" &&
        !(await listed()),
      "it did not fold"
    );
    await page.reload();
    await fold.waitFor({ timeout: 8000 });
    must(
      (await fold.getAttribute("aria-expanded")) === "false" &&
        !(await listed()),
      "it opened again on the next visit"
    );
    await fold.click();
    must(await listed(), "it did not open again");
  }
);
await extra(
  "help",
  "if it cannot be sent, it says so and keeps what was written",
  async () => {
    await at("/support", { behave: { fail: /POST .*support_tickets/ } });
    await page.getByLabel("Subject", { exact: true }).fill("Kept");
    await page
      .getByLabel("Message", { exact: true })
      .fill("Still here after the failure.");
    await page.getByRole("button", { name: "Send message" }).click();
    await page
      .getByText("Couldn't send that. Check your connection and try again.")
      .waitFor({ timeout: 4000 });
    must(
      (await page.getByLabel("Message", { exact: true }).inputValue()) ===
        "Still here after the failure.",
      "the message was thrown away"
    );
  }
);

/* ── Admin ────────────────────────────────────────────────────────────── */
const ADMIN_TABS = [/^tab \| /];
await state(
  page,
  "admin: overview",
  () => at("/admin"),
  [
    [
      /^tab \| Overview$/,
      async (el) =>
        must(
          (await el.getAttribute("aria-selected")) === "true",
          "Overview is not the tab shown first"
        ),
    ],
    [
      /^tab \| People( \d+)?$/,
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            location.search === "?tab=people" &&
            !!document.querySelector("main table")
        ),
    ],
    [
      /^tab \| Messages( \d+)?$/,
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            location.search === "?tab=messages" &&
            document.body.innerText.includes("Message 1")
        ),
    ],
    [
      /^tab \| Controls$/,
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            location.search === "?tab=controls" &&
            !!document.querySelector('[role="switch"]')
        ),
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);

const PEOPLE = "/admin?tab=people";
/** The line under the filters: "12 people", or "3 of 12 match" when a
 *  search or a filter has narrowed the list. It is always there, so that the
 *  table under it does not move as the narrowing comes and goes. */
const statusLine = async () =>
  (await page.locator('main p [role="status"]').first().innerText()).trim();
const matchLine = async () => {
  const said = await statusLine();
  return /^\d+ of \d+ match$/.test(said) ? said : "";
};
/** How many people the table lists, as "12 people", checked against what
 *  the line says. */
const countLine = async () => {
  const listed = await page.locator("main tbody tr").count();
  const said = await statusLine();
  if (Number(said.match(/\d+/)?.[0]) !== listed)
    return `"${said}" beside ${listed} rows`;
  return `${listed} ${listed === 1 ? "person" : "people"}`;
};
const tableTop = () =>
  page.evaluate(() =>
    Math.round(document.querySelector("main table").getBoundingClientRect().top)
  );
const firstRow = () => page.locator("main tbody tr").first().innerText();
const SELECTS = {
  Joined: {
    first: "Joined any time",
    key: "joined",
    options: [
      ["Joined any time", null, 12],
      ["Joined today", "1", 1],
      ["Last 7 days", "7", 3],
      ["Last 30 days", "30", 10],
    ],
  },
  Role: {
    first: "Everyone",
    key: "role",
    options: [
      ["Everyone", null, 12],
      ["Admins", "admin", 1],
      ["Members", "member", 11],
    ],
  },
  Region: {
    first: "All regions",
    key: "region",
    options: [
      ["All regions", null, 12],
      ["India", "India", 4],
      ["United Kingdom", "United Kingdom", 4],
      ["United States", "United States", 4],
    ],
  },
  Sort: {
    first: "Newest first",
    key: "sort",
    options: [
      ["Newest first", null, "Person 0"],
      ["Oldest first", "oldest", "Person 11"],
      ["By name", "name", "Person 0"],
      // The first with the most (two), in the list's own order.
      ["Most classes", "classes", "Person 2"],
      ["Most files", "files", "Person 1"],
      ["Most storage", "storage", "Person 11"],
      // Every other person has cost something this week (see the mock).
      ["Most AI", "ai", "Person 10"],
    ],
  },
};
await state(
  page,
  "admin: people",
  () => at(PEOPLE, {}, "main table"),
  [
    [
      "input:text | Find by name or email",
      async (el) => {
        const startedAt = await tableTop();
        const ms = await react(
          page,
          () => el.fill("person1"),
          () =>
            document.querySelectorAll("main tbody tr").length === 3 &&
            new URLSearchParams(location.search).get("q") === "person1"
        );
        must(
          (await countLine()) === "3 people",
          `the line says ${await countLine()}`
        );
        must(
          (await tableTop()) === startedAt,
          `narrowing the list moved the table from ${startedAt}px to ${await tableTop()}px`
        );
        must(
          (await matchLine()) === "3 of 12 match",
          `narrowed, the page says "${await matchLine()}"`
        );
        await el.fill("nobody at all");
        await sleep(200);
        must(
          (await countLine()) === "0 people",
          "a search with no match still lists people"
        );
        // The cross in the box clears it.
        await page.getByRole("button", { name: "Clear the search" }).click();
        await sleep(200);
        must(
          (await countLine()) === "12 people" &&
            pathOf(page) === PEOPLE &&
            (await el.inputValue()) === "",
          "the cross did not bring everyone back"
        );
        must(
          (await statusLine()) === "12 people",
          `with everyone listed the line says "${await statusLine()}"`
        );
        // The table has not moved through any of it: the line is always
        // there, whatever it says.
        must(
          (await tableTop()) === startedAt,
          `the table moved from ${startedAt}px to ${await tableTop()}px`
        );
        // The search takes the width of the page; the filters and the export
        // share the line under it.
        const laid = await page.evaluate(() => {
          const box = (el) => el.getBoundingClientRect();
          const search = box(
            document.querySelector(
              'main input[aria-label="Find by name or email"]'
            )
          );
          const column = box(document.querySelector("main .page-column"));
          const tops = [...document.querySelectorAll("main button")]
            .filter((b) =>
              /^(Joined any time|Everyone|All regions|Newest first|Export CSV)$/.test(
                b.textContent.trim()
              )
            )
            .map((b) => Math.round(box(b).top));
          const csv = box(
            [...document.querySelectorAll("main button")].find(
              (b) => b.textContent.trim() === "Export CSV"
            )
          );
          return {
            full: Math.abs(search.width - column.width) < 1,
            under: tops.every((t) => t > search.top),
            lines: new Set(tops).size,
            // Export CSV at the far end of its line; on a phone, where it
            // wraps to a line of its own, at the start of it like the rest.
            csvAtRight:
              innerWidth < 640
                ? Math.abs(column.left - csv.left) < 1
                : Math.abs(column.right - csv.right) < 1,
          };
        });
        must(
          laid.full && laid.under && laid.csvAtRight,
          `the search is not the full width above the filters, or Export CSV is not where it belongs: ${JSON.stringify(laid)}`
        );
        return ms;
      },
    ],
    [
      /^button \| (Joined|Role|Region|Sort): /,
      async (el, { name }) => {
        const ms = await react(page, () => el.click(), P.menu);
        const which = name.split(":")[0];
        const labels = (
          await page.getByRole("menuitemradio").allInnerTexts()
        ).map((t) => t.trim());
        must(
          JSON.stringify(labels) ===
            JSON.stringify(SELECTS[which].options.map((o) => o[0])),
          `the choices are ${labels.join(", ")}`
        );
        must(
          (
            await page
              .locator('[role="menuitemradio"][aria-checked="true"]')
              .innerText()
          ).trim() === SELECTS[which].first,
          "the current choice is not the one marked"
        );
        return ms;
      },
      { each: true },
    ],
    [
      "button | Export CSV",
      async (el) => {
        const [dl] = await Promise.all([
          page.waitForEvent("download", { timeout: 6000 }),
          el.click(),
        ]);
        must(
          /^lumi-people-\d{4}-\d{2}-\d{2}\.csv$/.test(dl.suggestedFilename()),
          `saved as ${dl.suggestedFilename()}`
        );
        const lines = fs.readFileSync(await dl.path(), "utf8").split("\n");
        must(
          lines[0] ===
            "Name,Email,Region,Admin,Pro,Blocked,Joined,Classes,Files,Storage,Last active" &&
            lines.length === 13 &&
            lines[1].startsWith(
              "Person 0,person0@example.test,United States,Yes,No,No,"
            ),
          `the file starts: ${lines.slice(0, 2).join(" / ")} (${lines.length} lines)`
        );
      },
    ],
    [
      /^button \| Options for person\d+@example\.test$/,
      async (el, { name }) => {
        const ms = await react(page, () => el.click(), P.menu);
        const items = (await page.getByRole("menuitem").allInnerTexts()).map(
          (t) => t.trim()
        );
        must(
          JSON.stringify(items) ===
            JSON.stringify([
              "Put on Pro",
              "Give back this week",
              ...(name.includes("person0@")
                ? ["Remove admin access"]
                : ["Make admin", "Block"]),
              "Delete account",
            ]),
          `the menu offers ${items.join(", ")}`
        );
        const box = await page.getByRole("menu").boundingBox();
        const view = page.viewportSize();
        must(
          box.x >= 0 && box.x + box.width <= view.width + 1,
          "the menu runs off the side of the screen"
        );
        return ms;
      },
      { each: true },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/, ...ADMIN_TABS]) }
);
for (const [which, spec] of Object.entries(SELECTS)) {
  const openSelect = async () => {
    await at(PEOPLE, {}, "main table");
    await page.getByRole("button", { name: new RegExp(`^${which}: `) }).click();
    await page.getByRole("menu").waitFor();
    await sleep(200);
  };
  await state(
    page,
    `admin: people, the ${which} choices`,
    openSelect,
    [
      [
        new RegExp(`^button \\| ${which}: `),
        (el) => react(page, () => el.click(), P.noMenu),
      ],
      ...spec.options.map(([label, value, expect]) => [
        `menuitemradio | ${label}`,
        async (el) => {
          const ms = await react(
            page,
            () => el.click(),
            ([w, l]) =>
              !document.querySelector('[role="menu"]') &&
              [...document.querySelectorAll("main button")].some(
                (b) => b.getAttribute("aria-label") === `${w}: ${l}`
              ),
            [which, label]
          );
          await sleep(150);
          must(
            new URLSearchParams(new URL(page.url()).search).get(spec.key) ===
              value,
            `the address has ${spec.key}=${new URLSearchParams(new URL(page.url()).search).get(spec.key)}`
          );
          if (typeof expect === "number")
            must(
              (await countLine()) ===
                `${expect} ${expect === 1 ? "person" : "people"}`,
              `the line says ${await countLine()}`
            );
          else
            must(
              (await firstRow()).startsWith(expect),
              `the first row is ${(await firstRow()).slice(0, 30)}`
            );
          return ms;
        },
      ]),
    ],
    { ignore: [] }
  );
}
await extra(
  "admin: people",
  "Export CSV saves the people being shown, not everyone",
  async () => {
    await at(PEOPLE + "&role=admin", {}, "main table");
    const [dl] = await Promise.all([
      page.waitForEvent("download", { timeout: 6000 }),
      page.getByRole("button", { name: "Export CSV" }).click(),
    ]);
    must(
      fs.readFileSync(await dl.path(), "utf8").split("\n").length === 2,
      "the file does not hold just the one admin"
    );
  }
);

const rowMenu = (who) => async () => {
  await at(PEOPLE, {}, "main table");
  await page
    .getByRole("button", { name: `Options for ${who}@example.test` })
    .click();
  await page.getByRole("menu").waitFor();
  await sleep(200);
};
await state(
  page,
  "admin: a person's menu",
  rowMenu("person1"),
  [
    [
      "button | Options for person1@example.test",
      (el) => react(page, () => el.click(), P.noMenu),
    ],
    [
      "menuitem | Put on Pro",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noMenu);
        const sent = () =>
          mock.asked(
            (r) =>
              r.path.endsWith("/rpc/admin_set_user_pro") &&
              r.body?.make_pro === true
          ).length;
        for (let i = 0; i < 40 && sent() !== 1; i++) await sleep(100);
        must(sent() === 1, `put on Pro was sent ${sent()} times`);
        return ms;
      },
    ],
    ["menuitem | Make admin", opens("Make this person an admin?")],
    [
      "menuitem | Give back this week",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noMenu);
        await toastSays("person1@example.test hasn't used any");
        must(
          mock.asked(
            (r) => r.path === "/api/stats" && r.body?.giveBack === "u1"
          ).length === 1,
          "the week was not asked back for person1"
        );
        return ms;
      },
    ],
    ["menuitem | Block", opens("Block this account?")],
    ["menuitem | Delete account", opens("Delete this account?")],
  ],
  { ignore: [] }
);
await extra(
  "admin: a person's menu",
  "blocking asks first, marks the person and offers to unblock them, and unblocking does it at once",
  async () => {
    // The menu is opened again in place: rowMenu loads the page afresh,
    // and the test's database with it, which would undo the block.
    const openHere = async () => {
      await page
        .getByRole("button", { name: "Options for person2@example.test" })
        .click();
      await page.getByRole("menu").waitFor();
      await sleep(200);
    };
    await rowMenu("person2")();
    await page.getByRole("menuitem", { name: "Block" }).click();
    await dialog().getByRole("button", { name: "Block" }).click();
    await toastSays("person2@example.test is blocked.");
    const blocked = () =>
      mock.asked(
        (r) =>
          r.path.endsWith("/rpc/admin_set_user_blocked") &&
          r.body?.target_user_id === "u2"
      );
    must(
      blocked().length === 1 && blocked()[0].body.make_blocked === true,
      "the block was not sent once"
    );
    must(
      /Person 2, blocked/.test(await page.locator("main table").innerText()),
      "the row does not say the person is blocked"
    );
    await openHere();
    await page.getByRole("menuitem", { name: "Unblock" }).click();
    await toastSays("person2@example.test is unblocked.");
    must(
      blocked().length === 2 && blocked()[1].body.make_blocked === false,
      "the unblock was not sent at once"
    );
    // Giving back to someone who used some says it was given back.
    await openHere();
    await page.getByRole("menuitem", { name: "Give back this week" }).click();
    await toastSays("person2@example.test has this week's allowance back.");
  }
);
await extra(
  "admin: people",
  "every value is shown in full, and the table is the same width on every page and for every search and filter",
  async () => {
    mock.reset({ people: 45 });
    // The longest name and address are on page 2: page 1 must make room
    // for them all the same.
    mock.tables.__people[30].email =
      "a.very.long.address.for.someone.at.a.university@students.example-university.test";
    mock.tables.__people[30].full_name =
      "Someone With A Rather Long Name Indeed, Truly";
    await freshStart(page);
    await page.goto(BASE + PEOPLE);
    await page.locator("main table").waitFor({ timeout: 10000 });
    await sleep(400);
    const widths = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main table thead th")].map(
          (th) => th.getBoundingClientRect().width
        )
      );
    const cut = () =>
      page.evaluate(
        () =>
          [
            ...document.querySelectorAll("main tbody td, main tbody td span"),
          ].filter((el) => el.scrollWidth > el.clientWidth + 1).length
      );
    const first = await widths();
    // The rows that set the widths take no room under the table.
    const under = await page.evaluate(
      () =>
        document.querySelector("main table tfoot").getBoundingClientRect()
          .height
    );
    must(under < 2, `the hidden rows leave ${under}px under the table`);
    // The same to within a pixel: a fraction of one is rounding, not a move.
    const same = (now) =>
      now.length === first.length &&
      now.every((w, k) => Math.abs(w - first[k]) < 1);
    must((await cut()) === 0, "a value on page 1 is cut short");
    await page.getByRole("button", { name: "Next" }).click();
    await sleep(300);
    must(same(await widths()), "the columns moved on page 2");
    must((await cut()) === 0, "a value on page 2 is cut short");
    await page.getByLabel("Find by name or email").fill("person1");
    await sleep(300);
    must(same(await widths()), "the columns moved for a search");
    await page.getByRole("button", { name: "Clear the search" }).click();
    await page.getByRole("button", { name: /^Role: / }).click();
    await page.getByRole("menuitemradio", { name: "Admins" }).click();
    await sleep(300);
    must(same(await widths()), "the columns moved for a filter");
  }
);
await extra(
  "admin: people",
  "each person's tokens are asked for in one request and shown in their column, which is always there, at 0 when they cannot be read",
  async () => {
    // Opened here, not with `at`, which empties the log of requests once
    // the page has settled: the use is asked for before that.
    mock.reset({});
    await freshStart(page);
    await page.goto(BASE + PEOPLE);
    await page.locator("main table").waitFor({ timeout: 10000 });
    for (let i = 0; i < 40; i++) {
      if (
        mock.asked((r) => r.path === "/api/stats" && Array.isArray(r.body?.use))
          .length
      )
        break;
      await sleep(100);
    }
    must(
      mock.asked((r) => r.path === "/api/stats" && Array.isArray(r.body?.use))
        .length === 1,
      "use was not asked for once"
    );
    await page
      .locator("main tbody")
      .getByText("16,500")
      .waitFor({ timeout: 5000 });
    const header = () => page.locator("main table thead").innerText();
    must(/\bTokens\b/.test(await header()), "there is no Tokens column");
    // No store to read them from (as on a machine with none): the column
    // stays, with everyone at 0, and it is never drawn without it first.
    mock.reset({ behave: { fail: /POST \/api\/stats/ } });
    await freshStart(page);
    await page.goto(BASE + PEOPLE);
    await page.locator("main table").waitFor({ timeout: 10000 });
    must(
      /\bTokens\b/.test(await header()),
      "the column is missing before the figures"
    );
    await sleep(3000);
    must(
      /\bTokens\b/.test(await header()),
      "the column went when nothing could be read"
    );
    const cells = await page
      .locator("main table tbody tr")
      .evaluateAll((rows) =>
        rows.map((r) => r.querySelectorAll("td")[r.cells.length - 2].innerText)
      );
    must(
      cells.length > 0 && cells.every((c) => c.trim() === "0"),
      `the column reads ${cells.join(", ")}`
    );
  }
);
await extra(
  "admin: a person's menu",
  "it is drawn whole beside the first person and the last, shadow and all",
  async () => {
    // The table scrolls sideways, and a box that scrolls cuts off what is
    // drawn outside it. Drawn in place, the menu beside the last person was
    // hidden under the table's bottom edge, all but a sliver, and every
    // menu lost its shadow on the right. It is drawn over the page instead.
    for (const who of ["person0", "person11"]) {
      await rowMenu(who)();
      await sleep(200);
      const drawn = await page.evaluate(() => {
        const menu = document.querySelector('[role="menu"]');
        const button = document.querySelector(
          '[aria-haspopup="menu"][aria-expanded="true"]'
        );
        const box = menu.getBoundingClientRect();
        const at = button.getBoundingClientRect();
        let cutBy = "";
        for (
          let el = menu.parentElement;
          el && el !== document.body;
          el = el.parentElement
        ) {
          const style = getComputedStyle(el);
          if (
            /(auto|hidden|scroll|clip)/.test(style.overflowX + style.overflowY)
          )
            cutBy = el.tagName.toLowerCase();
        }
        const corners = [
          [box.left + 6, box.top + 6],
          [box.right - 6, box.top + 6],
          [box.left + 6, box.bottom - 6],
          [box.right - 6, box.bottom - 6],
        ];
        return {
          cutBy,
          hidden: corners.filter(([x, y]) => {
            const top = document.elementFromPoint(x, y);
            return !top || !menu.contains(top);
          }).length,
          inWindow:
            box.left >= 0 &&
            box.top >= 0 &&
            box.right <= innerWidth &&
            box.bottom <= innerHeight,
          linedUp: Math.abs(box.right - at.right) <= 1,
          clear: box.top >= at.bottom || box.bottom <= at.top,
        };
      });
      must(
        !drawn.cutBy &&
          drawn.hidden === 0 &&
          drawn.inWindow &&
          drawn.linedUp &&
          drawn.clear,
        `beside ${who} the menu is ${JSON.stringify(drawn)}`
      );
      // And it can be used: the item at the bottom is the one that was cut.
      await page.getByRole("menuitem", { name: "Delete account" }).click();
      await dialog().waitFor({ timeout: 3000 });
      await page.keyboard.press("Escape");
      await dialog().waitFor({ state: "detached", timeout: 3000 });
    }
  }
);
await extra(
  "admin: a person's menu",
  "the arrow keys move through it, Escape hands the keyboard back, and it goes away when the page moves",
  async () => {
    await rowMenu("person5")();
    await page.keyboard.press("ArrowDown");
    const first = await page.evaluate(() =>
      document.activeElement?.textContent?.trim()
    );
    await page.keyboard.press("ArrowDown");
    const second = await page.evaluate(() =>
      document.activeElement?.textContent?.trim()
    );
    must(
      first === "Put on Pro" && second === "Give back this week",
      `the arrows went to "${first}" then "${second}"`
    );
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached", timeout: 3000 });
    must(
      (await page.evaluate(() =>
        document.activeElement?.getAttribute("aria-label")
      )) === "Options for person5@example.test",
      "the keyboard did not go back to the button"
    );
    // It is pinned to the screen and its button is not, so it does not
    // stay behind when the page is scrolled. What counts is the button
    // moving, not word of a scroll: something else on the page scrolling
    // leaves it alone. (Any scroll used to close it, and a browser reports
    // a scroll a moment late, so the page bringing a button into view for
    // the press shut the menu as it opened: at phone size, every time.)
    await rowMenu("person5")();
    await page.evaluate(() =>
      document.querySelector("main").dispatchEvent(new Event("scroll"))
    );
    await sleep(300);
    must(
      (await page.getByRole("menu").count()) === 1,
      "a scroll that did not move its button closed the menu"
    );
    const moved = await page.evaluate(() => {
      const before = window.scrollY;
      window.scrollBy(0, before > 60 ? -60 : 60);
      return Math.abs(window.scrollY - before);
    });
    must(moved > 1, "the page has no room to scroll, so nothing was tested");
    await page.getByRole("menu").waitFor({ state: "detached", timeout: 3000 });
  }
);
await extra(
  "admin: a person's menu",
  "the Tab key goes from its button through its items, and going on past either end puts it away",
  async () => {
    // The menu is drawn at the end of the page, not after its button, so
    // left to the browser Tab would never find it, and would leave it for
    // the top of the page with the menu still open.
    const name = "Options for person5@example.test";
    const on = () =>
      page.evaluate(() => {
        const a = document.activeElement;
        return a?.getAttribute("aria-label") || a?.textContent?.trim() || "";
      });
    await rowMenu("person5")();
    const went = [];
    for (const key of ["Tab", "Tab", "Shift+Tab", "Shift+Tab"]) {
      await page.keyboard.press(key);
      went.push(await on());
    }
    must(
      went.join(" > ") ===
        `Put on Pro > Give back this week > Put on Pro > ${name}`,
      `Tab, Tab, back, back went ${went.join(" > ")}`
    );
    must(
      (await page.getByRole("menu").count()) === 1,
      "the menu closed on the way"
    );
    // From the first of its five items, past the last.
    for (const key of ["Tab", "Tab", "Tab", "Tab", "Tab", "Tab"])
      await page.keyboard.press(key);
    await page.getByRole("menu").waitFor({ state: "detached", timeout: 3000 });
    // Where the keyboard goes from the button is the browser's own business.
    // It must not be left on something that is no longer there.
    must(
      await page.evaluate(() => {
        const a = document.activeElement;
        return (
          !!a &&
          a !== document.body &&
          a.isConnected &&
          !a.closest('[role="menu"]')
        );
      }),
      `past the last item the keyboard was left on "${await on()}"`
    );
    await rowMenu("person5")();
    await page.keyboard.press("Shift+Tab");
    await page.getByRole("menu").waitFor({ state: "detached", timeout: 3000 });
  }
);
await extra(
  "admin: a person's menu",
  "a button half out of sight keeps its whole menu in the window",
  async () => {
    // Only where the table is wider than the screen and scrolls sideways.
    if (!PHONE) return;
    await at(PEOPLE, {}, "main table");
    // The table is scrolled until a 12px strip of the button shows at its
    // right edge. The rest of the button is past it, and past the screen.
    const strip = await page.evaluate(() => {
      const button = document.querySelector(
        '[aria-label="Options for person5@example.test"]'
      );
      let box = button.parentElement;
      while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowX))
        box = box.parentElement;
      button.scrollIntoView({ block: "center", inline: "nearest" });
      box.scrollLeft = box.scrollWidth - box.clientWidth;
      const edge = box.getBoundingClientRect().right;
      box.scrollLeft -= edge - 12 - button.getBoundingClientRect().left;
      const now = button.getBoundingClientRect();
      return {
        x: edge - 6,
        y: (now.top + now.bottom) / 2,
        buttonRight: now.right,
        wide: innerWidth,
      };
    });
    must(
      strip.buttonRight > strip.wide - 8,
      `the button is not far enough out to tell (its right edge is at ${strip.buttonRight} of ${strip.wide})`
    );
    await sleep(250);
    await page.touchscreen.tap(strip.x, strip.y);
    await page.getByRole("menu").waitFor({ timeout: 3000 });
    await sleep(350);
    const menu = await page.evaluate(() => {
      const el = document.querySelector('[role="menu"]');
      const box = el.getBoundingClientRect();
      const shows = (x, y) => el.contains(document.elementFromPoint(x, y));
      return {
        left: box.left,
        right: box.right,
        wide: innerWidth,
        shows:
          shows(box.left + 6, box.top + 6) &&
          shows(box.right - 6, box.bottom - 6),
      };
    });
    must(
      menu.left >= 7.5 && menu.right <= menu.wide - 7.5 && menu.shows,
      `the menu is ${JSON.stringify(menu)}`
    );
    await page.keyboard.press("Escape");
    await page.getByRole("menu").waitFor({ state: "detached", timeout: 3000 });
  }
);
await state(
  page,
  "admin: an admin's menu",
  rowMenu("person0"),
  [["menuitem | Remove admin access", opens("Remove admin access?")]],
  {
    ignore: [
      /^button \| Options for/,
      /^menuitem \| (Delete account|Put on Pro|Give back this week)$/,
    ],
  }
);
const rowDialog = (who, item) => async () => {
  await rowMenu(who)();
  await page.getByRole("menuitem", { name: item }).click();
  await dialog().waitFor();
  await sleep(250);
};
const rowOf = (who) =>
  page.locator("main tbody tr").filter({ hasText: `${who}@example.test` });
await state(
  page,
  "admin: make this person an admin?",
  rowDialog("person1", "Make admin"),
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          wrote("POST", "/rpc/admin_set_user_admin").length === 0,
          "it was done anyway"
        );
        return ms;
      },
    ],
    [
      "button | Make admin",
      async (el) => {
        must(
          (await dialog().innerText()).includes(
            "person1@example.test will be able to see everyone's account details"
          ),
          "the dialog does not say what this allows"
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            [...document.querySelectorAll("main tbody tr")].some(
              (tr) =>
                tr.textContent.includes("person1@example.test") &&
                tr.textContent.includes(", admin")
            )
        );
        const sent = wrote("POST", "/rpc/admin_set_user_admin")[0]?.body;
        must(
          sent?.target_user_id === "u1" && sent?.make_admin === true,
          `what was sent: ${JSON.stringify(sent)}`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await state(
  page,
  "admin: remove admin access?",
  rowDialog("person0", "Remove admin access"),
  [
    ["button | Cancel", (el) => react(page, () => el.click(), P.noDialog)],
    [
      "button | Remove access",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            [...document.querySelectorAll("main tbody tr")].some(
              (tr) =>
                tr.textContent.includes("person0@example.test") &&
                !tr.textContent.includes(", admin")
            )
        );
        const sent = wrote("POST", "/rpc/admin_set_user_admin")[0]?.body;
        must(
          sent?.target_user_id === "u0" && sent?.make_admin === false,
          `what was sent: ${JSON.stringify(sent)}`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await state(
  page,
  "admin: delete this account?",
  rowDialog("person1", "Delete account"),
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          (await rowOf("person1").count()) === 1 &&
            wrote("POST", "/rpc/admin_delete_user").length === 0,
          "the account went anyway"
        );
        return ms;
      },
    ],
    [
      "button | Delete account",
      async (el) => {
        must(
          /person1@example\.test and everything in it \(1 class, .*The 1 file this person uploaded will stay in Supabase storage/s.test(
            await dialog().innerText()
          ),
          "the dialog does not say what goes and what stays"
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            ![...document.querySelectorAll("main tbody tr")].some((tr) =>
              tr.textContent.includes("person1@example.test")
            )
        );
        must(
          wrote("POST", "/rpc/admin_delete_user")[0]?.body?.target_user_id ===
            "u1",
          "the wrong account was named"
        );
        await toastSays("person1@example.test deleted.");
        must(
          (await countLine()) === "11 people",
          `the line says ${await countLine()}`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "admin: people",
  "your own row has no menu (you cannot remove yourself here), and a failed change says so",
  async () => {
    mock.reset({});
    await at(
      PEOPLE,
      { behave: { fail: /rpc\/admin_set_user_admin/ } },
      "main table"
    );
    must(
      (await page.locator("main tbody tr").count()) === 12 &&
        (await page.getByRole("button", { name: /^Options for/ }).count()) ===
          12,
      "the rows and their menus do not match"
    );
    await page
      .getByRole("button", { name: "Options for person2@example.test" })
      .click();
    await page.getByRole("menuitem", { name: "Make admin" }).click();
    await dialog().getByRole("button", { name: "Make admin" }).click();
    await toastSays("Couldn't change admin access. Try again.");
    must(
      !(await rowOf("person2").innerText()).includes(", admin"),
      "the row changed although the change failed"
    );
  }
);
const manyPeople = () => at(PEOPLE, { people: 45 }, "main table");
await state(
  page,
  "admin: people, more than one page",
  manyPeople,
  [
    [
      "button | Previous",
      async (el, { disabled }) =>
        must(disabled, "Previous is live on the first page"),
    ],
    [
      "button | Next",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            new URLSearchParams(location.search).get("page") === "2" &&
            document.body.innerText.includes("Page 2 of 3")
        );
        must(
          (await page.locator("main tbody tr").count()) === 20 &&
            (await firstRow()).startsWith("Person 20"),
          `page 2 starts with ${(await firstRow()).slice(0, 12)}`
        );
        must(
          (await page.getByText("Page 2 of 3, people 21 to 40").count()) === 1,
          "the page does not say which people it shows"
        );
        await page.getByRole("button", { name: "Next" }).click();
        await sleep(200);
        must(
          (await page.locator("main tbody tr").count()) === 5 &&
            (await page.getByRole("button", { name: "Next" }).isDisabled()) &&
            (await page.getByText("Page 3 of 3, people 41 to 45").count()) ===
              1,
          "the last page is wrong, or Next is still live on it"
        );
        await page.getByRole("button", { name: "Previous" }).click();
        await sleep(200);
        must(
          (await page.getByText("Page 2 of 3").count()) === 1,
          "Previous did not go back a page"
        );
        await page.reload();
        await page.locator("main table").waitFor();
        await settle(page);
        must(
          (await page.getByText("Page 2 of 3").count()) === 1,
          "the page of the list was lost on refresh"
        );
        await page.getByRole("button", { name: /^Role: / }).click();
        await page.getByRole("menuitemradio", { name: "Members" }).click();
        await sleep(250);
        must(
          (await page.getByText("Page 1 of 3").count()) === 1 &&
            !new URLSearchParams(new URL(page.url()).search).has("page"),
          "changing a filter did not go back to the first page"
        );
        return ms;
      },
    ],
  ],
  {
    ignore: NOT_ACCOUNT.concat([
      /^button \| (Test|Export CSV|Options for|Joined:|Role:|Region:|Sort:)/,
      /^input:text/,
      ...ADMIN_TABS,
    ]),
  }
);
await extra(
  "admin: people, more than one page",
  "Next and Previous start the new page at its top, in one step, and a change of order leaves the window where it was",
  async () => {
    await manyPeople();
    // Every frame from the press on is written down: where the window was,
    // and which page of the list was drawn. A frame showing the new page
    // anywhere but the top, or the old page at the top, is one somebody
    // would see: the new page arriving first and the jump after it, or the
    // other way round. A position between the two is the window scrolling
    // there instead of starting there.
    const turn = async (name, wanted) => {
      await page.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight)
      );
      await sleep(250);
      await page.evaluate(() => {
        window.__frames = [];
        window.__pressed = null;
        window.addEventListener(
          "click",
          () =>
            (window.__pressed = {
              t: performance.now(),
              y: Math.round(window.scrollY),
            }),
          { capture: true, once: true }
        );
        const line = () =>
          [...document.querySelectorAll("main span")]
            .map((s) => /^Page \d+ of \d+/.exec(s.textContent.trim())?.[0])
            .find(Boolean) ?? "";
        const tick = () => {
          window.__frames.push({
            t: performance.now(),
            y: Math.round(window.scrollY),
            line: line(),
          });
          if (window.__frames.length < 240) requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      await page.getByRole("button", { name, exact: true }).click();
      await page.getByText(wanted).waitFor({ timeout: 3000 });
      await sleep(350);
      const { pressed, frames } = await page.evaluate(() => ({
        pressed: window.__pressed,
        frames: window.__frames.filter((f) => f.t >= window.__pressed.t),
      }));
      must(
        pressed.y > 0,
        `the window was already at the top before ${name}, so nothing was tested`
      );
      const halfway = frames.filter((f) => (f.line === wanted) !== (f.y === 0));
      const between = frames.filter((f) => f.y !== 0 && f.y !== pressed.y);
      must(
        frames.some((f) => f.line === wanted) &&
          halfway.length === 0 &&
          between.length === 0,
        `${name}: of ${frames.length} frames, ${halfway.length} showed the new page away from the top or the old one at it, and ${between.length} were part-way there (from ${pressed.y}px: ${[...new Set(frames.map((f) => f.y))].join(", ")})`
      );
    };
    await turn("Next", "Page 2 of 3");
    await turn("Previous", "Page 1 of 3");
    await turn("Next", "Page 2 of 3");
    // Changing the order sends the list back to its first page, and that is
    // not a reason to move the window: the hand is on the filters, at the
    // top already. (Pressed in the page itself. The test tool scrolls what
    // it is about to press into the middle of the window when it likes.)
    await page.evaluate(() => window.scrollTo(0, 140));
    await sleep(200);
    const before = await page.evaluate(() => Math.round(window.scrollY));
    await page
      .getByRole("button", { name: /^Sort: / })
      .evaluate((el) => el.click());
    const oldest = page.getByRole("menuitemradio", { name: "Oldest first" });
    await oldest.waitFor();
    await oldest.evaluate((el) => el.click());
    await page.getByText("Page 1 of 3").waitFor({ timeout: 3000 });
    await sleep(300);
    const after = await page.evaluate(() => Math.round(window.scrollY));
    must(
      before > 100 && Math.abs(after - before) <= 1,
      `changing the order moved the window from ${before}px to ${after}px`
    );
  }
);

const MESSAGES = "/admin?tab=messages";
const tickets = () => page.locator("main ul > li h3").allInnerTexts();
await state(
  page,
  "admin: messages",
  () => at(MESSAGES, {}, "main h3"),
  [
    [
      /^radio \| (New|In progress|Resolved|All) \d+$/,
      async (el, { name: named }) => {
        // Each says how many it holds: "New 2".
        const [, name, held] = /^(.*) (\d+)$/.exec(named);
        await el.click();
        await sleep(200);
        const want = {
          New: [null, 2],
          "In progress": ["in_progress", 0],
          Resolved: ["resolved", 0],
          All: ["all", 2],
        }[name];
        must(
          new URLSearchParams(new URL(page.url()).search).get("show") ===
            want[0],
          `the address has show=${new URLSearchParams(new URL(page.url()).search).get("show")}`
        );
        must(
          (await tickets()).length === want[1] &&
            (want[1] > 0 ||
              (await page.getByText("Nothing here.").count()) === 1),
          `${(await tickets()).length} messages shown`
        );
        must(
          (await el.getAttribute("aria-checked")) === "true",
          "not marked as chosen"
        );
        must(
          Number(held) === want[1],
          `it says it holds ${held}, and shows ${want[1]}`
        );
      },
      { each: true },
    ],
    [
      /^link \| Find in People( #2)?$/,
      async (el, { id }) => {
        const n = id.endsWith("#2") ? 2 : 1;
        const ms = await react(
          page,
          () => el.click(),
          () => !!document.querySelector("main table")
        );
        must(
          new URLSearchParams(new URL(page.url()).search).get("q") ===
            `person${n}@example.test` &&
            (await page.getByLabel("Find by name or email").inputValue()) ===
              `person${n}@example.test`,
          "People did not open on the sender"
        );
        return ms;
      },
      { each: true },
    ],
    [
      /^button \| Give back this week( #2)?$/,
      async (el, { id }) => {
        const n = id.endsWith("#2") ? 2 : 1;
        // The test's server has nothing to give back to person1, and gives
        // person2 their week back.
        const ms = await react(
          page,
          () => el.click(),
          P.toast,
          n === 1
            ? "person1@example.test hasn't used any"
            : "person2@example.test has this week's allowance back"
        );
        must(
          mock.asked(
            (r) => r.path === "/api/stats" && r.body?.giveBack === `u${n}`
          ).length === 1,
          `the week was not asked back for person${n}`
        );
        return ms;
      },
      { each: true },
    ],
    [
      /^button \| Block( #2)?$/,
      async (el) =>
        react(page, () => el.click(), P.dialog, "Block this account?"),
      { each: true },
    ],
    [
      /^button \| New( #2)?$/,
      async (el) => {
        await el.click();
        await sleep(250);
        must(
          wrote("PATCH", "/rest/v1/support_tickets").length === 0 &&
            (await tickets()).length === 2,
          "pressing the status it already has changed something"
        );
      },
      { each: true },
    ],
    [
      /^button \| In progress( #2)?$/,
      async (el, { id }) => {
        const which = id.endsWith("#2") ? "t2" : "t1";
        const ms = await react(
          page,
          () => el.click(),
          () => document.querySelectorAll("main ul > li h3").length === 1
        );
        await sleep(200);
        const sent = wrote("PATCH", "/rest/v1/support_tickets")[0];
        must(
          sent?.query.id === `eq.${which}` &&
            sent?.body.status === "in_progress",
          `what was sent: ${JSON.stringify([sent?.query, sent?.body])}`
        );
        must(
          (
            await page.getByRole("tab", { name: /^Messages/ }).innerText()
          ).replace(/\s+/g, " ") === "Messages 1",
          "the count on the tab did not follow"
        );
        return ms;
      },
      { each: true },
    ],
    [
      /^button \| Resolved( #2)?$/,
      async (el, { id }) => {
        const ms = await react(
          page,
          () => el.click(),
          () => document.querySelectorAll("main ul > li h3").length === 1
        );
        await sleep(200);
        must(
          wrote("PATCH", "/rest/v1/support_tickets")[0]?.body.status ===
            "resolved",
          "the wrong status was sent"
        );
        await page.getByRole("radio", { name: "Resolved" }).click();
        await sleep(200);
        must(
          (await tickets()).join() ===
            (id.endsWith("#2") ? "Message 2" : "Message 1"),
          "it is not under Resolved now"
        );
        return ms;
      },
      { each: true },
    ],
    [
      /^link \| Reply by email( #2)?$/,
      async (el, { id }) => {
        const n = id.endsWith("#2") ? 2 : 1;
        must(
          (await el.getAttribute("href")) ===
            `mailto:someone${n}@example.test?subject=Re%3A%20Message%20${n}`,
          `it would write to ${await el.getAttribute("href")}`
        );
      },
      { each: true },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/, ...ADMIN_TABS]) }
);
await extra(
  "admin: messages",
  "a status that cannot be saved goes back, with a reason",
  async () => {
    await at(
      MESSAGES,
      { behave: { fail: /PATCH .*support_tickets/ } },
      "main h3"
    );
    await page.getByRole("button", { name: "Resolved" }).first().click();
    await toastSays("Couldn't update that message. Try again.");
    must(
      (await tickets()).length === 2,
      "the message stayed moved although the change failed"
    );
  }
);

const CONTROLS = "/admin?tab=controls";
const setting = (key) =>
  mock.tables.app_settings.find((r) => r.key === key)?.value;
const saved = () =>
  wrote("POST", "/rest/v1/app_settings").map((r) =>
    Array.isArray(r.body) ? r.body[0] : r.body
  );
await state(
  page,
  "admin: controls",
  () => at(CONTROLS, {}, '[role="switch"]'),
  [
    [
      "switch | Maintenance mode",
      async (el) => {
        must(
          (await el.getAttribute("aria-checked")) === "false",
          "it does not start off"
        );
        const ms = await react(
          page,
          () => el.click(),
          P.dialog,
          "Turn on maintenance mode?"
        );
        must(
          saved().length === 0 &&
            (await el.getAttribute("aria-checked")) === "false",
          "it was switched on before being confirmed"
        );
        return ms;
      },
    ],
    [
      "switch | Let people delete their own account",
      async (el) => {
        must(
          (await el.getAttribute("aria-checked")) === "false",
          "it does not show what is saved"
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document
              .querySelector('[role="switch"][aria-label^="Let people"]')
              .getAttribute("aria-checked") === "true"
        );
        await sleep(250);
        must(
          saved()[0]?.key === "account_deletion_enabled" &&
            saved()[0]?.value === true &&
            setting("account_deletion_enabled") === true,
          `what was saved: ${JSON.stringify(saved())}`
        );
        await page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: /Today/ })
          .first()
          .click();
        await page.locator("main h1").waitFor();
        await page.getByRole("button", { name: "Test", exact: true }).click();
        await page.getByRole("menuitem", { name: "Settings" }).click();
        await page.getByRole("heading", { name: "Settings" }).waitFor();
        must(
          (await page
            .getByRole("button", { name: "Delete my account" })
            .count()) === 1,
          "Settings did not pick the change up"
        );
        return ms;
      },
    ],
    [
      "switch | Pause Lumi",
      async (el) => {
        must(
          (await el.getAttribute("aria-checked")) === "false",
          "it does not start off"
        );
        const ms = await react(
          page,
          () => el.click(),
          P.dialog,
          "Pause Lumi for everyone?"
        );
        must(
          saved().length === 0 &&
            (await el.getAttribute("aria-checked")) === "false",
          "it was switched on before being confirmed"
        );
        await dialog().getByRole("button", { name: "Pause Lumi" }).click();
        await toastSays("Lumi is paused for everyone.");
        must(
          setting("ai_paused") === true,
          `what was saved: ${JSON.stringify(saved())}`
        );
        // And back on, at once, with nothing to confirm.
        await el.click();
        await toastSays("Lumi is back on.");
        must(setting("ai_paused") === false, "it did not switch back on");
        return ms;
      },
    ],
    [
      "switch | Let new people sign up",
      async (el) => {
        must(
          (await el.getAttribute("aria-checked")) === "true",
          "it does not start on"
        );
        const ms = await react(
          page,
          () => el.click(),
          P.dialog,
          "Close sign-ups?"
        );
        await dialog().getByRole("button", { name: "Close sign-ups" }).click();
        await toastSays("New accounts are closed.");
        must(
          setting("signups_open") === false,
          `what was saved: ${JSON.stringify(saved())}`
        );
        await el.click();
        await toastSays("New accounts are open.");
        must(setting("signups_open") === true, "it did not open again");
        return ms;
      },
    ],
    [
      "textarea | Announcement",
      async (el) => {
        must(
          await page.getByRole("button", { name: "Publish" }).isDisabled(),
          "Publish is live with nothing written"
        );
        await el.fill("Exams start Monday.");
        must(
          !(await page.getByRole("button", { name: "Publish" }).isDisabled()) &&
            (await el.getAttribute("maxlength")) === "400",
          "Publish did not come alive, or there is no length limit"
        );
      },
    ],
    [
      "button | Publish",
      async (el) => {
        await page.getByLabel("Announcement").fill("Exams start Monday.");
        const ms = await react(
          page,
          () => el.click(),
          P.toast,
          "Announcement published."
        );
        must(
          saved()[0]?.key === "announcement" &&
            saved()[0]?.value === "Exams start Monday.",
          `what was saved: ${JSON.stringify(saved())}`
        );
        const button = page
          .locator("main button")
          .filter({ hasText: /^(Update|Publish|Remove)$/ });
        must(
          (await button.innerText()).trim() === "Update" &&
            (await button.isDisabled()),
          "the button does not show it is published"
        );
        await page.getByLabel("Announcement").fill("");
        must(
          (await button.innerText()).trim() === "Remove" &&
            !(await button.isDisabled()),
          "emptying it does not offer Remove"
        );
        await button.click();
        await toastSays("Announcement removed.");
        must(setting("announcement") === "", "it was not removed");
        return ms;
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/, ...ADMIN_TABS]) }
);
const confirmMaintenance = async () => {
  await at(CONTROLS, {}, '[role="switch"]');
  await page.getByRole("switch", { name: "Maintenance mode" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "admin: turn on maintenance mode?",
  confirmMaintenance,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          saved().length === 0 &&
            (await page
              .getByRole("switch", { name: "Maintenance mode" })
              .getAttribute("aria-checked")) === "false",
          "it was switched on anyway"
        );
        return ms;
      },
    ],
    [
      "button | Turn it on",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document
              .querySelector('[role="switch"][aria-label="Maintenance mode"]')
              .getAttribute("aria-checked") === "true"
        );
        await sleep(300);
        must(
          saved()[0]?.key === "maintenance_mode" && saved()[0]?.value === true,
          `what was saved: ${JSON.stringify(saved())}`
        );
        must((await h1(page)) === "Admin", "the admin was shut out too");
        mock.log.length = 0;
        await page.getByRole("switch", { name: "Maintenance mode" }).click();
        await sleep(300);
        must(
          (await dialog().count()) === 0 &&
            saved()[0]?.value === false &&
            (await page
              .getByRole("switch", { name: "Maintenance mode" })
              .getAttribute("aria-checked")) === "false",
          "switching it off asked, or did not save"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "admin: controls",
  "a setting that cannot be saved goes back, with a reason",
  async () => {
    await at(
      CONTROLS,
      { behave: { fail: /POST .*app_settings/ } },
      '[role="switch"]'
    );
    await page.getByRole("switch", { name: /^Let people/ }).click();
    await toastSays("Couldn't save that setting. Try again.");
    must(
      (await page
        .getByRole("switch", { name: /^Let people/ })
        .getAttribute("aria-checked")) === "false",
      "the switch stayed on although nothing was saved"
    );
  }
);
await state(
  page,
  "admin, signed in without being one",
  () => at("/admin", { admin: false }),
  [
    [
      "link | Go to Today",
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            location.pathname === "/today" &&
            !!document.querySelector("main h1")
        ),
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
const heldOut = async (address = "/today") => {
  await at(address, { admin: false, maintenance: true });
  await page.getByRole("button", { name: "Try again" }).waitFor();
};
await state(
  page,
  "maintenance",
  heldOut,
  [
    [
      "button | Try again",
      async (el) => {
        must(
          (await h1(page)) === "Back in a little while",
          `the page says "${await h1(page)}"`
        );
        must(
          /Signed in as admin@example\.test/.test(
            await page.locator("main").innerText()
          ),
          "it does not say who is signed in"
        );
        // Still on: it says so, and the page stays as it is.
        const ms = await react(
          page,
          () => el.click(),
          P.text,
          "Still being worked on."
        );
        must(
          (await h1(page)) === "Back in a little while",
          "asking again took the page away"
        );
        // No answer: it says that instead.
        mock.set({ fail: /app_settings/ });
        await el.click();
        await page.getByText("Couldn't check.").waitFor({ timeout: 5000 });
        // Over: the app opens, at the address that was asked for.
        mock.set({ fail: null });
        mock.tables.app_settings.find(
          (row) => row.key === "maintenance_mode"
        ).value = false;
        await el.click();
        await page.getByRole("link", { name: "Start review" }).waitFor({
          timeout: 6000,
        });
        must(pathOf(page) === "/today", `it opened ${pathOf(page)}`);
        return ms;
      },
    ],
    ["button | Sign out", opens("Sign out?")],
  ],
  { ignore: [] }
);
await extra(
  "maintenance",
  "signing out from it leads to the sign-in screen, at any address",
  async () => {
    await heldOut("/no-such-page");
    await page.getByRole("button", { name: "Sign out" }).click();
    await dialog().getByRole("button", { name: "Sign out" }).click();
    await page.waitForFunction(
      () =>
        location.pathname === "/login" &&
        [...document.querySelectorAll("h1")].some((h) =>
          h.textContent.includes("Sign in")
        ),
      null,
      { timeout: 5000 }
    );
  }
);
await extra(
  "maintenance",
  "nothing but the holding page is drawn on the way to it, and an admin still gets in",
  async () => {
    // A visit that starts from "in maintenance", at an address the app does
    // not have: this used to show "There's no page here" for a moment.
    await heldOut();
    await watchHeadings();
    mock.set({ delay: 200 });
    for (const address of ["/signin", "/today", "/no-such-page"]) {
      await page.goto(BASE + address);
      await page.getByRole("button", { name: "Try again" }).waitFor();
      await sleep(300);
    }
    const seen = await headingsSeen();
    must(
      seen.length > 0 && seen.every((h) => h === "Back in a little while"),
      `on the way these were drawn: ${seen.join(" / ")}`
    );
    // The legal pages are for anyone, whatever the app is doing.
    await page.goto(BASE + "/privacy");
    await page.locator("h1").first().waitFor();
    must(/Privacy/.test(await h1(page)), `/privacy shows "${await h1(page)}"`);
    await at("/today", { admin: true, maintenance: true });
    must(
      (await h1(page)) !== "Back in a little while",
      "an admin is shut out as well"
    );
  }
);

/* ── Ask, with an account: the two switches, a failed answer, the allowance ── */
const chatJobs = () =>
  wrote("POST", "/api/chat")
    .map((r) => r.body)
    .filter((b) => b.job === "chat");
const openPlus = async (options) => {
  await at("/ask", options, "textarea");
  await page
    .getByRole("button", { name: "Add material or change how Lumi answers" })
    .click();
  await page.getByRole("menu").waitFor();
  await sleep(220);
};
const chip = (label) =>
  page.locator("main form").getByRole("button", { name: label });
await state(
  page,
  "ask (signed in): the + menu",
  () => openPlus({ pro: true }),
  [
    [
      "button | Add material or change how Lumi answers",
      (el) => react(page, () => el.click(), P.noMenu),
    ],
    [
      /^menuitem \| Attach files/,
      async (el) => {
        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser", { timeout: 5000 }),
          el.click(),
        ]);
        await chooser.setFiles(FILE("lecture.txt"));
        await page
          .getByRole("button", { name: "Remove lecture.txt" })
          .waitFor({ timeout: 5000 });
      },
    ],
    ["menuitem | Use class material", opens("What should Lumi read?")],
    [
      /^menuitem \| Search the web/,
      async (el) => {
        const said = (await el.innerText()).replace(/\s+/g, " ");
        must(
          /Off/.test(said) &&
            /For anything recent\. Uses more of this week's limit\./.test(
              said
            ) &&
            !/allowance|answers/.test(said),
          `the row says: ${said}`
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll("main form button")].some(
              (b) =>
                b.getAttribute("aria-label") === "Web search is on. Turn it off"
            )
        );
        await page
          .getByRole("button", {
            name: "Add material or change how Lumi answers",
          })
          .click();
        await page.getByRole("menu").waitFor();
        must(
          / On$/.test(
            (
              await page
                .getByRole("menuitem", { name: /^Search the web/ })
                .innerText()
            )
              .replace(/\s+/g, " ")
              .trim()
          ),
          "the menu does not show it is on"
        );
        return ms;
      },
    ],
    [
      /^menuitem \| Take more care/,
      async (el) => {
        const said = (await el.innerText()).replace(/\s+/g, " ");
        must(
          /Off/.test(said) &&
            /Slower, and uses a lot more of this week's limit\./.test(said) &&
            !/allowance|times/.test(said),
          `the row says: ${said}`
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll("main form button")].some(
              (b) =>
                b.getAttribute("aria-label") ===
                "Lumi is taking more care. Turn it off"
            )
        );
        await page
          .getByRole("button", {
            name: "Add material or change how Lumi answers",
          })
          .click();
        await page.getByRole("menu").waitFor();
        must(
          / On$/.test(
            (
              await page
                .getByRole("menuitem", { name: /^Take more care/ })
                .innerText()
            )
              .replace(/\s+/g, " ")
              .trim()
          ),
          "the menu does not show it is on"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
const bothOn = async () => {
  await openPlus({ pro: true });
  await page.getByRole("menuitem", { name: /^Search the web/ }).click();
  await page
    .getByRole("button", { name: "Add material or change how Lumi answers" })
    .click();
  await page.getByRole("menuitem", { name: /^Take more care/ }).click();
  await chip("Lumi is taking more care. Turn it off").waitFor();
  await sleep(200);
};
await state(
  page,
  "ask (signed in): web search and more care on",
  bothOn,
  [
    [
      "button | Web search is on. Turn it off",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            ![...document.querySelectorAll("main form button")].some((b) =>
              (b.getAttribute("aria-label") ?? "").startsWith(
                "Web search is on"
              )
            )
        );
        must(
          (await chip("Lumi is taking more care. Turn it off").count()) === 1,
          "it turned the other one off as well"
        );
        return ms;
      },
    ],
    [
      "button | Lumi is taking more care. Turn it off",
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            ![...document.querySelectorAll("main form button")].some((b) =>
              (b.getAttribute("aria-label") ?? "").startsWith(
                "Lumi is taking more care"
              )
            )
        ),
    ],
    [
      "textarea | Your question",
      async (el) => {
        await el.fill("What is osmosis?");
        const ms = await react(
          page,
          () => page.getByRole("button", { name: "Send" }).click(),
          () =>
            [
              ...document.querySelectorAll("main .group\\/user .rounded-card"),
            ].some((b) => b.textContent.trim() === "What is osmosis?")
        );
        await page
          .getByRole("button", { name: "Copy the answer" })
          .waitFor({ timeout: 8000 });
        const job = chatJobs()[0];
        must(
          job?.mode === "careful" && job?.webSearch === true,
          `what was asked for: mode ${job?.mode}, search ${job?.webSearch}`
        );
        must(
          (await chip("Web search is on. Turn it off").count()) === 1 &&
            (await chip("Lumi is taking more care. Turn it off").count()) === 1,
          "the switches went off after one message"
        );
        return ms;
      },
    ],
  ],
  {
    ignore: NOT_ACCOUNT.concat([
      /^button \| (Test|Past chats|Add material|Send)/,
      /^input:file/,
    ]),
  }
);
await extra(
  "ask (signed in)",
  "with neither switch on, an ordinary answer is asked for, and the chat is saved under a title",
  async () => {
    await at("/ask", { behave: { titleDelay: 1500 } }, "textarea");
    await page.getByLabel("Your question").fill("What is osmosis?");
    await page.getByRole("button", { name: "Send" }).click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .waitFor({ timeout: 8000 });
    const job = chatJobs()[0];
    must(
      job?.mode === "quick" &&
        job?.webSearch === false &&
        String(job?.messages?.at(-1)?.content).includes("What is osmosis?"),
      `what was asked for: ${JSON.stringify({ mode: job?.mode, webSearch: job?.webSearch, last: String(job?.messages?.at(-1)?.content).slice(0, 60) })}`
    );
    // The title takes a second and a half here: the next question must not wait for it.
    await page.getByLabel("Your question").fill("And in plants?");
    must(
      !(await page.getByRole("button", { name: "Send" }).isDisabled()),
      "Send is locked while the chat is being saved"
    );
    await page.waitForFunction(
      () =>
        document.querySelector("main h1")?.textContent.trim() ===
        "Osmosis, briefly",
      null,
      { timeout: 6000 }
    );
    const made = wrote("POST", "/rest/v1/conversations");
    must(
      made.length === 1 &&
        (made[0].body.title ?? made[0].body[0]?.title) === "Osmosis, briefly",
      "the chat was not saved once, under its title"
    );
  }
);
/* ── What a conversation sends ────────────────────────────────────────── */
// A question that got no answer, and a conversation long enough for its
// oldest turns to be folded into notes (src/features/ask/history.ts).

/** The conversation as it is saved. */
const chatSaved = () => {
  try {
    return JSON.parse(mock.tables.conversations.at(-1).messages_metadata);
  } catch {
    return null;
  }
};
/** Wait for something the app does in its own time (a save, the notes). */
const untilTrue = async (test, ms = 8000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (test()) return true;
    await sleep(100);
  }
  return false;
};
await extra(
  "ask (signed in)",
  "questions that did not get through are not answered later under another question, and each can still be tried again",
  async () => {
    // As it happened: two questions could not reach Lumi, and the next one
    // went out with both in front of it. The one reply answered all three.
    await at("/ask", {}, "textarea");
    const ask = async (text) => {
      mock.log.length = 0;
      await page.getByLabel("Your question").fill(text);
      await page.getByRole("button", { name: "Send" }).click();
    };
    // What the student said, in the conversation the last question went
    // out with.
    const sent = () =>
      (
        mock
          .asked((r) => r.path === "/api/chat" && r.body?.job === "chat")
          .at(-1)?.body?.messages ?? []
      )
        .filter((m) => m.role === "user")
        .map((m) =>
          typeof m.content === "string" ? m.content : JSON.stringify(m.content)
        );
    const answers = (n) =>
      page
        .getByRole("button", { name: "Copy the answer" })
        .nth(n - 1)
        .waitFor({ timeout: 10000 });
    const refusals = () => page.locator('main [role="alert"]').count();
    const again = () => page.getByRole("button", { name: "Try again" });

    await ask("Who are you?");
    await answers(1);
    await sleep(500);
    mock.set({ chat: "fail" });
    await ask("Translate that into Telugu");
    await page
      .locator('main [role="alert"]')
      .first()
      .waitFor({ timeout: 8000 });
    await sleep(500);
    await ask("Do you know other languages?");
    await page.waitForFunction(
      () => document.querySelectorAll('main [role="alert"]').length === 2,
      null,
      { timeout: 8000 }
    );
    await sleep(500);
    must(
      (await again().count()) === 2,
      `${await again().count()} of the two failed questions can be tried again`
    );

    // Lumi can be reached again, and something else is asked.
    mock.set({ chat: "ok" });
    await ask("Hi");
    await answers(2);
    await sleep(500);
    must(
      JSON.stringify(sent()) === JSON.stringify(["Who are you?", "Hi"]),
      `"Hi" went out with: ${JSON.stringify(sent())}`
    );
    must(
      (await refusals()) === 2 && (await again().count()) === 2,
      "the failed questions lost their Try again once the chat moved on"
    );

    // The first of them, tried again: it is asked now, at the end.
    await again().first().click();
    await answers(3);
    await sleep(500);
    must(
      JSON.stringify(sent()) ===
        JSON.stringify(["Who are you?", "Hi", "Translate that into Telugu"]),
      `tried again, it went out with: ${JSON.stringify(sent())}`
    );
    const order = await page.evaluate(() => {
      const text = document.querySelector("main").innerText;
      return [
        "Do you know other languages?",
        "Hi",
        "Translate that into Telugu",
      ].map((q) => text.indexOf(q));
    });
    must(
      order.every((at) => at >= 0) &&
        order[0] < order[1] &&
        order[1] < order[2],
      `on screen the question did not move to the end: ${JSON.stringify(order)}`
    );
    must(
      (await refusals()) === 1 && (await again().count()) === 1,
      `${await refusals()} refusals are left after one was tried again`
    );

    // And the other.
    await again().click();
    await answers(4);
    await sleep(500);
    must(
      sent().at(-1) === "Do you know other languages?" &&
        (await refusals()) === 0,
      `the last one went out with: ${JSON.stringify(sent())}`
    );
    // The last save is let land before the next test resets the stand-in.
    must(
      await untilTrue(() => chatSaved()?.messages?.length === 8),
      `the chat was saved with ${chatSaved()?.messages?.length} turns`
    );
  }
);

await extra(
  "ask (signed in)",
  "a first question that failed and was tried again while the chat was first being saved keeps its answer",
  async () => {
    // A new chat is saved once its first turn is over, failed or not, and
    // its title is asked for first. The question is tried again, and
    // answered, before that save is done; the answer's own save stands
    // aside for it. The saved chat used to keep the failure, with the
    // answer only on screen.
    await at(
      "/ask",
      { behave: { chat: "fail", titleDelay: 2500 } },
      "textarea"
    );
    await page.getByLabel("Your question").fill("What is osmosis?");
    await page.getByRole("button", { name: "Send" }).click();
    await page
      .locator('main [role="alert"]')
      .first()
      .waitFor({ timeout: 8000 });
    await sleep(300);
    mock.set({ chat: "ok" });
    await page.getByRole("button", { name: "Try again" }).click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .first()
      .waitFor({ timeout: 10000 });
    const kinds = () =>
      (chatSaved()?.messages ?? []).map((m) => m.type).join(",");
    must(
      await untilTrue(() => kinds() === "user,assistant", 9000),
      `the chat was saved as: ${kinds() || "nothing"}`
    );
    must(
      mock.tables.conversations.length === 1,
      `${mock.tables.conversations.length} chats were saved`
    );
  }
);

/** About `tokens` tokens of text, as the app estimates them (0.33 a letter). */
const foldText = (tokens) => "word ".repeat(Math.ceil(tokens / 1.65));
/** A new chat, and what a test of a long one needs to say and to read. */
const foldChat = async () => {
  await at("/ask", {}, "textarea");
  let answers = 0;
  const answered = async () => {
    answers += 1;
    await page
      .getByRole("button", { name: "Copy the answer" })
      .nth(answers - 1)
      .waitFor({ timeout: 15000 });
    await sleep(500);
  };
  return {
    // Ask, and have Lumi answer with `size` tokens that start ANSWER-`tag`.
    // The reply says the request sent `prompt` tokens: past 24,000, the
    // oldest turns are folded into notes.
    async ask(text, tag, size, prompt = 900) {
      mock.set({
        chat: "ok",
        answer: `ANSWER-${tag} ${foldText(size)}`,
        prompt,
      });
      await page.getByLabel("Your question").fill(text);
      await page.getByRole("button", { name: "Send" }).click();
      await answered();
    },
    // Ask a question that gets no answer.
    async askInVain(text) {
      mock.set({ chat: "fail" });
      await page.getByLabel("Your question").fill(text);
      await page.getByRole("button", { name: "Send" }).click();
      await page
        .locator('main [role="alert"]')
        .first()
        .waitFor({ timeout: 8000 });
      await sleep(600);
    },
    // Press the one Try again on screen; the answer starts ANSWER-`tag`.
    async again(tag) {
      mock.set({ chat: "ok", answer: `ANSWER-${tag} short`, prompt: 900 });
      await page.getByRole("button", { name: "Try again" }).click();
      await answered();
    },
    // The conversation the last question went out with, a line a turn.
    sent: () =>
      (
        mock
          .asked((r) => r.path === "/api/chat" && r.body?.job === "chat")
          .at(-1)?.body?.messages ?? []
      ).map(
        (m) =>
          `${m.role}: ${typeof m.content === "string" ? m.content : JSON.stringify(m.content)}`
      ),
    // What each request for notes was given to write them from.
    noted: () =>
      mock
        .asked((r) => r.path === "/api/chat" && r.body?.job === "summary")
        .map((r) =>
          (r.body.turns ?? []).map((t) => `${t.role}: ${t.text.slice(0, 12)}`)
        ),
  };
};
const sentAnswer = (sent, tag) =>
  sent.some((line) => line.startsWith(`assistant: ANSWER-${tag} `));

await extra(
  "ask (signed in)",
  "a long conversation keeps a question with its reply when its oldest turns become notes",
  async () => {
    const chat = await foldChat();
    await chat.ask("Q1 first", 1, 4000);
    await chat.ask("Q2 second", 2, 4000);
    // A long question: too large to be among the newest turns that are
    // kept word for word, while its reply is not.
    await chat.ask(`Q3-LONG ${foldText(2000)}`, 3, 4500);
    await chat.ask("Q4 fourth", 4, 5000, 30000);
    must(
      await untilTrue(() => chat.noted().length === 1),
      `notes were asked for ${chat.noted().length} times`
    );
    must(
      chat.noted()[0].length === 4 &&
        !chat.noted()[0].some((turn) => turn.includes("Q3-LONG")),
      `the notes were written from: ${JSON.stringify(chat.noted()[0])}`
    );
    must(
      await untilTrue(() => chatSaved()?.compactedCount === 4),
      `the boundary was saved after ${chatSaved()?.compactedCount} turns`
    );

    await chat.ask("Q5 about the answer before", 5, 100);
    const sent = chat.sent();
    must(
      sent[0]?.startsWith("user: <conversation_notes>") &&
        sent[0].includes("Q3-LONG"),
      `the request began: ${sent[0]?.slice(0, 80)}`
    );
    // It used to be dropped. The boundary fell between the third question
    // and its reply; the question went into the notes, and a request cannot
    // begin with a reply.
    must(sentAnswer(sent, 3), "the reply to the third question was not sent");
    must(
      sent.map((line) => line.split(":")[0]).join(",") ===
        "user,assistant,user,assistant,user",
      `the turns went out as: ${sent.map((line) => line.split(":")[0]).join(",")}`
    );
    must(
      await untilTrue(() => chatSaved()?.messages?.length === 10),
      `the chat was saved with ${chatSaved()?.messages?.length} turns`
    );
  }
);

await extra(
  "ask (signed in)",
  "a failed question from before the notes is tried again without losing the turns after it",
  async () => {
    const chat = await foldChat();
    await chat.ask("Q1 first", 1, 4000);
    await chat.askInVain("Q2-FAILS");
    await chat.ask("Q3 third", 3, 4000);
    await chat.ask("Q4 fourth", 4, 6000);
    await chat.ask("Q5 fifth", 5, 3000, 30000);
    must(
      await untilTrue(() => chat.noted().length === 1),
      `notes were asked for ${chat.noted().length} times`
    );
    must(
      chat.noted()[0].length === 4 &&
        !chat.noted()[0].some((turn) => turn.includes("Q2-FAILS")),
      `the notes were written from: ${JSON.stringify(chat.noted()[0])}`
    );
    // Six turns are behind the boundary: the failed question and what went
    // wrong with it among them.
    must(
      await untilTrue(() => chatSaved()?.compactedCount === 6),
      `the boundary was saved after ${chatSaved()?.compactedCount} turns`
    );

    // The failed question leaves its place and is asked at the end. The
    // boundary is a count of turns from the top, so it has to move back
    // with the two that left: the fourth question and its reply would
    // otherwise count as folded, with nothing in the notes about them.
    await chat.again("2again");
    const sent = chat.sent();
    must(
      sent.some((line) => line.includes("Q4 fourth")) && sentAnswer(sent, 4),
      `the fourth question and its reply were not sent: ${JSON.stringify(sent.map((line) => line.slice(0, 30)))}`
    );
    must(
      sent[0]?.startsWith("user: <conversation_notes>") &&
        sent.at(-1) === "user: Q2-FAILS",
      `the request began "${sent[0]?.slice(0, 40)}" and ended "${sent.at(-1)?.slice(0, 40)}"`
    );
    must(
      !sentAnswer(sent, 1) && !sentAnswer(sent, 3),
      "what the notes cover was sent a second time"
    );
    must(
      await untilTrue(
        () =>
          chatSaved()?.compactedCount === 4 &&
          chatSaved()?.messages?.length === 10
      ),
      `saved with the boundary after ${chatSaved()?.compactedCount} of ${chatSaved()?.messages?.length} turns`
    );
    const kinds = chatSaved().messages.map(
      (m) => `${m.type[0]}:${m.content.slice(0, 9).trim()}`
    );
    must(
      kinds[4] === "u:Q4 fourth" &&
        kinds[8] === "u:Q2-FAILS" &&
        kinds[9].startsWith("a:ANSWER-2"),
      `the chat was saved as: ${JSON.stringify(kinds)}`
    );

    // And after a refresh the boundary is where it was left.
    await page.reload();
    await page.getByLabel("Your question").waitFor({ timeout: 10000 });
    await sleep(1500);
    mock.set({ chat: "ok", answer: "ANSWER-6 short", prompt: 900 });
    await page.getByLabel("Your question").fill("Q6 after a refresh");
    await page.getByRole("button", { name: "Send" }).click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .nth(5)
      .waitFor({ timeout: 15000 });
    await sleep(400);
    const after = chat.sent();
    must(
      after[0]?.startsWith("user: <conversation_notes>") &&
        sentAnswer(after, 4) &&
        sentAnswer(after, "2again") &&
        !sentAnswer(after, 3),
      `after a refresh the request was: ${JSON.stringify(after.map((line) => line.slice(0, 30)))}`
    );
    must(
      await untilTrue(() => chatSaved()?.messages?.length === 12),
      `the chat was saved with ${chatSaved()?.messages?.length} turns`
    );
  }
);

await extra(
  "ask (signed in)",
  "notes that come back after a failed question was moved are not kept",
  async () => {
    const chat = await foldChat();
    await chat.ask("Q1 first", 1, 4000);
    await chat.askInVain("Q2-FAILS");
    await chat.ask("Q3 third", 3, 4000);
    await chat.ask("Q4 fourth", 4, 6000);
    // The notes take a while, and the failed question is tried again
    // before they are back. They were written for the thread as it was,
    // with a boundary counted in it.
    mock.set({ notesDelay: 2500 });
    await chat.ask("Q5 fifth", 5, 3000, 30000);
    must(
      await untilTrue(() => chat.noted().length === 1),
      `notes were asked for ${chat.noted().length} times`
    );
    await chat.again("2again");
    await sleep(3200);
    const sent = chat.sent();
    must(
      [1, 3, 4, 5].every((tag) => sentAnswer(sent, tag)) &&
        sent.at(-1) === "user: Q2-FAILS",
      `the retry went out with: ${JSON.stringify(sent.map((line) => line.slice(0, 30)))}`
    );
    must(
      !chatSaved()?.compactedCount && !chatSaved()?.summary,
      `the late notes were kept, with the boundary after ${chatSaved()?.compactedCount} turns`
    );

    mock.set({ notesDelay: 0 });
    await chat.ask("Q6 next", 6, 100);
    const next = chat.sent();
    must(
      !next[0]?.includes("<conversation_notes>") &&
        [1, 3, 4, 5, "2again"].every((tag) => sentAnswer(next, tag)),
      `the next question went out with: ${JSON.stringify(next.map((line) => line.slice(0, 30)))}`
    );
    must(
      await untilTrue(() => chatSaved()?.messages?.length === 12),
      `the chat was saved with ${chatSaved()?.messages?.length} turns`
    );
  }
);
const failed = async () => {
  await at("/ask", { behave: { chat: "fail" } }, "textarea");
  await page.getByLabel("Your question").fill("What is osmosis?");
  await page.getByRole("button", { name: "Send" }).click();
  await page
    .getByRole("button", { name: "Try again" })
    .waitFor({ timeout: 8000 });
  await sleep(300);
};
await state(
  page,
  "ask (signed in): an answer that failed",
  failed,
  [
    [
      "button | Try again",
      async (el) => {
        must(
          (await page.locator('main [role="alert"]').innerText()).includes(
            "Lumi couldn't respond just now"
          ),
          "the reason is not shown"
        );
        mock.set({ chat: "ok" });
        mock.log.length = 0;
        const ms = await react(
          page,
          () => el.click(),
          () => !document.querySelector('main [role="alert"]')
        );
        await page
          .getByRole("button", { name: "Copy the answer" })
          .waitFor({ timeout: 8000 });
        must(
          chatJobs().length === 1 &&
            (await page.locator("main .group\\/user .rounded-card").count()) ===
              1,
          "the question was asked twice on screen, or not sent again"
        );
        must(
          (await page.locator("main .pb-4").innerText()).includes(
            "Osmosis is the movement of water"
          ),
          "the answer did not arrive"
        );
        return ms;
      },
    ],
    [
      "button | New chat",
      (el) =>
        react(
          page,
          () => el.click(),
          () => !document.querySelector("main .pb-4")
        ),
    ],
  ],
  {
    ignore: NOT_ACCOUNT.concat([
      /^button \| (Test|Past chats|Rename this chat|Add material|Send|Copy your message)/,
      /^input:file/,
      /^textarea/,
    ]),
  }
);
await extra(
  "ask (signed in)",
  "near the end of the week's allowance it says so under the box, and a refused question says why",
  async () => {
    await at(
      "/ask",
      { behave: { usage: { used: 170000, limit: 200000 }, chat: "quota" } },
      "textarea"
    );
    // With when it starts again: midnight, on the person's own clock.
    await page
      .getByText(
        "You've used 85% of this week's limit for Lumi. It starts again on Monday."
      )
      .waitFor({ timeout: 5000 });
    await page.getByLabel("Your question").fill("One more?");
    await page.getByRole("button", { name: "Send" }).click();
    await page.locator('main [role="alert"]').waitFor({ timeout: 8000 });
    const refusal = (
      await page.locator('main [role="alert"]').innerText()
    ).replace(/\s+/g, " ");
    must(
      refusal.includes(
        "You've used this week's limit for Lumi. It starts again on Monday."
      ),
      `the refusal says: ${refusal}`
    );
    // Nothing to press under it. "Try again" beneath "it starts again at
    // midnight" could only be refused again.
    must(
      (await page
        .locator('main [role="alert"]')
        .getByRole("button", { name: "Try again" })
        .count()) === 0,
      "a refusal that trying again cannot change offers Try again"
    );
    // And it is said once: not again in the line under the box, a few
    // lines below the refusal.
    await sleep(600);
    must(
      (await page
        .getByText("You've used this week's limit for Lumi.")
        .count()) === 1,
      "the used-up day is said twice on one screen"
    );
    // A refusal that passes in a moment (asking too fast) keeps it.
    await at("/ask", { behave: { chat: "too fast" } }, "textarea");
    await page.getByLabel("Your question").fill("And this?");
    await page.getByRole("button", { name: "Send" }).click();
    await page
      .locator('main [role="alert"]')
      .getByRole("button", { name: "Try again" })
      .waitFor({ timeout: 8000 });
    must(
      (await page.locator('main [role="alert"]').innerText()).includes(
        "a little fast"
      ),
      "the refusal for asking too fast does not say so"
    );
    // The refused question is saved with its chat, a moment after the
    // refusal is on screen (a title is asked for first). Waited for here:
    // left on its way, it landed in the next test's database.
    const end = Date.now() + 6000;
    while (
      Date.now() < end &&
      wrote("POST", "/rest/v1/conversations").length === 0
    )
      await sleep(100);
    await sleep(200);
  }
);
await extra(
  "ask (signed in)",
  "the day's limit is asked for with the zone the device is in, on both calls that count",
  async () => {
    // The day is the person's own: the server works the date out from the
    // zone the browser names (api/_day.ts). With no zone it counts in UTC,
    // and "midnight" would be half past five in the morning in India.
    const zone = await page.evaluate(
      () => Intl.DateTimeFormat().resolvedOptions().timeZone
    );
    mock.reset({});
    await freshStart(page);
    await page.goto(BASE + "/ask");
    await page.locator("textarea").waitFor();
    await settle(page);
    await page.getByLabel("Your question").fill("What is osmosis?");
    await page.getByRole("button", { name: "Send" }).click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .waitFor({ timeout: 8000 });
    const usage = mock.asked((r) => r.path === "/api/usage");
    const chat = mock.asked((r) => r.path === "/api/chat");
    must(
      usage.length > 0 && usage.every((r) => r.zone === zone),
      `the readout was asked for with zone ${usage.map((r) => r.zone).join(", ") || "(not asked)"}, in ${zone}`
    );
    must(
      chat.length > 0 && chat.every((r) => r.zone === zone),
      `the question was sent with zone ${chat.map((r) => r.zone).join(", ")}, in ${zone}`
    );
    await sleep(1200);
  }
);
await extra(
  "ask (signed in)",
  "a question refused for the day's limit can be asked again once the day has turned, and says so",
  async () => {
    // The refusal is kept with the chat. The morning after, it still read
    // "You've used this week's limit" on a day when nothing had been used, with
    // nothing to press. (The day is made to end ten seconds from now: in
    // four, a slow phone-sized browser had seen it end before the answer came.)
    await at(
      "/ask",
      {
        behave: {
          usage: { used: 170000, limit: 200000, resetsIn: 10 },
          chat: "quota",
        },
      },
      "textarea"
    );
    await page.getByLabel("Your question").fill("One more?");
    await page.getByRole("button", { name: "Send" }).click();
    const alert = page.locator('main [role="alert"]');
    await alert.waitFor({ timeout: 8000 });
    must(
      (await alert.getByRole("button", { name: "Try again" }).count()) === 0,
      "it offers Try again while the day is still used up"
    );
    // The day ends. The server now has room, and answers.
    await sleep(10500);
    mock.set({ chat: "ok", usage: { used: 0, limit: 200000 } });
    // The app looks at the clock once a minute, and whenever it is looked
    // at again.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await alert
      .getByText(
        "The week's limit had been used when you asked this. It has started again, so you can ask now."
      )
      .waitFor({ timeout: 5000 });
    await alert.getByRole("button", { name: "Try again" }).click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .waitFor({ timeout: 10000 });
    must(
      (await page.locator('main [role="alert"]').count()) === 0,
      "the refusal is still on the page after the answer came"
    );
    await sleep(1500);
  }
);
await extra(
  "settings",
  "when the day turns, the count starts again at nothing without being asked for",
  async () => {
    // Judged by how long the server said was left, counted on this device:
    // not by comparing the server's instant with the device's clock, which
    // took every reading for a stale one on a phone set an hour fast.
    await at(
      "/settings",
      { behave: { usage: { used: 170000, limit: 200000, resetsIn: 3 } } },
      "main h1"
    );
    await page.getByText("170,000 of 200,000 tokens used this week").waitFor({
      timeout: 8000,
    });
    await sleep(3400);
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page
      .getByText("0 of 200,000 tokens used this week")
      .waitFor({ timeout: 5000 });
    // And a kept reading from yesterday opens as a new day too. (The
    // server's day has turned as well: it now says nothing is used.)
    mock.set({ usage: { used: 0, limit: 200000 } });
    await page.reload();
    await page
      .getByText("0 of 200,000 tokens used this week")
      .waitFor({ timeout: 8000 });
  }
);
await extra(
  "ask (signed in)",
  "an answer that was let in before midnight and finishes after it is not counted against the new day",
  async () => {
    // It was charged to the day it was let in on. Added to the count on
    // screen, which by then is the new day's, it read "100 of 200,000" on a
    // day when nothing had been used, with no time for it to start again.
    // (The day is made to end three seconds from now; the answer takes
    // five.)
    await at(
      "/ask",
      {
        behave: {
          usage: { used: 170000, limit: 200000, resetsIn: 3 },
          chatDelay: 5000,
        },
      },
      "textarea"
    );
    await page.getByLabel("Your question").fill("What is osmosis?");
    await page.getByRole("button", { name: "Send" }).click();
    await sleep(3500);
    // The server's day has turned too: nothing is used on the new one.
    mock.set({ usage: { used: 0, limit: 200000 } });
    await page
      .getByRole("button", { name: "Copy the answer" })
      .waitFor({ timeout: 15000 });
    // To Settings without loading the page again, so that what is read
    // there is what the app was holding.
    await page.getByRole("button", { name: "Test", exact: true }).click();
    await page.getByRole("menuitem", { name: "Settings" }).click();
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    // The chat's title is asked for once the answer is in, which is after
    // midnight: its 5 belong to the new day, and are on the count or not
    // yet according to which answer came first. The answer's 100 are not,
    // and the day has an end again.
    await page
      .getByText(
        /^[05] of 200,000 tokens used this week, across chat, cards and tests\. An ordinary answer uses about 100\. It starts again on Monday\.$/
      )
      .waitFor({ timeout: 8000 });
    await sleep(800);
  }
);
const sendAndWait = async (text) => {
  await page.locator("textarea").fill(text);
  await page.locator('main form button[type="submit"]').click();
  await page
    .getByRole("button", { name: /Make cards/ })
    .last()
    .waitFor({ timeout: 20000 });
  await sleep(900);
};
const fromClass = async (id) => {
  await page.goto(BASE + `/library/${id}`);
  await page.getByRole("link", { name: "Ask about this class" }).click();
  await page.locator("textarea").waitFor();
  await sleep(500);
};
const askTab = async () => {
  await page.getByRole("link", { name: "Ask", exact: true }).first().click();
  await page.locator("textarea").waitFor();
  await sleep(400);
};
const attached = async () =>
  (await page.locator("main ul.contents > li").allInnerTexts())
    .map((t) => t.replace(/\s+/g, " ").trim())
    .join(" | ");
const asked = () => page.locator(".group\\/user").count();
const emptyHeading = () =>
  page
    .locator("main h2")
    .first()
    .innerText()
    .catch(() => "");
await extra(
  "ask (signed in): one chat is open",
  "a chat started from a class becomes the open chat: the Ask tab and a refresh come back to it, and Past chats lists every chat",
  async () => {
    // A chat is already open, and saved.
    await at("/ask", { conversations: 3, files: true, classes: 2 }, "textarea");
    await sendAndWait("What is osmosis?");
    must(
      mock.tables.conversations.length === 4,
      `the first chat was not saved (${mock.tables.conversations.length} saved)`
    );
    // From a class: a new chat, with the class attached.
    await fromClass("class-1");
    must(
      (await emptyHeading()) === "Ask about Cell Biology" &&
        (await asked()) === 0 &&
        (await attached()) === "Cell Biology 1 file",
      `from the class the chat shows "${await emptyHeading()}", ${await asked()} questions, ${await attached()}`
    );
    // Its list of past chats is every chat, the one just left among them.
    // (It used to be that class's chats only, which here is none.)
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByRole("button", { name: /^Saved chat 1/ })
      .waitFor({ timeout: 5000 });
    const listed = await dialog().locator("ul > li").count();
    must(listed === 4, `Past chats lists ${listed} of the 4 chats`);
    await page.keyboard.press("Escape");
    await dialog().waitFor({ state: "detached" });
    // The Ask tab comes back to this chat, not to the one before it.
    await askTab();
    must(
      pathOf(page) === "/ask" &&
        (await emptyHeading()) === "Ask about Cell Biology" &&
        (await attached()) === "Cell Biology 1 file",
      `the Ask tab shows "${await emptyHeading()}", ${await attached()}`
    );
    await page.reload();
    await page.locator("textarea").waitFor();
    await sleep(500);
    must(
      (await emptyHeading()) === "Ask about Cell Biology" &&
        (await attached()) === "Cell Biology 1 file",
      `after a refresh it shows "${await emptyHeading()}", ${await attached()}`
    );
    // A question asked there is saved as a chat about the class.
    await sendAndWait("Summarise the lecture");
    const saved = mock.tables.conversations.at(-1);
    must(
      mock.tables.conversations.length === 5 && saved.class_id === "class-1",
      `it was saved with class ${saved.class_id}, ${mock.tables.conversations.length} chats in all`
    );
    await page.getByRole("link", { name: "Progress" }).first().click();
    await sleep(300);
    await askTab();
    must(
      (await asked()) === 1 &&
        (await page.locator("main").innerText()).includes(
          "Summarise the lecture"
        ),
      "leaving and coming back by the Ask tab lost the chat"
    );
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByText(/Cell Biology, /)
      .first()
      .waitFor({ timeout: 5000 });
  }
);
await extra(
  "ask (signed in): one chat is open",
  "an earlier chat opened from the list comes with its own material, and a refresh stays on it",
  async () => {
    await at("/ask", { conversations: 2, files: true }, "textarea");
    await fromClass("class-1");
    must(
      (await attached()) === "Cell Biology 1 file",
      `the class chat has ${await attached()} attached`
    );
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByRole("button", { name: /^Saved chat 2/ })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector("main h1")?.textContent.trim() ===
        "Saved chat 2",
      null,
      { timeout: 6000 }
    );
    await sleep(500);
    must(
      (await attached()) === "",
      `the saved chat opened with ${await attached()} attached`
    );
    must(
      !/class=/.test(pathOf(page)),
      `the address still names the class: ${pathOf(page)}`
    );
    await page.reload();
    await page.locator("textarea").waitFor();
    await page.waitForFunction(
      () =>
        document.querySelector("main h1")?.textContent.trim() ===
        "Saved chat 2",
      null,
      { timeout: 6000 }
    );
    must(
      (await asked()) === 1,
      "after a refresh the saved chat is not the one on screen"
    );
  }
);
await extra(
  "ask (signed in): one chat is open",
  "Ask about this class carries on with the open chat when it is that class's, and starts a new one from anywhere else",
  async () => {
    await at("/ask", { files: true, classes: 2 }, "textarea");
    await fromClass("class-1");
    await sendAndWait("What is diffusion?");
    // The open chat is this class's: carry on with it.
    await fromClass("class-1");
    must(
      (await page.locator("main").innerText()).includes("What is diffusion?"),
      "asking about the same class again started over"
    );
    // New chat there stays in the class, and is the chat the tab opens.
    await page.getByRole("button", { name: "New chat" }).click();
    await sleep(700);
    must(
      (await asked()) === 0 && (await attached()) === "Cell Biology 1 file",
      `New chat shows ${await asked()} questions, ${await attached()}`
    );
    await askTab();
    must(
      (await asked()) === 0 &&
        (await emptyHeading()) === "Ask about Cell Biology",
      `after New chat the Ask tab shows "${await emptyHeading()}"`
    );
    // Another class: a chat of its own.
    await fromClass("class-2");
    must(
      (await emptyHeading()) === "Ask about Class 2",
      `from the other class it shows "${await emptyHeading()}"`
    );
    must(
      mock.tables.conversations.length === 1 &&
        mock.tables.conversations[0].class_id === "class-1",
      "the chat that was left is not saved under its class"
    );
  }
);
await extra(
  "ask (signed in)",
  "past chats lists what is saved, and with nothing saved it says so",
  async () => {
    await at("/ask", { conversations: 2 }, "textarea");
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByRole("button", { name: /^Saved chat 1/ })
      .waitFor({ timeout: 5000 });
    await dialog()
      .getByRole("button", { name: /^Saved chat 2/ })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector("main h1")?.textContent.trim() ===
        "Saved chat 2",
      null,
      { timeout: 5000 }
    );
    await at("/ask", {}, "textarea");
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByText("No past chats. Your conversations are saved as you go.")
      .waitFor({ timeout: 5000 });
  }
);

/* ── Ask, with an account: starting from a class, an answer's own controls ── */
await context.route(
  (url) => url.hostname.endsWith("openstax.org"),
  (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>stub</title>",
    })
);
const COMPOSER = [
  /^textarea \| Your question$/,
  /^input:file \| $/,
  /^button \| Add material or change how Lumi answers$/,
  /^button \| Send$/,
];
const tokens = () => page.locator("main ul.contents > li").allInnerTexts();
await state(
  page,
  "ask (signed in): a new chat, with a class that has material",
  () => at("/ask", { files: true }, "textarea"),
  [
    ["button | Past chats", opens("Past chats")],
    [
      "button | Cell Biology",
      async (el) => {
        must(
          (await page.getByText("Start from a class").count()) === 1,
          "the classes are not offered as a place to start"
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll("main ul.contents > li").length === 1 &&
            document.body.innerText.includes("Ask about Cell Biology")
        );
        must(
          (await tokens()).map((t) => t.replace(/\s+/g, " ").trim()).join() ===
            "Cell Biology 1 file",
          `shown as ${JSON.stringify(await tokens())}`
        );
        return ms;
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/, ...COMPOSER]) }
);
const classAttached = async () => {
  await at("/ask", { files: true }, "textarea");
  await page.getByRole("button", { name: "Cell Biology", exact: true }).click();
  await page.locator("main ul.contents").waitFor();
  await sleep(250);
  mock.log.length = 0;
};
await state(
  page,
  "ask (signed in): a class attached",
  classAttached,
  [
    [
      /^button \| (What are the most important ideas in Cell Biology\?|Quiz me on Cell Biology, one question at a time|Explain the hardest topic in Cell Biology simply)$/,
      async (el, { name }) => {
        const ms = await react(
          page,
          () => el.click(),
          (q) =>
            [
              ...document.querySelectorAll("main .group\\/user .rounded-card"),
            ].some((b) => b.textContent.trim() === q),
          name
        );
        await page
          .getByRole("button", { name: "Copy the answer" })
          .waitFor({ timeout: 8000 });
        const sent = String(chatJobs()[0]?.messages?.at(-1)?.content ?? "");
        must(
          sent.includes("<study_material>") &&
            sent.includes("Stored text for the test.") &&
            sent.trim().endsWith(name),
          `what Lumi was sent: ${sent.slice(0, 160)}`
        );
        must(
          /Lecture 1\.txt\s*in Cell Biology/.test(
            await page.locator("main .pb-4").innerText()
          ),
          "the message does not show which file it drew on"
        );
        return ms;
      },
      { each: true },
    ],
    [
      "button | Remove Cell Biology",
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            !document.querySelector("main ul.contents") &&
            document.body.innerText.includes("What are you stuck on?")
        ),
    ],
    [
      "button | Change",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          P.dialog,
          "What should Lumi read?"
        );
        await sleep(250);
        must(
          (await dialog()
            .getByRole("checkbox", { name: /^Cell Biology/ })
            .getAttribute("aria-checked")) === "true",
          "the class is not ticked"
        );
        return ms;
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| (Test|Past chats)$/, ...COMPOSER]) }
);
await extra(
  "ask (signed in)",
  "opened from a class before anything has been read, the class's material is still attached",
  async () => {
    mock.reset({ files: true });
    mock.set({ delay: 0 });
    await freshStart(page);
    await page.goto(BASE + "/ask?class=class-1");
    await page.locator("textarea").waitFor();
    await page.locator("main ul.contents").waitFor({ timeout: 6000 });
    must(
      (await tokens()).map((t) => t.replace(/\s+/g, " ").trim()).join() ===
        "Cell Biology 1 file",
      `shown as ${JSON.stringify(await tokens())}`
    );
  }
);
const answeredHere = async (options = {}) => {
  await at("/ask", options, "textarea");
  await page.getByLabel("Your question").fill("What is osmosis?");
  await page.getByRole("button", { name: "Send" }).click();
  await page
    .getByRole("button", { name: "Copy the answer" })
    .waitFor({ timeout: 8000 });
  await sleep(400);
  mock.log.length = 0;
};
await state(
  page,
  "ask (signed in): an answer on the page",
  () => answeredHere(),
  [
    [
      "link | OpenStax Biology",
      async (el) => {
        must(
          (await el.getAttribute("href")) ===
            "https://openstax.org/details/books/biology-2e" &&
            (await el.getAttribute("target")) === "_blank" &&
            /noopener/.test((await el.getAttribute("rel")) ?? ""),
          "the link does not open safely in a new tab"
        );
        const [popup] = await Promise.all([
          context.waitForEvent("page", { timeout: 5000 }),
          el.click(),
        ]);
        await popup.waitForLoadState("domcontentloaded").catch(() => {});
        must(
          popup.url().startsWith("https://openstax.org/") &&
            pathOf(page) === "/ask",
          `the new tab went to ${popup.url()}, the chat is at ${pathOf(page)}`
        );
        await popup.close();
      },
    ],
    ["button | Make cards", opens("Make cards from this answer")],
    ["button | Listen to the answer (locked)", opens("Listen")],
  ],
  {
    ignore: NOT_ACCOUNT.concat([
      /^button \| (Test|Past chats|New chat|Rename this chat|Copy your message|Copy the answer)$/,
      ...COMPOSER,
    ]),
  }
);
await extra(
  "ask (signed in): the + menu",
  "Take more care is shown with a lock to an account that is not on Pro, and pressing it says what it is",
  async () => {
    await openPlus();
    await page.getByRole("menuitem", { name: /^Take more care/ }).click();
    await dialog().getByText("Coming soon.").waitFor({ timeout: 4000 });
    must(
      (await chip("Lumi is taking more care. Turn it off").count()) === 0,
      "it was switched on for an account that is not on Pro"
    );
  }
);
await extra(
  "ask (signed in)",
  "cards from an answer are asked for with the question and the answer, and saved to the class",
  async () => {
    await answeredHere();
    await page.getByRole("button", { name: "Make cards" }).click();
    await dialog().waitFor();
    await sleep(200);
    await dialog().getByRole("button", { name: "Make cards" }).click();
    await page
      .getByText("4 cards added to Cell Biology")
      .waitFor({ timeout: 8000 });
    const job = wrote("POST", "/api/chat")
      .map((r) => r.body)
      .find((b) => b.job === "answer_cards");
    must(
      job &&
        job.className === "Cell Biology" &&
        job.question === "What is osmosis?" &&
        String(job.answer).startsWith("Osmosis is the movement") &&
        Array.isArray(job.existing) &&
        job.existing.length === 3,
      `what Lumi was asked: ${JSON.stringify({ ...job, answer: String(job?.answer).slice(0, 30) })}`
    );
    const deck = wrote("POST", "/rest/v1/flashcard_history")[0]?.body;
    must(
      deck?.class_id === "class-1" &&
        deck?.cards?.length === 4 &&
        deck?.card_style === "chat",
      `the deck saved: ${JSON.stringify({ c: deck?.class_id, n: deck?.cards?.length, s: deck?.card_style })}`
    );
  }
);
const cardsNoClass = async () => {
  await answeredHere({ classes: 0 });
  await page.getByRole("button", { name: "Make cards" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "ask (signed in): cards from an answer, with no class yet",
  cardsNoClass,
  [
    [
      "input:text | Class",
      async (el) => {
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the name field does not have the keyboard"
        );
        await el.fill("Physiology");
        must((await el.inputValue()) === "Physiology", "typing did not land");
      },
    ],
    ["button | Cancel", (el) => react(page, () => el.click(), P.noDialog)],
    [
      "button | Make cards",
      async (el) => {
        await el.click();
        await dialog()
          .getByText("Give the class a name.")
          .waitFor({ timeout: 3000 });
        await dialog().getByLabel("Class", { exact: true }).fill("Physiology");
        const ms = await react(
          page,
          () => page.keyboard.press("Enter"),
          () =>
            /^(Writing|Saving)/.test(
              [...document.querySelectorAll('[role="dialog"] button')]
                .at(-1)
                .textContent.trim()
            )
        );
        await page
          .getByText("4 cards added to Physiology")
          .waitFor({ timeout: 8000 });
        must(
          wrote("POST", "/rest/v1/classes")[0]?.body?.name === "Physiology",
          "the class was not made"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
const pickerNoClass = async () => {
  await at("/ask", { classes: 0 }, "textarea");
  await page
    .getByRole("button", { name: "Add material or change how Lumi answers" })
    .click();
  await page.getByRole("menuitem", { name: "Use class material" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "ask (signed in): choosing material, with no classes",
  pickerNoClass,
  [
    [
      "button | Cancel",
      async (el) => {
        must(
          /You don't have any classes/.test(await dialog().innerText()),
          "it does not say there is nothing to choose"
        );
        return react(page, () => el.click(), P.noDialog);
      },
    ],
    [
      "button | Use no material",
      (el) => react(page, () => el.click(), P.noDialog),
    ],
  ],
  { ignore: [] }
);

/* ── When the data cannot be read: each screen's Try again ────────────── */
const broken = (address, what, wait) => async () => {
  await at(address, { behave: { fail: what } }, wait);
  await page
    .getByRole("button", { name: "Try again" })
    .waitFor({ timeout: 12000 });
  await sleep(200);
};
const recovers = (appears) => async (el) => {
  mock.set({ fail: null });
  return react(page, () => el.click(), P.text, appears, { timeout: 8000 });
};
await state(
  page,
  "today, when the classes cannot be read",
  broken("/today", /GET .*\/rest\/v1\/classes/, "main"),
  [
    [
      "button | Try again",
      async (el) => {
        must(
          (await h1(page)) === "Couldn't load your classes",
          `the page says "${await h1(page)}"`
        );
        return recovers("Start review")(el);
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await state(
  page,
  "library, when the classes cannot be read",
  broken("/library", /GET .*\/rest\/v1\/classes/, "main"),
  [
    ["button | Try again", recovers("Cell Biology")],
    ["button | New class", opens("New class")],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await state(
  page,
  "progress, when the classes cannot be read",
  broken("/progress", /GET .*\/rest\/v1\/classes/, "main"),
  [["button | Try again", recovers("in memory")]],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await state(
  page,
  "review, when the cards cannot be read",
  broken("/review", /GET .*\/rest\/v1\/flashcard_history/, "main"),
  [
    [
      "button | End session",
      (el) =>
        react(
          page,
          () => el.click(),
          () => location.pathname === "/today"
        ),
    ],
    ["button | Try again", recovers("1 of 3")],
  ],
  { ignore: [] }
);
await state(
  page,
  "a class, when it cannot be read",
  broken("/library/class-1", /GET .*\/rest\/v1\/classes/, "main"),
  [
    [
      "button | Try again",
      async (el) => {
        must(
          (await h1(page)) === "Couldn't load this class",
          `the page says "${await h1(page)}"`
        );
        return recovers("Ask about this class")(el);
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await state(
  page,
  "a test, when its class cannot be read",
  broken("/library/class-1/test", /GET .*\/rest\/v1\/classes/, "main"),
  [
    [
      "button | Try again",
      async (el) => {
        must(
          (await h1(page)) === "Couldn't load this class",
          `the page says "${await h1(page)}"`
        );
        // Read at last, there is no test waiting to be taken: the class's
        // tests open, with the dialog that sets one up.
        return recovers("Start test")(el);
      },
    ],
    [
      // The way out of the screen, there whatever else is on it.
      "button | Close",
      (el) =>
        react(
          page,
          () => el.click(),
          () => location.pathname === "/library/class-1"
        ),
    ],
    [
      "link | Go to the library",
      (el) =>
        react(
          page,
          () => el.click(),
          () => location.pathname === "/library"
        ),
    ],
  ],
  { ignore: [] }
);
await extra(
  "today, when the cards cannot be read",
  "it does not pass that off as a class with no cards",
  async () => {
    await at(
      "/today",
      { behave: { fail: /GET .*\/rest\/v1\/flashcard_history/ } },
      "main"
    );
    await page
      .getByRole("button", { name: "Try again" })
      .waitFor({ timeout: 12000 });
    const text = await page.locator("main").innerText();
    must(
      /Couldn't load your classes/.test(text) &&
        !/need cards|caught up/.test(text),
      `the page says: ${text.slice(0, 120)}`
    );
  }
);
await state(
  page,
  "admin, when the people cannot be read",
  broken("/admin?tab=people", /rpc\/admin_get_user_stats/, "main"),
  [["button | Try again", recovers("person11@example.test")]],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/, ...ADMIN_TABS]) }
);

await state(
  page,
  "a class, when its files cannot be read",
  broken("/library/class-1", /GET .*\/rest\/v1\/files/, "main"),
  [
    [
      "button | Try again",
      async (el) => {
        // The files decide what the class offers (cards from them, a test
        // on them), so the page does not guess at a class with none.
        must(
          (await h1(page)) === "Couldn't load this class",
          `the page says "${await h1(page)}"`
        );
        return recovers("Ask about this class")(el);
      },
    ],
  ],
  { ignore: NOT_ACCOUNT.concat([/^button \| Test$/]) }
);
await extra(
  "a class, when its tests cannot be read",
  "the Tests tab says so and offers to try again, and does not pass it off as no tests",
  async () => {
    await at(
      "/library/class-1?tab=tests",
      { behave: { fail: /GET .*\/rest\/v1\/quiz_history/ } },
      "main h1"
    );
    await page
      .getByText("Couldn't load your past tests.")
      .waitFor({ timeout: 12000 });
    must(
      !/\d/.test(await page.getByRole("tab", { name: /^Tests/ }).innerText()),
      "the tab counts tests it could not read"
    );
    mock.set({ fail: null });
    await page
      .locator('[role="tabpanel"]')
      .getByRole("button", { name: "Try again" })
      .click();
    await page
      .getByText("Couldn't load your past tests.")
      .waitFor({ state: "detached", timeout: 6000 });
  }
);
const chatsUnread = async () => {
  await at(
    "/ask",
    {
      conversations: 2,
      behave: { fail: /GET .*\/rest\/v1\/conversations/ },
    },
    "textarea"
  );
  await page.getByRole("button", { name: "Past chats" }).click();
  await dialog()
    .getByRole("button", { name: "Try again" })
    .waitFor({ timeout: 12000 });
  await sleep(200);
};
await state(
  page,
  "past chats, when they cannot be read",
  chatsUnread,
  [
    [
      "button | Try again",
      async (el) => {
        const text = await dialog().innerText();
        must(
          /Couldn't load your past chats/.test(text) &&
            !/No past chats/.test(text),
          `the panel says: ${text.replace(/\s+/g, " ").slice(0, 120)}`
        );
        mock.set({ fail: null });
        return react(page, () => el.click(), P.text, "Saved chat 1", {
          timeout: 8000,
        });
      },
    ],
  ],
  { ignore: [] }
);

/* ── A class with nothing in it: no cards from its name ───────────────── */
const emptyClass = async (address = "/library/class-1", wait = "main h1") => {
  await at(address, { cards: false }, wait);
};
const cardJobs = () =>
  wrote("POST", "/api/chat")
    .map((r) => r.body)
    .filter((b) => b.job === "cards");
await extra(
  "a class with nothing in it",
  "cards are written on a topic the person names, and the page says where they came from",
  async () => {
    await emptyClass();
    await page.getByRole("button", { name: "Cards on a topic" }).click();
    await dialog().getByLabel("Topic").fill("Osmosis");
    await dialog().getByRole("button", { name: "Make 10 cards" }).click();
    await dialog().waitFor({ state: "detached", timeout: 12000 });
    const [job] = cardJobs();
    must(
      cardJobs().length === 1 &&
        job.focus === "Osmosis" &&
        job.material === "" &&
        job.className === "Cell Biology",
      `what Lumi was asked: ${JSON.stringify({ focus: job?.focus, material: job?.material, n: cardJobs().length })}`
    );
    const said = await page.locator('main p[role="status"]').innerText();
    must(
      /on "Osmosis", from general knowledge and not from your material/.test(
        said
      ),
      `the page says: ${said}`
    );
  }
);
await extra(
  "a class with nothing in it",
  "a topic Lumi cannot make out gets a plain answer and no cards",
  async () => {
    await at("/library/class-1", {
      cards: false,
      behave: { cards: "empty" },
    });
    await page.getByRole("button", { name: "Cards on a topic" }).click();
    await dialog().getByLabel("Topic").fill("hh");
    await dialog().getByRole("button", { name: "Make 10 cards" }).click();
    await dialog().locator('[role="alert"]').waitFor({ timeout: 8000 });
    must(
      /couldn't tell what "hh" covers/.test(
        await dialog().locator('[role="alert"]').innerText()
      ),
      `it says: ${await dialog().locator('[role="alert"]').innerText()}`
    );
    must(
      wrote("POST", "/rest/v1/flashcard_history").length === 0,
      "cards were saved all the same"
    );
  }
);
await extra(
  "a class with nothing in it",
  "asking about it says there is no material yet, and leads to where it is added",
  async () => {
    await emptyClass("/ask?class=class-1", "textarea");
    const said = await page.locator("main").innerText();
    must(
      /Ask about Cell Biology/.test(said) &&
        /no material Lumi can read, so answers come from general knowledge/.test(
          said
        ) &&
        !/most important ideas|Quiz me on/.test(said),
      `the chat says: ${said.replace(/\s+/g, " ").slice(0, 170)}`
    );
    await page.getByRole("link", { name: "Add material" }).click();
    await page.getByText("Add notes, slides or readings").waitFor({
      timeout: 5000,
    });
    must(
      pathOf(page) === "/library/class-1?tab=materials",
      `Add material led to ${pathOf(page)}`
    );
  }
);
await extra(
  "a class with nothing in it",
  "its test, opened by address, leads to the class's tests, where there is nothing to start one from",
  async () => {
    await emptyClass("/library/class-1/test", "h1");
    await page
      .getByText("Add material or cards to this class first.")
      .waitFor({ timeout: 8000 });
    must(
      pathOf(page) === "/library/class-1?tab=tests" &&
        (await page.locator('[role="dialog"]').count()) === 0 &&
        (await page.getByRole("button", { name: "Start test" }).count()) === 0,
      `the test's address led to ${pathOf(page)}`
    );
    must(
      wrote("POST", "/api/chat").length === 0,
      "something was asked of Lumi"
    );
  }
);

/* ── Signing in, and the addresses that lead nowhere else ─────────────── */
const fromGoogle = () => {
  const made = session();
  return (
    `${BASE}/auth/callback#` +
    new URLSearchParams({
      access_token: made.access_token,
      refresh_token: made.refresh_token,
      expires_in: "3600",
      expires_at: String(made.expires_at),
      token_type: "bearer",
    })
  );
};
/** Nobody signed in on this tab, and the test does not sign anyone in. */
const signedOutHere = async (options = {}) => {
  await at("/privacy", options);
  await page.evaluate((key) => {
    sessionStorage.setItem("__signed_out", "1");
    localStorage.removeItem(key);
  }, STORAGE_KEY);
  mock.log.length = 0;
};
await extra(
  "signing in",
  "back from Google it asks who this is once, reads the usage once, and opens Today",
  async () => {
    await signedOutHere();
    await page.goto(fromGoogle());
    await page.waitForFunction(
      () => location.pathname === "/today" && document.querySelector("main h1"),
      null,
      { timeout: 10000 }
    );
    await sleep(600);
    const who = mock.asked((r) => r.path.startsWith("/auth/v1/user")).length;
    const usage = mock.asked((r) => r.path === "/api/usage").length;
    must(
      who === 1 && usage === 1,
      `it asked who this is ${who} times and read the usage ${usage} times`
    );
    must(
      mock.asked((r) => r.anon && r.path.startsWith("/rest/v1/")).length === 0,
      "something was asked for before anyone was signed in"
    );
    must(
      !!(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)),
      "no session was kept"
    );
  }
);
await extra(
  "signing in",
  "it goes back to a page that asked for the sign-in, and to Today after a chosen sign-out",
  async () => {
    // Sent to sign in from a class: signing in ends there.
    await signedOutHere();
    await page.goto(BASE + "/library/class-1?tab=materials");
    await page.locator("h1").first().waitFor();
    must(pathOf(page) === "/login", `the class opened ${pathOf(page)}`);
    await page.goto(fromGoogle());
    await page.waitForFunction(
      () => location.pathname === "/library/class-1",
      null,
      { timeout: 10000 }
    );
    must(
      pathOf(page) === "/library/class-1?tab=materials",
      `it came back to ${pathOf(page)}`
    );
    // Signed out by choice, on the chat: the next sign-in opens Today.
    await page.goto(BASE + "/ask");
    await page.locator("textarea").waitFor();
    await page.evaluate(() => sessionStorage.setItem("__signed_out", "1"));
    await page.getByRole("button", { name: "Test", exact: true }).click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
    await dialog().getByRole("button", { name: "Sign out" }).click();
    await page.waitForFunction(() => location.pathname === "/login", null, {
      timeout: 6000,
    });
    await page.goto(fromGoogle());
    await page.waitForFunction(
      () => location.pathname !== "/auth/callback",
      null,
      { timeout: 10000 }
    );
    must(pathOf(page) === "/today", `the next sign-in opened ${pathOf(page)}`);
  }
);
await extra(
  "signing in",
  "with maintenance on, the sign-in screen is followed by the holding page and nothing between",
  async () => {
    await signedOutHere({
      admin: false,
      maintenance: true,
      behave: { delay: 150 },
    });
    await watchHeadings();
    await page.goto(fromGoogle());
    await page.getByRole("button", { name: "Try again" }).waitFor({
      timeout: 10000,
    });
    await sleep(300);
    const seen = await headingsSeen();
    must(
      seen.join(" / ") === "Back in a little while",
      `on the way these were drawn: ${seen.join(" / ") || "(nothing)"}`
    );
  }
);
await extra(
  "signing in",
  "signed in already, the sign-in addresses open Today",
  async () => {
    for (const address of ["/signin", "/signup", "/login", "/"]) {
      await at(address, {}, "main h1");
      must(pathOf(page) === "/today", `${address} opened ${pathOf(page)}`);
    }
  }
);

/* ── Back at a tab that was left open ─────────────────────────────────── */
await extra(
  "coming back to the tab",
  "with a session that has run out and cannot be renewed, the account is not drawn as an empty one",
  async () => {
    await at("/today", {}, "main h1");
    const before = await h1(page);
    // Away: the tab is hidden, and the session runs out meanwhile.
    await page.evaluate((key) => {
      window.__vis = "hidden";
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        get: () => window.__vis,
      });
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => window.__vis === "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      const kept = JSON.parse(localStorage.getItem(key));
      kept.expires_at = Math.floor(Date.now() / 1000) - 60;
      localStorage.setItem(key, JSON.stringify(kept));
    }, STORAGE_KEY);
    mock.set({ renewal: "unreachable" });
    // Longer than what is on screen stays fresh (30 seconds), so that coming
    // back asks for it again, as it does after an hour.
    await sleep(31500);
    mock.log.length = 0;
    await page.evaluate(() => {
      window.__headings = [];
      const look = () => {
        const now = document.querySelector("h1")?.textContent.trim() ?? "";
        if (now && window.__headings.at(-1) !== now)
          window.__headings.push(now);
        requestAnimationFrame(look);
      };
      look();
      window.__vis = "visible";
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      window.dispatchEvent(new Event("focus"));
    });
    // The SDK keeps trying to renew for half a minute before it gives up,
    // and it is after that that the lists used to be asked for as nobody.
    await sleep(36000);
    const headings = await page.evaluate(() => window.__headings);
    must(
      headings.length === 1 && headings[0] === before,
      `the screen went: ${headings.join(" / ")}`
    );
    must(
      mock.asked((r) => r.anon && r.path.startsWith("/rest/v1/")).length === 0,
      "the lists were asked for without a sign-in"
    );
    must(
      !!(await page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY)),
      "the session was thrown away"
    );
    // The renewal works again: the lists are read once more, signed in.
    mock.set({ renewal: "ok" });
    mock.log.length = 0;
    await page.evaluate(() => {
      window.__vis = "hidden";
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      window.__vis = "visible";
      document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
      window.dispatchEvent(new Event("focus"));
    });
    const end = Date.now() + 12000;
    while (
      Date.now() < end &&
      mock.asked((r) => !r.anon && r.path.endsWith("/rest/v1/classes"))
        .length === 0
    )
      await sleep(200);
    must(
      mock.asked((r) => !r.anon && r.path.endsWith("/rest/v1/classes")).length >
        0,
      "once the session could be renewed, nothing was read again"
    );
    must(
      (await h1(page)) === before,
      `the screen now says "${await h1(page)}"`
    );
  }
);

/* ── Failures that used to go unsaid ──────────────────────────────────── */
// Found by failing every request of every screen in turn and looking at
// what the screen then showed, and by reading every place a failure is
// caught. Each of these was silent, or wrong, or a dead end.

/** A saved chat of twenty-four messages, to tell from whatever is written
 *  after it. */
const longChat = () => {
  const row = mock.tables.conversations.find((c) => c.id === "conv-1");
  const messages = [];
  for (let i = 1; i <= 12; i++)
    messages.push(
      {
        type: "user",
        content: `ORIGINAL question ${i}`,
        contextFiles: [],
        files: [],
      },
      { type: "assistant", content: `ORIGINAL answer ${i}` }
    );
  row.messages_metadata = JSON.stringify({ v: 2, messages });
};
const messagesIn = (row) => {
  try {
    return JSON.parse(row.messages_metadata).messages.length;
  } catch {
    return -1;
  }
};
/** Open a saved chat by its address. `prepare` changes what is stored
 *  before the page asks for it. */
const openChat = async (id, behave, prepare) => {
  mock.reset({ conversations: 3, behave: behave ?? {} });
  if (prepare) prepare();
  await freshStart(page);
  await page.goto(`${BASE}/ask?c=${id}`);
  await page.locator("textarea").waitFor({ timeout: 15000 });
};
const askHere = async (text) => {
  await page.getByLabel("Your question").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
  await page
    .getByRole("button", { name: "Copy the answer" })
    .last()
    .waitFor({ timeout: 15000 });
  await sleep(1500);
};

await extra(
  "ask (signed in)",
  "a saved chat that cannot be read says so, and a question asked there does not take its place",
  async () => {
    // The screen used to show an empty chat, still pointed at the saved
    // one, and the next question was saved over all of it: twenty-four
    // messages became two.
    await openChat(
      "conv-1",
      { fail: /^GET \/rest\/v1\/conversations$/ },
      longChat
    );
    await page.getByText("Couldn't open that chat").waitFor({ timeout: 15000 });
    must(
      (await page.getByText("What are you stuck on?").count()) === 0,
      "it also shows the opening lines of an empty chat"
    );
    mock.set({ fail: null });
    await askHere("What is osmosis?");
    const row = mock.tables.conversations.find((c) => c.id === "conv-1");
    must(
      messagesIn(row) === 24 &&
        /ORIGINAL question 12/.test(row.messages_metadata),
      `the saved chat now holds ${messagesIn(row)} messages`
    );
    must(
      mock.tables.conversations.length === 4,
      `there are ${mock.tables.conversations.length} chats, so the question was not saved as a new one`
    );
    must(
      !new URL(page.url()).searchParams.has("c"),
      "the address still names the chat that could not be opened"
    );
    // And Try again opens it, once it can be read.
    await openChat(
      "conv-1",
      { fail: /^GET \/rest\/v1\/conversations$/ },
      longChat
    );
    await page.getByText("Couldn't open that chat").waitFor({ timeout: 15000 });
    mock.set({ fail: null });
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("ORIGINAL answer 12").waitFor({ timeout: 8000 });
  }
);
await extra(
  "ask (signed in)",
  "a chat that is not there says so, and a question asked there is saved as a new chat",
  async () => {
    // It used to be "saved" into the row that did not exist, which the
    // database reports as a success: every answer after that went nowhere.
    await openChat("no-such-chat");
    await page.getByText("That chat isn't here").waitFor({ timeout: 8000 });
    await askHere("What is osmosis?");
    must(
      mock.tables.conversations.length === 4,
      `there are ${mock.tables.conversations.length} chats: the question was not saved`
    );
  }
);
await extra(
  "ask (signed in)",
  "an answer that could not be saved says so, and Save now saves it",
  async () => {
    // A failed save was written to the console and nowhere else.
    await openChat("conv-1", {}, longChat);
    await page.getByText("ORIGINAL answer 12").waitFor({ timeout: 8000 });
    mock.set({ fail: /^PATCH \/rest\/v1\/conversations$/ });
    await askHere("And what about diffusion?");
    await page.getByText("This chat wasn't saved.").waitFor({ timeout: 5000 });
    must(
      messagesIn(mock.tables.conversations.find((c) => c.id === "conv-1")) ===
        24,
      "it was saved although the save was made to fail"
    );
    // Still failing: it says so again and stays.
    await page.getByRole("button", { name: "Save now" }).click();
    await toastSays("Still couldn't save it.");
    mock.set({ fail: null });
    await page.getByRole("button", { name: "Save now" }).click();
    await toastSays("Chat saved");
    await sleep(300);
    must(
      messagesIn(mock.tables.conversations.find((c) => c.id === "conv-1")) ===
        26 && (await page.getByText("This chat wasn't saved.").count()) === 0,
      "Save now did not save the whole chat, or the line stayed"
    );
    // A new chat, the same.
    await at("/ask", { conversations: 0 }, "textarea");
    mock.set({ fail: /^POST \/rest\/v1\/conversations$/ });
    await askHere("What is osmosis?");
    await page.getByText("This chat wasn't saved.").waitFor({ timeout: 5000 });
    mock.set({ fail: null });
    await page.getByRole("button", { name: "Save now" }).click();
    await toastSays("Chat saved");
    must(
      mock.tables.conversations.length === 1 &&
        messagesIn(mock.tables.conversations[0]) === 2,
      "the new chat was not saved by Save now"
    );
  }
);
await extra(
  "ask (signed in)",
  "a chat deleted somewhere else is saved again as a new one, whole",
  async () => {
    await openChat("conv-1", {}, longChat);
    await page.getByText("ORIGINAL answer 12").waitFor({ timeout: 8000 });
    // Deleted on another device while it is open here.
    mock.tables.conversations = mock.tables.conversations.filter(
      (c) => c.id !== "conv-1"
    );
    await askHere("And what about diffusion?");
    const again = mock.tables.conversations.find((c) =>
      /ORIGINAL question 12/.test(c.messages_metadata ?? "")
    );
    must(
      !!again && messagesIn(again) === 26,
      again
        ? `it was saved with ${messagesIn(again)} messages`
        : "the chat was saved nowhere"
    );
    must(
      (await page.getByText("This chat wasn't saved.").count()) === 0,
      "it says the chat is not saved"
    );
  }
);
await extra(
  "ask (signed in): a class attached",
  "a file that could not be read for a question is said on screen, not only to Lumi",
  async () => {
    await at("/ask?class=class-1", { files: true }, "textarea");
    await page.getByText("Ask about Cell Biology").waitFor({ timeout: 8000 });
    await sleep(400);
    mock.set({ fail: /\/storage\/v1\// });
    await page.getByLabel("Your question").fill("What does lecture 1 say?");
    await page.getByRole("button", { name: "Send" }).click();
    await toastSays(
      "Couldn't read Lecture 1.txt, so Lumi is answering without it."
    );
  }
);
await extra(
  "ask (signed in): a class attached",
  "a question whose material could not be read is tried again with it",
  async () => {
    // The connection is down: the files cannot be fetched and Lumi cannot
    // be reached. Tried again once it is back, the question used to go out
    // with "[Could not fetch file]" where the notes should have been, and
    // with no word that anything was missing.
    await at("/ask?class=class-1", { files: true }, "textarea");
    await page.getByText("Ask about Cell Biology").waitFor({ timeout: 8000 });
    await sleep(400);
    // What the student's last turn carried, in the last request.
    const carried = () => {
      const turn = (
        mock
          .asked((r) => r.path === "/api/chat" && r.body?.job === "chat")
          .at(-1)?.body?.messages ?? []
      )
        .filter((m) => m.role === "user")
        .at(-1);
      return typeof turn?.content === "string"
        ? turn.content
        : JSON.stringify(turn?.content ?? "");
    };
    const saved = () => chatSaved()?.messages ?? [];
    mock.set({ fail: /\/storage\/v1\//, chat: "fail" });
    await page.getByLabel("Your question").fill("What does lecture 1 say?");
    await page.getByRole("button", { name: "Send" }).click();
    await toastSays(
      "Couldn't read Lecture 1.txt, so Lumi is answering without it."
    );
    await page
      .locator('main [role="alert"]')
      .first()
      .waitFor({ timeout: 8000 });
    must(
      !carried().includes("Stored text for the test."),
      "the file was read although storage was failing"
    );
    must(
      await untilTrue(() => saved()[0]?.unread?.[0] === "Lecture 1.txt"),
      `what was missed was saved as: ${JSON.stringify(saved()[0]?.unread)}`
    );

    // After a refresh as well: what was missed is kept with the question.
    mock.set({ fail: null, chat: "ok" });
    await page.reload();
    await page.getByLabel("Your question").waitFor({ timeout: 10000 });
    await sleep(1500);
    await page.getByRole("button", { name: "Try again" }).click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .first()
      .waitFor({ timeout: 15000 });
    must(
      carried().includes("Stored text for the test.") &&
        !/\[(Could not|Error reading)/.test(carried()),
      `tried again, it went out with: ${carried().replace(/\s+/g, " ").slice(0, 160)}`
    );
    must(
      await untilTrue(
        () =>
          saved().length === 2 &&
          !saved()[0].unread &&
          saved()[0].contextContent.includes("Stored text for the test.")
      ),
      "the saved question does not hold the material it read"
    );
  }
);
await extra(
  "ask (signed in): a class attached",
  "when the class's material cannot be read it says so, and the list of what Lumi can read does not say there are no classes",
  async () => {
    await at(
      "/ask?class=class-1",
      { files: true, behave: { fail: /^GET \/rest\/v1\/files$/ } },
      "textarea"
    );
    await page
      .getByText("Couldn't load this class's material")
      .waitFor({ timeout: 12000 });
    await page
      .getByRole("button", { name: "Add material or change how Lumi answers" })
      .click();
    await page.getByRole("menuitem", { name: "Use class material" }).click();
    await dialog().waitFor();
    await dialog()
      .getByText("Couldn't load your classes.")
      .waitFor({ timeout: 5000 });
    must(
      (await dialog().getByText("You don't have any classes").count()) === 0,
      "it says there are no classes, of someone whose classes could not be read"
    );
    mock.set({ fail: null });
    await dialog().getByRole("button", { name: "Try again" }).click();
    await dialog().getByText("Cell Biology").waitFor({ timeout: 8000 });
  }
);
await extra(
  "class: materials (signed in)",
  "a file that cannot be opened says so, and Try again opens it",
  async () => {
    // It said "try again" and gave nothing to try with.
    await at(
      "/library/class-1?tab=materials&file=file-1",
      { files: true, behave: { fail: /\/storage\/v1\// } },
      "main h1"
    );
    const viewer = page
      .locator('[role="dialog"]')
      .filter({ hasText: "Lecture 1.txt" });
    await viewer
      .getByText("Couldn't open this file")
      .waitFor({ timeout: 12000 });
    mock.set({ fail: null });
    await viewer.getByRole("button", { name: "Try again" }).click();
    await viewer
      .getByText("Couldn't open this file")
      .waitFor({ state: "detached", timeout: 8000 });
    must(
      (await viewer.locator("pre, img").count()) > 0,
      "the file is not shown after trying again"
    );
  }
);
await extra(
  "class: materials (signed in)",
  "the keyboard arriving on a file's row, or a finger landing on it, fetches no file; a mouse that rests on it does",
  async () => {
    await at("/library/class-1?tab=materials", { files: true });
    const row = page.locator('main [role="tabpanel"] ul > li button').first();
    await row.waitFor();
    await sleep(500);
    const fetched = () =>
      mock.asked(
        (r) => r.method === "GET" && /\/storage\/v1\/object\//.test(r.path)
      ).length;
    mock.log.length = 0;
    await row.focus();
    await sleep(700);
    must(fetched() === 0, "the keyboard on a row fetched its file");
    // A finger that lands on the row and turns into a scroll.
    const box = await row.boundingBox();
    await row.dispatchEvent("pointerdown", {
      pointerType: "touch",
      clientX: box.x + 20,
      clientY: box.y + 10,
      bubbles: true,
    });
    await row.dispatchEvent("pointercancel", {
      pointerType: "touch",
      bubbles: true,
    });
    await sleep(700);
    must(fetched() === 0, "a finger landing on a row fetched its file");
    await page.mouse.move(5, 5);
    await page.mouse.move(box.x + 40, box.y + 12, { steps: 4 });
    await sleep(900);
    must(
      fetched() === 1,
      `a mouse at rest on a row fetched ${fetched()} files`
    );
  }
);
await extra(
  "class: materials (signed in)",
  "a file is fetched from storage in one request, and not at all when it is opened a second time",
  async () => {
    // It used to be two, one after the other: an address, then the file.
    await at("/library/class-1?tab=materials", { files: true });
    const row = page.locator('main [role="tabpanel"] ul > li button').first();
    await row.waitFor();
    await sleep(500);
    const asked = () =>
      mock
        .asked((r) => /\/storage\/v1\//.test(r.path))
        .map((r) => `${r.method} ${r.path.replace(/^.*\/storage\/v1/, "")}`);
    const open = async () => {
      mock.log.length = 0;
      await row.focus();
      await page.keyboard.press("Enter");
      await dialog().locator("pre").waitFor({ timeout: 8000 });
      await sleep(300);
      const made = asked();
      await page.keyboard.press("Escape");
      await page.waitForFunction(
        () => !document.querySelector('[role="dialog"]'),
        null,
        { timeout: 4000 }
      );
      await sleep(200);
      return made;
    };
    const first = await open();
    must(
      first.length === 1 && first[0].startsWith("GET /object/files/"),
      `opening it asked storage for: ${JSON.stringify(first)}`
    );
    const second = await open();
    must(
      second.length === 0,
      `opening it again asked storage for: ${JSON.stringify(second)}`
    );
  }
);
/* ── 100 MB for each person ───────────────────────────────────────────── */
const MB = 1024 * 1024;
/** Open the class's files with so many megabytes already kept in another
 *  class: the limit is on everything a person keeps. The class has a small
 *  file of its own, so that is a little more than the round number; with
 *  `inAll`, the two together are exactly it. */
const kept = async (
  megabytes,
  address = "/library/class-1?tab=materials",
  { inAll = false } = {}
) => {
  mock.reset({ files: true, classes: 2 });
  const already = mock.tables.files.reduce((sum, f) => sum + f.size, 0);
  if (megabytes)
    mock.tables.files.push({
      id: "big-1",
      class_id: "class-2",
      user_id: USER,
      name: "A long recording.mp4",
      path: "class-2/long.mp4",
      size: megabytes * MB - (inAll ? already : 0),
      type: "video/mp4",
      created_at: new Date().toISOString(),
    });
  await freshStart(page);
  await page.goto(BASE + address);
  await page.locator("main h1").first().waitFor({ timeout: 15000 });
  await settle(page);
  mock.log.length = 0;
};
const roomLine = async () =>
  (
    await page
      .locator('main [role="tabpanel"] p[role="status"]')
      .allInnerTexts()
  )
    .join(" | ")
    .replace(/\s+/g, " ");
/** A file of so many bytes, on disk (too big to hand over in memory). */
const onDisk = (dir, name, bytes) => {
  const file = path.join(dir, name);
  fs.writeFileSync(file, Buffer.alloc(bytes, 97));
  return file;
};
await extra(
  "class: materials (signed in)",
  "a file there is no room for is refused before anything is sent, and one that fits goes in",
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(90);
      must(
        /You've used 90 MB of your 100 MB of storage\./.test(await roomLine()),
        `nearly full, the tab says "${await roomLine()}"`
      );
      await page
        .locator('main input[type="file"]')
        .setInputFiles(onDisk(dir, "twenty.txt", 20 * MB));
      // Just under 10 MB is left (a small file is kept too), and it is said
      // rounded down.
      await toastSays(
        'No room for "twenty.txt": you have 9 MB left of your 100 MB.'
      );
      must(
        mock.asked(
          (r) => r.method === "POST" && r.path.includes("/storage/v1/object/")
        ).length === 0 &&
          !mock.tables.files.some((f) => f.name === "twenty.txt"),
        "the file was sent, or kept, although there was no room for it"
      );
      await page
        .locator('main input[type="file"]')
        .setInputFiles(onDisk(dir, "five.txt", 5 * MB));
      await page
        .getByRole("button", { name: "Delete five.txt" })
        .waitFor({ timeout: 20000 });
      await sleep(400);
      must(
        mock.tables.files.some((f) => f.name === "five.txt") &&
          /You've used 95 MB of your 100 MB of storage\./.test(
            await roomLine()
          ),
        `after a file that fits, the tab says "${await roomLine()}"`
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials (signed in)",
  "two lots of files added a moment apart are let in one after the other, so the second cannot take the room the first is using",
  async () => {
    // Each read what was kept before the other's file was there, and both
    // went in: 95 MB kept, 3 and 3 added, 101 MB of 100.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(95);
      // Every answer takes a while, so the two are under way together.
      mock.set({ delay: 300 });
      const input = page.locator('main input[type="file"]');
      await input.setInputFiles(onDisk(dir, "first.txt", 3 * MB));
      await input.setInputFiles(onDisk(dir, "second.txt", 3 * MB));
      // Both are listed as on their way: the second lot does not take the
      // first lot's row off the list, nor the first ending the second's.
      const onTheirWay = page.locator("main li", { hasText: "Uploading" });
      await onTheirWay
        .nth(1)
        .waitFor({ timeout: 3000 })
        .catch(() => {});
      must(
        (await onTheirWay.count()) === 2,
        `${await onTheirWay.count()} files are shown as uploading, with two on their way`
      );
      await toastSays(
        'No room for "second.txt": you have 1 MB left of your 100 MB.'
      );
      await page
        .getByRole("button", { name: "Delete first.txt" })
        .waitFor({ timeout: 20000 });
      await sleep(600);
      const sent = mock.asked(
        (r) => r.method === "POST" && r.path.includes("/storage/v1/object/")
      );
      const total = mock.tables.files.reduce((sum, f) => sum + f.size, 0);
      must(
        sent.length === 1 &&
          mock.tables.files.some((f) => f.name === "first.txt") &&
          !mock.tables.files.some((f) => f.name === "second.txt") &&
          total <= 100 * MB,
        `${sent.length} files were sent and ${Math.round(total / MB)} MB is kept, of 100`
      );
      must(
        (await page.locator("main li", { hasText: "Uploading" }).count()) === 0,
        "a file is still shown as uploading after both were dealt with"
      );
    } finally {
      mock.set({ delay: 0 });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials (signed in)",
  "when some of a lot goes in and some does not, one line says both, with the reason",
  async () => {
    // One message is on screen at a time. "1 file added" used to replace
    // the reason the other was turned away in the moment it was shown.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(95);
      await page
        .locator('main input[type="file"]')
        .setInputFiles([
          onDisk(dir, "week-1.txt", 3 * MB),
          onDisk(dir, "week-2.txt", 3 * MB),
        ]);
      await page
        .getByRole("button", { name: "Delete week-1.txt" })
        .waitFor({ timeout: 20000 });
      const line = page.locator('[role="status"][aria-live="polite"] > div');
      await line
        .filter({ hasText: "1 file added, 1 was not." })
        .waitFor({ timeout: 8000 });
      const said = (
        await line.filter({ hasText: "1 file added, 1 was not." }).innerText()
      ).replace(/\s+/g, " ");
      must(
        said.startsWith(
          '1 file added, 1 was not. No room for "week-2.txt": you have 1 MB left of your 100 MB.'
        ) && /Make cards$/.test(said),
        `the line says "${said}"`
      );
      must(
        !mock.tables.files.some((f) => f.name === "week-2.txt"),
        "the file there was no room for was kept"
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials (signed in)",
  "a file still going up is there when the tab is left and come back to, and dropping it again does not store it twice",
  async () => {
    // The list of files on their way was the tab's own. Leaving it and
    // coming back showed none of them, as if the drop had been lost, and
    // dropping them again stored each twice.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(10);
      // Every answer takes long enough for the tab to be left meanwhile.
      mock.set({ delay: 1200 });
      const input = () => page.locator('main input[type="file"]');
      const onTheirWay = () =>
        page.locator("main li", { hasText: "Uploading" });
      const slides = onDisk(dir, "slides.txt", 3 * MB);
      await input().setInputFiles(slides);
      await onTheirWay().first().waitFor({ timeout: 3000 });
      await page.getByRole("tab", { name: /^Cards/ }).click();
      await page.getByRole("tab", { name: /^Materials/ }).click();
      await input().waitFor({ state: "attached", timeout: 5000 });
      must(
        (await onTheirWay().count()) === 1 &&
          (await onTheirWay().first().innerText()).includes("slides.txt"),
        `coming back to the tab, ${await onTheirWay().count()} files are shown as uploading, with one on its way`
      );
      await input().setInputFiles(slides);
      await toastSays("That file is already in this class.");
      await page
        .getByRole("button", { name: "Delete slides.txt" })
        .waitFor({ timeout: 30000 });
      await sleep(1500);
      const sent = mock.asked(
        (r) => r.method === "POST" && r.path.includes("/storage/v1/object/")
      );
      const rows = mock.tables.files.filter((f) => f.name === "slides.txt");
      must(
        sent.length === 1 && rows.length === 1,
        `the file was sent ${sent.length} times and is kept ${rows.length} times`
      );
    } finally {
      mock.set({ delay: 0 });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials (signed in)",
  "a file over 50 MB is turned away at once and never listed, and the last message still says so",
  async () => {
    // It used to wait its turn under "Uploading", with a spinner, for as
    // long as the files before it took, and was never sent.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(10);
      mock.set({ delay: 900 });
      const onTheirWay = () =>
        page.locator("main li", { hasText: "Uploading" });
      await page
        .locator('main input[type="file"]')
        .setInputFiles([
          onDisk(dir, "week-1.txt", 2000),
          onDisk(dir, "whole-textbook.pdf", 51 * MB),
        ]);
      await toastSays('"whole-textbook.pdf" is over 50 MB.');
      const listed = (await onTheirWay().allInnerTexts()).join(" | ");
      must(
        (await onTheirWay().count()) === 1 && listed.includes("week-1.txt"),
        `told while the other file is still going up, the list of those shows: ${listed.replace(/\s+/g, " ")}`
      );
      await page
        .getByRole("button", { name: "Delete week-1.txt" })
        .waitFor({ timeout: 30000 });
      await toastSays(
        '1 file added, 1 was not. "whole-textbook.pdf" is over 50 MB.'
      );
      must(
        mock.asked(
          (r) => r.method === "POST" && r.path.includes("/storage/v1/object/")
        ).length === 1,
        "the file that is too big was sent"
      );
    } finally {
      mock.set({ delay: 0 });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials (signed in)",
  "when one of the files chosen was in the class already, the last message says so",
  async () => {
    // "That file is already in this class." was replaced by "1 file added"
    // within a second of being shown.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(10);
      await page.locator('main input[type="file"]').setInputFiles([
        // The same name and size as the one the class has.
        onDisk(dir, "Lecture 1.txt", 1200),
        onDisk(dir, "week-2.txt", 2000),
      ]);
      await page
        .getByRole("button", { name: "Delete week-2.txt" })
        .waitFor({ timeout: 20000 });
      await toastSays("1 file added. 1 was already in this class.");
      await sleep(500);
      must(
        mock.tables.files.filter((f) => f.name === "Lecture 1.txt").length ===
          1,
        "the file that was there already was stored again"
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials (signed in)",
  "with the storage full it says so and what to do, and far from full it says nothing",
  async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(100, undefined, { inAll: true });
      must(
        (await roomLine()) ===
          "Your 100 MB of storage is full. Delete files you no longer need to add more.",
        `full, the tab says "${await roomLine()}"`
      );
      await page
        .locator('main input[type="file"]')
        .setInputFiles(onDisk(dir, "small.txt", 2000));
      await toastSays(
        'No room for "small.txt": your 100 MB of storage is full.'
      );
      must(
        !mock.tables.files.some((f) => f.name === "small.txt"),
        "a file was kept although the storage was full"
      );
      // Over by a small file: not "You're keeping 100 MB, which is over
      // your 100 MB", which is what the nearest megabyte made of it.
      await kept(100);
      must(
        (await roomLine()) ===
          "You're keeping 101 MB, which is over your 100 MB of storage. Nothing is removed, but you can't add files until you're under it.",
        `a little over, the tab says "${await roomLine()}"`
      );
      // Someone with a few files has no use for the arithmetic.
      await kept(0);
      must(
        (await roomLine()) === "",
        `far from full, the tab says "${await roomLine()}"`
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials (signed in)",
  "someone already over the limit keeps their files, is told so, and cannot add more until they are under it",
  async () => {
    // The limit came after their files did (one account kept 179 MB when it
    // was set at 100). Nothing is taken away, and nothing is hidden.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-room-"));
    try {
      await kept(179);
      must(
        /You're keeping 179 MB, which is over your 100 MB of storage\. Nothing is removed, but you can't add files until you're under it\./.test(
          await roomLine()
        ),
        `over the limit, the tab says "${await roomLine()}"`
      );
      must(
        (await page
          .getByRole("button", { name: "Delete Lecture 1.txt" })
          .count()) === 1,
        "the files they have are not listed"
      );
      await page
        .locator('main input[type="file"]')
        .setInputFiles(onDisk(dir, "small.txt", 2000));
      await toastSays(
        'No room for "small.txt": you\'re keeping 179 MB, over your 100 MB.'
      );
      must(
        mock.asked(
          (r) => r.method === "POST" && r.path.includes("/storage/v1/object/")
        ).length === 0,
        "the file was sent although they are over the limit"
      );
      // Their files still open, and can still be deleted to make room.
      await page.getByRole("button", { name: "Delete Lecture 1.txt" }).click();
      await dialog().getByRole("button", { name: "Delete file" }).click();
      await page
        .getByRole("button", { name: "Delete Lecture 1.txt" })
        .waitFor({ state: "detached", timeout: 6000 });
      await kept(179, "/settings");
      await page
        .getByText(
          "You're keeping 179 MB, which is over your 100 MB. Nothing is removed, but you can't add files until you're under it."
        )
        .waitFor({ timeout: 8000 });
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "settings",
  "it says how much storage is used, out of how much",
  async () => {
    await kept(95, "/settings");
    await page.getByText("95 MB of 100 MB used.").waitFor({ timeout: 8000 });
    const bar = page.getByRole("progressbar", { name: "Storage used" });
    must(
      (await bar.getAttribute("aria-valuenow")) === "95",
      `the bar stands at ${await bar.getAttribute("aria-valuenow")}`
    );
    // A few small files are not "0 MB".
    await kept(0, "/settings");
    await page
      .getByText("less than 1 MB of 100 MB used.")
      .waitFor({ timeout: 8000 });
  }
);
await extra(
  "admin: overview",
  "it says what is switched on, how many are on Pro or blocked, and what Lumi cost this week and for whom most",
  async () => {
    mock.reset({ aiPaused: true, signupsOpen: false });
    mock.tables.__people[2].is_pro = true;
    mock.tables.__people[3].is_blocked = true;
    await freshStart(page);
    await page.goto(BASE + "/admin");
    // The figure itself: the heading reads "Spent on Lumi this week" while it
    // is still being added up.
    await page
      .getByText(/\$\d[\d.,]* spent on Lumi this week/)
      .waitFor({ timeout: 10000 });
    const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
    must(
      /Lumi is paused: nobody gets answers/.test(text) &&
        /New accounts are closed\./.test(text) &&
        !/Maintenance mode is on/.test(text),
      "what is switched on is not said, or something off is"
    );
    must(/1 on Pro, 1 blocked\./.test(text), "the Pro and blocked counts");
    // The mock: every other person's tokens, 54,000 in all, $0.11.
    must(
      /\$0\.11 spent on Lumi this week/.test(text) &&
        /54,000 tokens in all/.test(text) &&
        /Person 10 \$0\.03, 16,500 tokens/.test(text),
      `the spend reads ${text.match(/\$[^.]*spent[^]{0,200}/)?.[0]}`
    );
    await page.getByRole("link", { name: "Change it in Controls" }).click();
    await page.getByRole("switch", { name: "Pause Lumi" }).waitFor();
    // Nothing switched on: no line at all.
    await at("/admin");
    must(
      !(await page.locator("main").innerText()).includes("Change it in"),
      "the line is there with nothing switched on"
    );
  }
);
await extra(
  "admin: overview",
  "it adds up what everyone keeps, beside what the storage plan holds, and says who is over their limit",
  async () => {
    mock.reset({ people: 12 });
    // Two people keep a lot; the rest keep a little, as the mock has it.
    mock.tables.__people[3].total_storage = 179 * MB;
    mock.tables.__people[5].total_storage = 60 * MB;
    await freshStart(page);
    await page.goto(BASE + "/admin");
    await page.getByText("have signed up").waitFor({ timeout: 12000 });
    const storage = (
      await page.locator('section[aria-label="Storage"]').innerText()
    ).replace(/\s+/g, " ");
    must(
      /^239 MB stored Of the 1 GB the storage plan holds for everyone together\./.test(
        storage
      ),
      `the overview says: ${storage.slice(0, 150)}`
    );
    must(
      /the most one keeps is 179 MB\. 1 is over the 100 MB each person may keep\./.test(
        storage
      ),
      `about the heaviest and the limit it says: ${storage.slice(60, 260)}`
    );
    // With nobody over, nothing is said about the limit.
    mock.reset({ people: 12 });
    await freshStart(page);
    await page.goto(BASE + "/admin");
    await page.getByText("have signed up").waitFor({ timeout: 12000 });
    must(
      !/over the 100 MB/.test(
        await page.locator('section[aria-label="Storage"]').innerText()
      ),
      "it says someone is over the limit when nobody is"
    );
  }
);

await extra(
  "admin",
  "when it cannot be found out whether this is an admin it says so, and Try again gets in",
  async () => {
    // The spinner used to turn for good ("This is taking longer than
    // usual"), on every tab.
    await at(
      "/admin",
      { behave: { fail: /^GET \/rest\/v1\/profiles$/ } },
      "main"
    );
    await page
      .getByText("Couldn't check your access.")
      .waitFor({ timeout: 12000 });
    must(
      (await h1(page)) === "Admin",
      `the page is headed "${await h1(page)}"`
    );
    mock.set({ fail: null });
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("have signed up").waitFor({ timeout: 8000 });
  }
);
await extra(
  "admin: controls",
  "when the settings cannot be read it says so, and Try again shows them",
  async () => {
    await at(
      "/admin?tab=controls",
      { behave: { fail: /^GET \/rest\/v1\/app_settings$/ } },
      "main h1"
    );
    await page
      .getByText("Couldn't load the settings.")
      .waitFor({ timeout: 12000 });
    mock.set({ fail: null });
    await page.getByRole("button", { name: "Try again" }).click();
    await page.getByText("Maintenance mode").waitFor({ timeout: 8000 });
  }
);
await extra(
  "admin",
  "messages that could not be read are not counted as none",
  async () => {
    await at(
      "/admin",
      { behave: { fail: /^GET \/rest\/v1\/support_tickets$/ } },
      "main h1"
    );
    await page.getByText("have signed up").waitFor({ timeout: 8000 });
    await sleep(4500);
    const tab = (
      await page.getByRole("tab", { name: /^Messages/ }).innerText()
    ).replace(/\s+/g, " ");
    must(tab === "Messages", `the tab says "${tab}"`);
  }
);
await extra(
  "help",
  "messages sent before that cannot be read are said, with a way to ask again",
  async () => {
    // One of this person's own, so that there is something to come back.
    const mine = () =>
      mock.tables.support_tickets.push({
        id: "mine-1",
        user_id: USER,
        email: "admin@example.test",
        category: "general",
        subject: "A question I sent last week",
        message: "A few lines about it.",
        status: "open",
        created_at: new Date(Date.now() - 6 * 86400000).toISOString(),
        updated_at: new Date(Date.now() - 6 * 86400000).toISOString(),
      });
    mock.reset({ behave: { fail: /^GET \/rest\/v1\/support_tickets$/ } });
    mine();
    await freshStart(page);
    await page.goto(BASE + "/support");
    await page
      .getByText("Couldn't load the messages you've sent before.")
      .waitFor({ timeout: 12000 });
    mock.set({ fail: null });
    await page
      .locator('section[aria-label="Your messages"]')
      .getByRole("button", { name: "Try again" })
      .click();
    await page
      .getByText("A question I sent last week")
      .waitFor({ timeout: 8000 });
    must(
      (await page.getByText("Couldn't load the messages").count()) === 0,
      "the line stayed after they were read"
    );
  }
);
await extra(
  "class: cards (signed in)",
  "Undo that fails says so, and trying again brings the card back",
  async () => {
    await at("/library/class-1", {}, "main h1");
    const rows = () =>
      page
        .locator('main [role="tabpanel"] ul > li > button[aria-expanded]')
        .count();
    const before = await rows();
    await page
      .locator('main [role="tabpanel"] ul > li > button[aria-expanded]')
      .first()
      .click();
    await page.getByRole("button", { name: "Delete" }).click();
    await page.getByRole("button", { name: "Undo" }).waitFor({ timeout: 5000 });
    mock.set({ fail: /^PATCH \/rest\/v1\/flashcard_history$/ });
    await page.getByRole("button", { name: "Undo" }).click();
    // It used to fail without a word: the card stayed deleted behind an
    // Undo that had seemed to work.
    await toastSays("Couldn't bring the card back.");
    must(
      (await rows()) === before - 1,
      "the card is listed although it was not brought back"
    );
    mock.set({ fail: null });
    await page.getByRole("button", { name: "Try again" }).click();
    await page.waitForFunction(
      (n) =>
        document.querySelectorAll(
          'main [role="tabpanel"] ul > li > button[aria-expanded]'
        ).length === n,
      before,
      { timeout: 6000 }
    );
  }
);
await extra(
  "test (signed in)",
  "a result that could not be saved can be saved again",
  async () => {
    // "This attempt couldn't be saved" used to be the end of it.
    await at(
      "/library/class-1/test",
      { behave: { fail: /^POST \/rest\/v1\/quiz_history$/ } },
      "main h1"
    );
    // With no test waiting, its address leads to the class's tests and the
    // dialog that sets one up.
    await dialog().waitFor({ timeout: 8000 });
    await dialog().getByRole("radio", { name: "10", exact: true }).click();
    await dialog().getByRole("button", { name: "Start test" }).click();
    await page
      .getByText("Made-up test question 1?")
      .waitFor({ timeout: 15000 });
    for (let i = 0; i < 10; i++) {
      await page.locator('main [role="radio"]').first().click();
      if (i < 9) await page.getByRole("button", { name: "Next" }).click();
    }
    await page.getByRole("button", { name: "Finish test" }).click();
    await page.getByText("10 of 10 correct").waitFor({ timeout: 10000 });
    await page
      .getByText("This attempt couldn't be saved.")
      .waitFor({ timeout: 8000 });
    must(
      mock.tables.quiz_history.length === 0,
      "it was saved although the save was made to fail"
    );
    mock.set({ fail: null });
    await page.getByRole("button", { name: "Save this attempt" }).click();
    await page.waitForFunction(
      () => new URLSearchParams(location.search).has("attempt"),
      null,
      { timeout: 8000 }
    );
    must(
      mock.tables.quiz_history.length === 1 &&
        (await page.getByText("This attempt couldn't be saved.").count()) ===
          0 &&
        (await page
          .getByRole("button", { name: "Save this attempt" })
          .count()) === 0,
      "the attempt was not saved, or the page still says it was not"
    );
  }
);
await extra(
  "test (signed in)",
  "a result saved while the screen was being left by the browser's Back is saved once, and is not offered for saving again",
  async () => {
    await at(
      "/library/class-1/test",
      { behave: { fail: /^POST \/rest\/v1\/quiz_history$/ } },
      "main h1"
    );
    await dialog().waitFor({ timeout: 8000 });
    await dialog().getByRole("radio", { name: "10", exact: true }).click();
    await dialog().getByRole("button", { name: "Start test" }).click();
    await page
      .getByText("Made-up test question 1?")
      .waitFor({ timeout: 15000 });
    for (let i = 0; i < 10; i++) {
      await page.locator('main [role="radio"]').first().click();
      if (i < 9) await page.getByRole("button", { name: "Next" }).click();
    }
    await page.getByRole("button", { name: "Finish test" }).click();
    await page
      .getByText("This attempt couldn't be saved.")
      .waitFor({ timeout: 10000 });
    mock.set({ fail: null });
    // Saved, and left before the save has come back.
    await page.getByRole("button", { name: "Save this attempt" }).click();
    await page.goBack();
    await page.waitForFunction(
      () => location.pathname === "/library/class-1",
      null,
      { timeout: 6000 }
    );
    await sleep(1200);
    must(
      mock.tables.quiz_history.length === 1,
      `${mock.tables.quiz_history.length} attempts were saved`
    );
    must(
      pathOf(page).startsWith("/library/class-1?"),
      `the save pulled the screen to ${pathOf(page)}`
    );
    await page.goForward();
    await sleep(1500);
    must(
      (await page.getByText("This attempt couldn't be saved.").count()) === 0 &&
        (await page
          .getByRole("button", { name: "Save this attempt" })
          .count()) === 0,
      "coming back, the saved attempt is offered for saving again"
    );
    must(
      mock.tables.quiz_history.length === 1,
      "the attempt was saved a second time"
    );
  }
);
await extra(
  "ask (signed in): an answer on the page",
  "trying again after the cards could not be saved does not make a second class",
  async () => {
    await answeredHere({ classes: 0 });
    await page
      .getByRole("button", { name: /Make cards/ })
      .last()
      .click();
    await dialog().waitFor();
    await dialog().locator("input").first().fill("Membranes");
    mock.set({ fail: /^POST \/rest\/v1\/flashcard_history$/ });
    const run = dialog()
      .getByRole("button", { name: /^(Make|Write)/ })
      .last();
    await run.click();
    await dialog()
      .getByText("Couldn't save the cards. Try again.")
      .waitFor({ timeout: 15000 });
    must(
      mock.tables.classes.length === 1,
      `${mock.tables.classes.length} classes were made by the first try`
    );
    mock.set({ fail: null });
    await dialog()
      .getByRole("button", { name: /^(Make|Write)/ })
      .last()
      .click();
    await dialog().waitFor({ state: "detached", timeout: 15000 });
    must(
      mock.tables.classes.length === 1 &&
        mock.tables.flashcard_history.length === 1,
      `after the second try there are ${mock.tables.classes.length} classes and ${mock.tables.flashcard_history.length} sets of cards`
    );
  }
);
await extra(
  "today (signed in)",
  "a streak is not stated from only part of the study days",
  async () => {
    // A run of days made of chats was drawn as "No streak yet" when the
    // read of the chats failed.
    await at(
      "/today",
      { behave: { fail: /^GET \/rest\/v1\/conversations$/ } },
      "main h1"
    );
    await page
      .getByText("Couldn't check your streak just now.")
      .waitFor({ timeout: 12000 });
    await at(
      "/progress",
      { behave: { fail: /^GET \/rest\/v1\/conversations$/ } },
      "main h1"
    );
    await page
      .getByText("so the streak isn't shown")
      .waitFor({ timeout: 12000 });
    must(
      (await page.getByText(/\d+ day streak/).count()) === 0,
      "a streak is still stated"
    );
  }
);

/* ── Lumi stopped by an admin, as people see it ───────────────────────── */

const PAUSED =
  "Lumi's answers, cards and tests are paused. Everything you've made is here, and reviewing works as usual.";
const BLOCKED = "Lumi is turned off for this account.";
await extra(
  "lumi stopped",
  "while Lumi is paused, Ask, Add cards and a new test say so, and nothing is asked of Lumi",
  async () => {
    await at("/ask", { aiPaused: true }, "main");
    await page.getByText(PAUSED).waitFor({ timeout: 5000 });
    await at("/library/class-1?tab=cards", { aiPaused: true, files: true });
    await page.getByRole("button", { name: "Add cards" }).click();
    await dialog().getByText(PAUSED).waitFor({ timeout: 5000 });
    must(
      await dialog()
        .getByRole("button", { name: /^Make \d+ cards$/ })
        .isDisabled(),
      "Make cards can still be pressed"
    );
    await page.keyboard.press("Escape");
    must(
      mock.asked((r) => r.path === "/api/chat").length === 0,
      "Lumi was asked something while paused"
    );
  }
);
await extra(
  "lumi stopped",
  "a blocked account is told so where it would ask, and the server's refusal reads the same",
  async () => {
    await at("/ask", { blocked: true, admin: false }, "main");
    await page.getByText(BLOCKED, { exact: false }).first().waitFor({
      timeout: 5000,
    });
    // Asked all the same (the screen does not stop the box): the answer
    // is the server's refusal, said in the chat.
    await page.getByLabel("Your question").fill("What is osmosis?");
    await page.getByRole("button", { name: "Send" }).click();
    await page
      .locator("main")
      .getByText(BLOCKED, { exact: false })
      .nth(1)
      .waitFor({ timeout: 8000 });
  }
);
await extra(
  "lumi stopped",
  "with sign-ups closed, the sign-in page says so, and a refused new account is told why",
  async () => {
    mock.reset({ signupsOpen: false });
    // Signed out, and kept so: the test puts a session back on every load
    // unless told not to.
    await page.goto(BASE + "/privacy");
    await page.evaluate((key) => {
      sessionStorage.setItem("__signed_out", "1");
      localStorage.removeItem(key);
    }, STORAGE_KEY);
    await page.goto(BASE + "/login");
    await page
      .getByText(
        "New accounts are closed, so this is for people who already have one."
      )
      .waitFor({ timeout: 5000 });
    await page.goto(
      BASE +
        "/auth/callback?error=server_error&error_description=Database+error+saving+new+user"
    );
    await page
      .getByRole("heading", { name: "New accounts are closed" })
      .waitFor({ timeout: 8000 });
    await page.evaluate(() => sessionStorage.removeItem("__signed_out"));
  }
);

errors.length && console.log("page errors:", [...new Set(errors)].slice(0, 10));
await browser.close();
process.exit(summarize("signed-in screens") ? 1 : 0);
