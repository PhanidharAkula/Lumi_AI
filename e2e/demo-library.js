// Every control on the study screens, in the demo: the frame, Today, the
// library, a class and all its dialogs.
import {
  BASE,
  CLASS,
  P,
  SHELL,
  open,
  state,
  extra,
  react,
  reactNav,
  must,
  pathOf,
  h1,
  settle,
  sleep,
  demoAt,
  summarize,
  themeButton,
} from "./lib.js";

const { browser, page, errors } = await open();
const goes = (address, heading) => (el) =>
  react(page, () => el.click(), P.page, [address, heading]);
const opens = (title) => (el) => react(page, () => el.click(), P.dialog, title);
const dialog = () => page.locator('[role="dialog"]').last();
const tabCount = async (name) =>
  Number(
    ((
      await page.getByRole("tab", { name: new RegExp(`^${name}`) }).innerText()
    ).match(/\d+/) ?? ["-1"])[0]
  );
const CLASSES = {
  "Data Structures": "demo-class-cs",
  "Cell Biology": "demo-class-bio",
  Microeconomics: "demo-class-econ",
};
const classLink = async (el, { name }) => {
  const cls = Object.keys(CLASSES).find((c) => name.startsWith(c));
  return react(page, () => el.click(), P.page, [
    `/library/${CLASSES[cls]}`,
    cls,
  ]);
};
const FILE = (
  name = "notes.txt",
  text = "Osmosis is the movement of water across a membrane. ".repeat(20),
  mimeType = "text/plain"
) => ({ name, mimeType, buffer: Buffer.from(text) });

/* ── The frame around every screen ────────────────────────────────────── */
const current = (label) =>
  page
    .getByRole("navigation", { name: "Main" })
    .getByRole("link", { name: label })
    .first()
    .getAttribute("aria-current");
await state(
  page,
  "frame",
  () => demoAt(page, "/progress"),
  [
    ["button | Switch to the dark theme", themeButton(page)],
    [
      "button | Skip to content",
      async (el) => {
        await page.keyboard.press("Tab");
        if (!(await el.evaluate((e) => e === document.activeElement)))
          await page.keyboard.press("Alt+Tab");
        const byKey = await el.evaluate((e) => e === document.activeElement);
        if (!byKey) await el.focus();
        await sleep(250);
        const box = await el.boundingBox();
        must(
          box && box.y >= 0 && box.x >= 0,
          "it stays off screen when it has focus"
        );
        const ms = await react(
          page,
          () => page.keyboard.press("Enter"),
          () => document.activeElement?.id === "content"
        );
        return ms;
      },
    ],
    [
      /^button \| Sign in( to use your own notes)?$/,
      (el) =>
        reactNav(
          page,
          () => el.click(),
          async () =>
            pathOf(page) === "/login" &&
            (await h1(page)) === "Sign in" &&
            (await page.evaluate(() => sessionStorage.getItem("lumi:demo"))) ===
              null
        ),
    ],
    [
      "link | Lumi AI, go to Today",
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            location.pathname === "/today" &&
            !!document.querySelector("main h1")
        ),
    ],
    [
      /^link \| (\d+\+? )?Today( \d+)?$/,
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            location.pathname === "/today" &&
            !!document.querySelector("main h1")
        );
        must(
          (await current(/Today/)) === "page",
          "Today is not marked as the current page"
        );
        return ms;
      },
    ],
    [
      "link | Library",
      async (el) => {
        const ms = await goes("/library", "Library")(el);
        must(
          (await current("Library")) === "page",
          "Library is not marked as the current page"
        );
        return ms;
      },
    ],
    [
      "link | Ask",
      async (el) => {
        const ms = await goes("/ask", "Ask Lumi")(el);
        must(
          (await current("Ask")) === "page",
          "Ask is not marked as the current page"
        );
        return ms;
      },
    ],
    [
      "link | Progress",
      async () => {
        await page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Library" })
          .first()
          .click();
        await page.getByRole("heading", { name: "Library" }).waitFor();
        const link = page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: "Progress" })
          .first();
        const ms = await react(page, () => link.click(), P.page, [
          "/progress",
          "Progress",
        ]);
        must(
          (await current("Progress")) === "page",
          "Progress is not marked as the current page"
        );
        return ms;
      },
    ],
    ["button | Demo", (el) => react(page, () => el.click(), P.menu)],
  ],
  { ignore: [/^link \| (Data Structures|Cell Biology|Microeconomics)/] }
);

const openAccount = async () => {
  await demoAt(page, "/today");
  await page.getByRole("button", { name: "Demo", exact: true }).click();
  await page.getByRole("menu").waitFor();
  await sleep(220);
};
await state(
  page,
  "account menu (demo)",
  openAccount,
  [
    ["button | Demo", (el) => react(page, () => el.click(), P.noMenu)],
    ["menuitem | Settings", goes("/settings", "Settings")],
    ["menuitem | Help and feedback", goes("/support", "Help and feedback")],
    [
      "menuitem | Leave the demo",
      async (el) => {
        // A mark on the page: gone if leaving loaded the page afresh.
        await page.evaluate(() => {
          window.__here = true;
        });
        const ms = await reactNav(
          page,
          () => el.click(),
          async () =>
            pathOf(page) === "/" &&
            /Study what you're/.test(await h1(page)) &&
            (await page.evaluate(() => sessionStorage.getItem("lumi:demo"))) ===
              null
        );
        must(
          await page.evaluate(() => window.__here === true),
          "leaving the demo loaded the page afresh"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "account menu (demo)",
  "Escape closes it and gives the keyboard back to its button",
  async () => {
    await openAccount();
    await page.keyboard.press("ArrowDown");
    must(
      (await page.evaluate(() =>
        document.activeElement?.textContent?.trim()
      )) === "Settings",
      "the down arrow did not move to the first item"
    );
    await page.keyboard.press("ArrowUp");
    must(
      (await page.evaluate(() =>
        document.activeElement?.textContent?.trim()
      )) === "Leave the demo",
      "the up arrow did not wrap to the last item"
    );
    const ms = await react(page, () => page.keyboard.press("Escape"), P.noMenu);
    must(
      (await page.evaluate(() =>
        document.activeElement?.getAttribute("aria-haspopup")
      )) === "menu",
      "the keyboard was not put back on the button"
    );
    return ms;
  }
);
await extra(
  "account menu (demo)",
  "a press anywhere else closes it",
  async () => {
    await openAccount();
    const view = page.viewportSize();
    return react(
      page,
      () =>
        page.mouse.click(
          Math.round(view.width * 0.25),
          Math.round(view.height * 0.7)
        ),
      P.noMenu
    );
  }
);

/* ── Today ────────────────────────────────────────────────────────────── */
await state(page, "today", () => demoAt(page, "/today"), [
  ["link | Start review", goes("/review", "Review")],
  ["button | New class", opens("New class")],
  [
    /^link \| (Data Structures|Cell Biology|Microeconomics) /,
    classLink,
    { each: true },
  ],
]);
await extra(
  "today",
  "a class opened from Today offers the way back to Today",
  async () => {
    await demoAt(page, "/today");
    await page.getByRole("link", { name: /^Cell Biology/ }).click();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    const back = page.locator("main a").first();
    must(
      (await back.innerText()).trim() === "Today",
      `the link says ${(await back.innerText()).trim()}`
    );
    return react(
      page,
      () => back.click(),
      () =>
        location.pathname === "/today" && !!document.querySelector("main h1")
    );
  }
);

/* ── Library, and making a class ──────────────────────────────────────── */
await state(page, "library", () => demoAt(page, "/library"), [
  ["button | New class", opens("New class")],
  [
    /^link \| (Data Structures|Cell Biology|Microeconomics) /,
    classLink,
    { each: true },
  ],
]);

const openNewClass = async () => {
  await demoAt(page, "/library");
  await page.getByRole("button", { name: "New class" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "new class",
  openNewClass,
  [
    [
      "input:text | Name",
      async (el) => {
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the name field does not have the keyboard when the dialog opens"
        );
        await el.pressSequentially("Organic Chemistry");
        must(
          (await el.inputValue()) === "Organic Chemistry",
          "typing did not land in the field"
        );
        must((await el.getAttribute("maxlength")) === "80", "no length limit");
      },
    ],
    [
      "input:text | Course code or note (optional)",
      async (el) => {
        await el.fill("CHEM 201");
        must(
          (await el.inputValue()) === "CHEM 201",
          "typing did not land in the field"
        );
      },
    ],
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        await sleep(200);
        must(
          (await page.locator("main a[href^='/library/']").count()) === 3,
          "a class was made anyway"
        );
        return ms;
      },
    ],
    [
      "button | Create class",
      async (el) => {
        const empty = await react(
          page,
          () => el.click(),
          P.text,
          "Give the class a name."
        );
        must(
          (await dialog().count()) === 1,
          "the dialog closed on an empty name"
        );
        await dialog().getByLabel("Name").fill("Organic Chemistry");
        await dialog()
          .getByLabel(/Course code/)
          .fill("CHEM 201");
        must(
          (await dialog().getByText("Give the class a name.").count()) === 0,
          "the error stayed after typing"
        );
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
        await sleep(300);
        must(
          /CHEM 201\. Created [A-Z][a-z]{2} \d{1,2}, \d{4}\. No cards\./.test(
            await page.locator("main").innerText()
          ),
          "the note or the empty state is missing"
        );
        must((await dialog().count()) === 0, "the dialog is still up");
        return Math.max(empty, ms);
      },
    ],
  ],
  { ignore: [] }
);
await extra("new class", "Enter in the name field creates it", async () => {
  await openNewClass();
  await dialog().getByLabel("Name").fill("Thermodynamics");
  return react(
    page,
    () => page.keyboard.press("Enter"),
    ([re, heading]) =>
      new RegExp(re).test(location.pathname) &&
      [...document.querySelectorAll("h1")].some((h) =>
        h.textContent.includes(heading)
      ),
    ["^/library/[0-9a-f-]{36}$", "Thermodynamics"]
  );
});
await extra(
  "new class",
  "Escape closes it and gives the keyboard back to the button",
  async () => {
    await openNewClass();
    const ms = await react(
      page,
      () => page.keyboard.press("Escape"),
      P.noDialog
    );
    await sleep(250);
    must(
      (await page.evaluate(() =>
        document.activeElement?.textContent?.trim()
      )) === "New class",
      "the keyboard did not go back to New class"
    );
    return ms;
  }
);
await extra(
  "new class",
  "a press on the dimmed page behind closes it",
  async () => {
    await openNewClass();
    return react(page, () => page.mouse.click(8, 8), P.noDialog);
  }
);
await extra("new class", "Tab stays inside the dialog", async () => {
  await openNewClass();
  for (let i = 0; i < 9; i++) {
    await page.keyboard.press("Tab");
    must(
      await page.evaluate(
        () => !!document.activeElement?.closest('[role="dialog"]')
      ),
      `Tab number ${i + 1} left the dialog`
    );
  }
  for (let i = 0; i < 5; i++) {
    await page.keyboard.press("Shift+Tab");
    must(
      await page.evaluate(
        () => !!document.activeElement?.closest('[role="dialog"]')
      ),
      `Shift+Tab number ${i + 1} left the dialog`
    );
  }
});
await extra(
  "new class",
  "the new class is still there after a refresh, and is listed in the library",
  async () => {
    await openNewClass();
    await dialog().getByLabel("Name").fill("Linear Algebra");
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Linear Algebra" }).waitFor();
    await page.reload();
    await page.getByRole("heading", { name: "Linear Algebra" }).waitFor();
    await page.goto(BASE + "/library");
    await page.getByRole("heading", { name: "Library" }).waitFor();
    await settle(page);
    must(
      (await page.getByRole("link", { name: /^Linear Algebra/ }).count()) === 1,
      "it is not in the library"
    );
  }
);

/* ── A class: the page and its Cards tab ──────────────────────────────── */
const CARD_ROW = /^button \| .+ (Due|New|Back .+)$/;
const BASE_CLASS = [
  /^link \| /,
  /^tab \| /,
  /^button \| (Class options|Add cards|Write a card)$/,
  /^input:text \| Find a card$/,
  CARD_ROW,
];
const rowsShown = () =>
  page
    .locator('main [role="tabpanel"] ul > li > button[aria-expanded]')
    .count();
await state(page, "class: cards", () => demoAt(page, CLASS), [
  ["link | Library #2", goes("/library", "Library")],
  ["button | Class options", (el) => react(page, () => el.click(), P.menu)],
  [
    /^link \| Review \d+ cards?$/,
    goes("/review?class=demo-class-bio", "Review"),
  ],
  [
    "link | Ask about this class",
    async (el) => {
      const ms = await react(
        page,
        () => el.click(),
        () =>
          location.pathname + location.search === "/ask?class=demo-class-bio" &&
          document.body.innerText.includes("Ask about Cell Biology")
      );
      return ms;
    },
  ],
  [
    /^tab \| Cards \d+$/,
    async (el) => {
      must(
        (await el.getAttribute("aria-selected")) === "true",
        "Cards is not the tab shown first"
      );
      await el.click();
      must(pathOf(page) === CLASS, "pressing the open tab changed the address");
    },
  ],
  [
    /^tab \| Materials \d+$/,
    async (el) => {
      const ms = await react(
        page,
        () => el.click(),
        () =>
          location.search === "?tab=materials" &&
          document.body.innerText.includes("Add files")
      );
      must(
        (await el.getAttribute("aria-selected")) === "true",
        "not marked as selected"
      );
      return ms;
    },
  ],
  [
    /^tab \| Tests \d+$/,
    async (el) => {
      const ms = await react(
        page,
        () => el.click(),
        () =>
          location.search === "?tab=tests" &&
          document.body.innerText.includes("New practice test")
      );
      must(
        (await el.getAttribute("aria-selected")) === "true",
        "not marked as selected"
      );
      return ms;
    },
  ],
  ["button | Add cards", opens("Add cards")],
  ["button | Write a card", opens("Write a card")],
  [
    "input:text | Find a card",
    async (el) => {
      const all = await rowsShown();
      const ms = await react(
        page,
        () => el.fill("pump"),
        (n) =>
          document.querySelectorAll(
            'main [role="tabpanel"] ul > li > button[aria-expanded]'
          ).length < n && location.search === "?q=pump",
        all
      );
      const texts = await page
        .locator('main [role="tabpanel"] ul > li')
        .allInnerTexts();
      must(
        texts.length >= 1 && texts.length < all,
        `${texts.length} of ${all} cards shown`
      );
      await el.fill("zzzz");
      await sleep(250);
      must(
        (await page.getByText('No card matches "zzzz".').count()) === 1 &&
          (await rowsShown()) === 0,
        "no message for a search with no match"
      );
      // The cross in the box clears it, without the box moving: measured on
      // the page, not on the screen. On a short phone screen the box sits at
      // the bottom edge, and Playwright scrolls the page before it clicks
      // there (measured in WebKit: the scroll comes before the press).
      const cross = page.getByRole("button", { name: "Clear the search" });
      const onPage = () =>
        el.evaluate((box) => {
          const r = box.getBoundingClientRect();
          return {
            x: r.x + scrollX,
            y: r.y + scrollY,
            w: r.width,
            h: r.height,
          };
        });
      const at = await onPage();
      await cross.click();
      await sleep(250);
      must(
        (await rowsShown()) === all &&
          pathOf(page) === CLASS &&
          (await el.inputValue()) === "",
        "the cross did not bring every card back"
      );
      must(
        JSON.stringify(await onPage()) === JSON.stringify(at) &&
          !(await el.evaluate((box) => box === document.activeElement)),
        "the box moved, or a click put the keyboard in it (on a phone that opens the keyboard)"
      );
      return ms;
    },
  ],
  [
    CARD_ROW,
    async (el) => {
      const ms = await react(
        page,
        () => el.click(),
        () => {
          const b = document.querySelector('button[aria-expanded="true"]');
          return (
            !!b &&
            [...b.parentElement.querySelectorAll("button")].some(
              (x) => x.textContent.trim() === "Edit"
            )
          );
        }
      );
      must(
        (await el.getAttribute("aria-expanded")) === "true",
        "it did not open"
      );
      must(
        (await page.locator('button[aria-expanded="true"]').count()) === 1,
        "more than one card is open"
      );
      const shut = await react(
        page,
        () => el.click(),
        () =>
          ![...document.querySelectorAll("main button")].some(
            (x) => x.textContent.trim() === "Edit"
          )
      );
      must(
        (await el.getAttribute("aria-expanded")) === "false",
        "a second press did not close it"
      );
      must(shut <= 320, `closing took ${shut} ms to finish`);
      return ms;
    },
    { each: true },
  ],
]);
await extra(
  "class: cards",
  "an opened card says which file it was written from",
  async () => {
    await demoAt(page, CLASS);
    const row = page
      .locator('main [role="tabpanel"] ul > li')
      .filter({ has: page.locator("button[aria-expanded]") })
      .first();
    await row.locator("button[aria-expanded]").click();
    await page
      .locator('button[aria-expanded="true"]')
      .waitFor({ timeout: 3000 });
    await sleep(350);
    const said = (await row.innerText()).replace(/\s+/g, " ");
    must(
      /From Lecture 4 - Membranes and transport\.md/.test(said),
      `the open card says: ${said.slice(0, 200)}`
    );
  }
);
await extra(
  "class: cards",
  "the arrow keys move between the tabs, and the keyboard follows",
  async () => {
    await demoAt(page, CLASS);
    await page.getByRole("tab", { name: /^Cards/ }).focus();
    const ms = await react(
      page,
      () => page.keyboard.press("ArrowRight"),
      () => location.search === "?tab=materials"
    );
    await sleep(150);
    must(
      (
        await page.evaluate(() => document.activeElement?.textContent ?? "")
      ).startsWith("Materials"),
      "the keyboard stayed on the tab that was left"
    );
    await page.keyboard.press("ArrowRight");
    await sleep(150);
    must(
      pathOf(page) === CLASS + "?tab=tests",
      "the second arrow did not reach Tests"
    );
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await sleep(150);
    must(pathOf(page) === CLASS, "the left arrow did not come back to Cards");
    return ms;
  }
);
await extra(
  "class: cards",
  "opening one card closes the one that was open",
  async () => {
    await demoAt(page, CLASS);
    const list = page.locator(
      'main [role="tabpanel"] ul > li > button[aria-expanded]'
    );
    await list.nth(0).click();
    await sleep(300);
    await list.nth(2).click();
    await sleep(450);
    must(
      (await list.nth(0).getAttribute("aria-expanded")) === "false" &&
        (await list.nth(2).getAttribute("aria-expanded")) === "true",
      "both stayed open"
    );
  }
);

/* ── A card that is open: edit and delete ─────────────────────────────── */
const openCard = async () => {
  await demoAt(page, CLASS);
  await page
    .locator('main [role="tabpanel"] ul > li > button[aria-expanded]')
    .first()
    .click();
  await page.getByRole("button", { name: "Edit" }).waitFor();
  await sleep(400);
};
await state(
  page,
  "class: a card open",
  openCard,
  [
    ["button | Edit", opens("Edit card")],
    [
      "button | Delete",
      async (el) => {
        const before = await tabCount("Cards");
        const ms = await react(page, () => el.click(), P.toast, "Card deleted");
        await sleep(300);
        must(
          (await tabCount("Cards")) === before - 1 &&
            (await rowsShown()) === before - 1,
          "the card is still listed"
        );
        must(
          (await page.getByText("What is chemiosmosis?").count()) === 0,
          "the deleted card's text is still on the page"
        );
        return ms;
      },
    ],
  ],
  { ignore: [...SHELL, ...BASE_CLASS] }
);
const deleteCard = async () => {
  await openCard();
  await page.getByRole("button", { name: "Delete" }).click();
  await page.getByRole("button", { name: "Undo" }).waitFor();
  await sleep(200);
};
await state(
  page,
  "class: a card just deleted",
  deleteCard,
  [
    [
      "button | Undo",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () => document.body.innerText.includes("What is chemiosmosis?")
        );
        await sleep(300);
        must(
          (await tabCount("Cards")) === 16,
          "the count did not go back to 16"
        );
        must(
          (await page.getByRole("button", { name: "Undo" }).count()) === 0,
          "the message stayed after Undo"
        );
        return ms;
      },
    ],
  ],
  { ignore: [...SHELL, ...BASE_CLASS] }
);
await extra(
  "class: a card just deleted",
  "left alone, it stays deleted after a refresh, and the message goes away by itself",
  async () => {
    await deleteCard();
    await page.waitForFunction(
      () => !document.body.innerText.includes("Card deleted"),
      null,
      { timeout: 9000 }
    );
    await page.reload();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await settle(page);
    must((await tabCount("Cards")) === 15, "the card came back");
  }
);

const openEdit = async () => {
  await openCard();
  await page.getByRole("button", { name: "Edit" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "edit card",
  openEdit,
  [
    [
      "textarea | Question",
      async (el) => {
        must(
          (await el.inputValue()) === "What is chemiosmosis?",
          `it opened with "${await el.inputValue()}"`
        );
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the question does not have the keyboard when the dialog opens"
        );
        await el.fill("What is chemiosmosis, in one line?");
        must(
          (await el.inputValue()).endsWith("in one line?"),
          "typing did not land"
        );
      },
    ],
    [
      "textarea | Answer",
      async (el) => {
        must(
          (await el.inputValue()).length > 10,
          "the answer was not filled in"
        );
        await el.fill("Protons flow back through ATP synthase.");
        must(
          (await el.inputValue()) === "Protons flow back through ATP synthase.",
          "typing did not land"
        );
      },
    ],
    [
      "button | Cancel",
      async (el) => {
        await dialog()
          .getByLabel("Question")
          .fill("Changed and then cancelled");
        const ms = await react(page, () => el.click(), P.noDialog);
        await sleep(250);
        must(
          (await page.getByText("What is chemiosmosis?").count()) >= 1 &&
            (await page.getByText("Changed and then cancelled").count()) === 0,
          "the change was kept after Cancel"
        );
        return ms;
      },
    ],
    [
      "button | Save",
      async (el) => {
        await dialog().getByLabel("Answer").fill("");
        await el.click();
        await dialog()
          .getByText("A card needs both a question and an answer.")
          .waitFor({ timeout: 3000 });
        await dialog()
          .getByLabel("Question")
          .fill("What is chemiosmosis, briefly?");
        await dialog()
          .getByLabel("Answer")
          .fill("ATP made by protons flowing down their gradient.");
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            document.body.innerText.includes("What is chemiosmosis, briefly?")
        );
        await sleep(300);
        must(
          (await page
            .getByText("ATP made by protons flowing down their gradient.")
            .count()) === 1,
          "the new answer is not shown under the card"
        );
        must((await tabCount("Cards")) === 16, "the number of cards changed");
        return ms;
      },
    ],
  ],
  { ignore: [] }
);

const openWrite = async () => {
  await demoAt(page, CLASS);
  await page.getByRole("button", { name: "Write a card" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "write a card",
  openWrite,
  [
    [
      "textarea | Question",
      async (el) => {
        must(
          (await el.inputValue()) === "" &&
            (await el.evaluate((e) => e === document.activeElement)),
          "it did not open empty with the keyboard in it"
        );
        await el.fill("What is turgor pressure?");
        must(
          (await el.inputValue()) === "What is turgor pressure?",
          "typing did not land"
        );
      },
    ],
    [
      "textarea | Answer",
      async (el) => {
        await el.fill("The push of the cell's contents against its wall.");
        must(
          (await el.inputValue()).startsWith("The push"),
          "typing did not land"
        );
      },
    ],
    [
      "button | Cancel",
      async (el) => {
        await dialog().getByLabel("Question").fill("Never mind");
        const ms = await react(page, () => el.click(), P.noDialog);
        await sleep(250);
        must((await tabCount("Cards")) === 16, "a card was added anyway");
        return ms;
      },
    ],
    [
      "button | Add card",
      async (el) => {
        await el.click();
        await dialog()
          .getByText("A card needs both a question and an answer.")
          .waitFor({ timeout: 3000 });
        await dialog().getByLabel("Question").fill("What is turgor pressure?");
        await dialog()
          .getByLabel("Answer")
          .fill("The push of the cell's contents against its wall.");
        const ms = await react(page, () => el.click(), P.toast, "Card added");
        await sleep(300);
        must(
          (await dialog().count()) === 0 && (await tabCount("Cards")) === 17,
          "the card is not counted"
        );
        must(
          (await page
            .getByRole("button", { name: /^What is turgor pressure\? New$/ })
            .count()) === 1,
          "the new card is not in the list as New"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);

/* ── Add cards (Lumi writes them) ─────────────────────────────────────── */
const openAdd = async () => {
  await demoAt(page, CLASS);
  await page.getByRole("button", { name: "Add cards" }).click();
  await dialog().waitFor();
  await sleep(250);
};
const makeButton = () => dialog().locator("button").last();
await state(
  page,
  "add cards",
  openAdd,
  [
    [
      /^input:checkbox \| Lecture 4/,
      async (el) => {
        must(
          await el.isChecked(),
          "the class's file is not ticked to begin with"
        );
        const row = el.locator("xpath=..");
        const ms = await react(
          page,
          () => row.click(),
          () => {
            const b = [
              ...document.querySelectorAll('[role="dialog"] button'),
            ].at(-1);
            return b.disabled === true;
          }
        );
        must(!(await el.isChecked()), "the press did not untick it");
        await row.click();
        await sleep(150);
        must(
          (await el.isChecked()) && !(await makeButton().isDisabled()),
          "ticking it again did not bring the button back"
        );
        await el.focus();
        await page.keyboard.press("Space");
        await sleep(120);
        must(!(await el.isChecked()), "Space did not untick it");
        return ms;
      },
    ],
    [
      /^radio \| (10|20|30)$/,
      async (el, { name }) => {
        const ms = await react(
          page,
          () => el.click(),
          (n) =>
            [...document.querySelectorAll('[role="dialog"] button')]
              .at(-1)
              .textContent.trim() === `Make ${n} cards`,
          name
        );
        must(
          (await el.getAttribute("aria-checked")) === "true" &&
            (await dialog()
              .locator('[role="radio"][aria-checked="true"]')
              .count()) === 1,
          "not the one choice marked"
        );
        return ms;
      },
      { each: true },
    ],
    [
      "input:text | Focus (optional)",
      async (el) => {
        await el.fill("Active transport");
        must(
          (await el.inputValue()) === "Active transport",
          "typing did not land"
        );
        must((await el.getAttribute("maxlength")) === "200", "no length limit");
      },
    ],
    ["button | Cancel", (el) => react(page, () => el.click(), P.noDialog)],
    [
      "button | Make 10 cards",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            /^(Reading|Writing)/.test(
              [...document.querySelectorAll('[role="dialog"] button')]
                .at(-1)
                .textContent.trim()
            )
        );
        must(
          (await dialog().getByRole("button", { name: "Stop" }).count()) === 1,
          "Cancel did not become Stop"
        );
        must(
          await dialog().getByLabel("Focus (optional)").isDisabled(),
          "the form can still be changed while Lumi works"
        );
        await page.keyboard.press("Escape");
        await sleep(200);
        must(
          (await dialog().count()) === 1,
          "Escape closed the dialog in the middle of the work"
        );
        await page.waitForFunction(
          () => document.querySelectorAll('[role="dialog"]').length === 0,
          null,
          { timeout: 15000 }
        );
        await page.getByText("10 new cards added.").waitFor({ timeout: 4000 });
        must(
          (await tabCount("Cards")) === 26,
          `the tab says ${await tabCount("Cards")} cards`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "add cards",
  "Stop, part-way, ends the work and adds nothing",
  async () => {
    await openAdd();
    await makeButton().click();
    await dialog().getByRole("button", { name: "Stop" }).waitFor();
    await sleep(1500);
    const ms = await react(
      page,
      () => dialog().getByRole("button", { name: "Stop" }).click(),
      () =>
        [...document.querySelectorAll('[role="dialog"] button')]
          .at(-1)
          .textContent.trim() === "Make 10 cards"
    );
    must(
      (await dialog().locator('[role="alert"]').count()) === 0,
      "stopping was reported as an error"
    );
    await dialog().getByRole("button", { name: "Cancel" }).click();
    await sleep(400);
    must((await tabCount("Cards")) === 16, "cards were added after Stop");
    return ms;
  }
);
await extra(
  "add cards",
  "Enter in the focus field starts the work",
  async () => {
    await openAdd();
    await dialog().getByLabel("Focus (optional)").fill("Osmosis");
    return react(
      page,
      () => page.keyboard.press("Enter"),
      () =>
        /^(Reading|Writing)/.test(
          [...document.querySelectorAll('[role="dialog"] button')]
            .at(-1)
            .textContent.trim()
        )
    );
  }
);
const addTen = async () => {
  await openAdd();
  await makeButton().click();
  await page.getByText("10 new cards added.").waitFor({ timeout: 15000 });
  await sleep(300);
};
await state(
  page,
  "class: cards just added",
  addTen,
  [
    [
      /^button \| Remove them$/,
      async (el) => {
        // A whole set goes at once, for good, so it asks first.
        const ms = await opens("Remove the 10 new cards?")(el);
        await sleep(250);
        must(
          (await tabCount("Cards")) === 26 &&
            (await page.getByText("10 new cards added.").count()) === 1,
          "the cards went before the question was answered"
        );
        return ms;
      },
    ],
  ],
  { ignore: [...SHELL, ...BASE_CLASS] }
);
const removingNew = async () => {
  await addTen();
  await page.getByRole("button", { name: "Remove them" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "remove the new cards?",
  removingNew,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          (await tabCount("Cards")) === 26 &&
            (await page.getByText("10 new cards added.").count()) === 1,
          "Cancel removed the cards"
        );
        return ms;
      },
    ],
    [
      "button | Remove cards",
      async (el) => {
        must(
          /can't be undone/.test(await dialog().innerText()),
          "the dialog does not say it can't be undone"
        );
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the keyboard is not on the confirming button"
        );
        const ms = await react(
          page,
          () => el.click(),
          P.noText,
          "10 new cards added."
        );
        await page.getByText("10 cards removed").waitFor({ timeout: 4000 });
        must((await tabCount("Cards")) === 16, "the cards are still counted");
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "class: cards just added",
  "asking again when the demo has no more says so, in the dialog",
  async () => {
    await addTen();
    await page.getByRole("button", { name: "Add cards" }).click();
    await dialog().waitFor();
    await sleep(200);
    await makeButton().click();
    await dialog().locator('[role="alert"]').waitFor({ timeout: 5000 });
    must(
      /every sample card in the demo/.test(
        await dialog().locator('[role="alert"]').innerText()
      ),
      "no explanation"
    );
    must(
      (await makeButton().innerText()).trim() === "Make 10 cards",
      "the button did not come back"
    );
  }
);

/* ── Class options: rename and delete ─────────────────────────────────── */
const openOptions = async () => {
  await demoAt(page, CLASS);
  await page.getByRole("button", { name: "Class options" }).click();
  await page.getByRole("menu").waitFor();
  await sleep(220);
};
await state(
  page,
  "class options",
  openOptions,
  [
    ["button | Class options", (el) => react(page, () => el.click(), P.noMenu)],
    [
      "menuitem | Rename",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          P.dialog,
          "Rename class"
        );
        await sleep(250);
        must(
          await page.evaluate(() => !document.querySelector('[role="menu"]')),
          "the menu stayed open behind the dialog"
        );
        return ms;
      },
    ],
    ["menuitem | Delete class", opens("Delete Cell Biology?")],
  ],
  { ignore: [] }
);
const openRename = async () => {
  await openOptions();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "rename class",
  openRename,
  [
    [
      "input:text | Name",
      async (el) => {
        must(
          (await el.inputValue()) === "Cell Biology",
          "the current name is not filled in"
        );
        await el.fill("Cell Biology II");
        must(
          (await el.inputValue()) === "Cell Biology II",
          "typing did not land"
        );
      },
    ],
    [
      "input:text | Course code or note (optional)",
      async (el) => {
        must(
          (await el.inputValue()) === "BIOL 201",
          "the current note is not filled in"
        );
        await el.fill("BIOL 301");
      },
    ],
    [
      "button | Cancel",
      async (el) => {
        await dialog().getByLabel("Name").fill("Something else");
        const ms = await react(page, () => el.click(), P.noDialog);
        await sleep(200);
        must(
          (await h1(page)) === "Cell Biology",
          "the name changed after Cancel"
        );
        return ms;
      },
    ],
    [
      "button | Save",
      async (el) => {
        await dialog().getByLabel("Name").fill("");
        await el.click();
        await dialog()
          .getByText("Give the class a name.")
          .waitFor({ timeout: 3000 });
        await dialog().getByLabel("Name").fill("Cell Biology II");
        await dialog()
          .getByLabel(/Course code/)
          .fill("BIOL 301");
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            document.querySelector("main h1")?.textContent.trim() ===
              "Cell Biology II"
        );
        must(
          /BIOL 301\./.test(await page.locator("main").innerText()),
          "the new note is not shown"
        );
        must(pathOf(page) === CLASS, "the address changed");
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
// Reached the way a person would, from the library, so that Back afterwards means something.
const openDelete = async () => {
  await demoAt(page, "/library");
  await page.getByRole("link", { name: /^Cell Biology/ }).click();
  await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
  await settle(page);
  await page.getByRole("button", { name: "Class options" }).click();
  await page.getByRole("menu").waitFor();
  await sleep(220);
  await page.getByRole("menuitem", { name: "Delete class" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "delete class",
  openDelete,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          pathOf(page) === CLASS && (await h1(page)) === "Cell Biology",
          "the class did not stay"
        );
        return ms;
      },
    ],
    [
      "button | Delete class",
      async (el) => {
        must(
          /also deletes its 16 cards, 1 file and 1 test, and any chats about it/.test(
            await dialog().innerText()
          ),
          `the dialog says: ${(await dialog().innerText()).replace(/\s+/g, " ").slice(0, 160)}`
        );
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the keyboard is not on the confirming button"
        );
        const ms = await react(page, () => el.click(), P.page, [
          "/library",
          "Library",
        ]);
        await page.getByText("Cell Biology deleted").waitFor({ timeout: 3000 });
        await sleep(300);
        must(
          (await page.locator("main a[href^='/library/']").count()) === 2,
          "the class is still in the library"
        );
        await page.goBack();
        await sleep(500);
        must(
          pathOf(page) === "/library",
          `Back after deleting leads to ${pathOf(page)}`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);

errors.length && console.log("page errors:", [...new Set(errors)].slice(0, 8));
await browser.close();
process.exit(summarize("demo: frame, Today, library, class and cards") ? 1 : 0);
