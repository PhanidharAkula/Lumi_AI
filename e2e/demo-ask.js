// Every control on the Ask screen and its dialogs, in the demo.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PHONE,
  P,
  SHELL,
  open,
  state,
  extra,
  react,
  must,
  pathOf,
  h1,
  sleep,
  demoAt,
  summarize,
} from "./lib.js";

const { browser, page, errors } = await open();
const dialog = () => page.locator('[role="dialog"]').last();
const opens = (title) => (el) => react(page, () => el.click(), P.dialog, title);
const FILE = (
  name = "notes.txt",
  text = "Osmosis is the movement of water across a membrane. ".repeat(20),
  mimeType = "text/plain"
) => ({ name, mimeType, buffer: Buffer.from(text) });
const PUMP =
  "Why does the sodium-potassium pump move 3 Na+ out but only 2 K+ in?";
const QUICK =
  "Why is quicksort O(n log n) on average if its worst case is O(n^2)?";
const ELASTIC =
  "Why does revenue fall when you raise the price of an elastic good?";
const STARTERS = {
  [PUMP]: ["The 3 Na+ / 2 K+ ratio", "One cycle"],
  [QUICK]: ["Why quicksort averages n log n", "The recurrence"],
  [ELASTIC]: ["Elastic demand and revenue", "A quick example"],
};
const COMPOSER = [
  /^textarea \| Your question$/,
  /^input:file \| $/,
  /^button \| Add material or change how Lumi answers$/,
  /^button \| Send$/,
];
const HEADER = [/^button \| (Past chats|New chat|Rename this chat)$/];
const copied = () => page.evaluate(() => window.__copied.at(-1));
const answering = () =>
  page.getByRole("button", { name: "Stop the answer" }).count();
const done = async (timeout = 20000) => {
  await page.getByRole("button", { name: "Send" }).waitFor({ timeout });
  await page
    .getByRole("button", { name: "Copy the answer" })
    .last()
    .waitFor({ timeout: 4000 });
  await sleep(250);
};
const ask = async (question) => {
  await page.getByLabel("Your question").fill(question);
  await page.getByRole("button", { name: "Send" }).click();
};
const thread = () =>
  page
    .locator("main .pb-4")
    .innerText()
    .catch(() => "");
const tokens = () => page.locator("main ul.contents > li").allInnerTexts();

/* ── The empty chat ───────────────────────────────────────────────────── */
await state(page, "ask: a new chat", () => demoAt(page, "/ask"), [
  ["button | Past chats", opens("Past chats")],
  [
    /^button \| Why (does|is) /,
    async (el, { name }) => {
      const [title, heading] = STARTERS[name];
      const ms = await react(
        page,
        () => el.click(),
        (q) =>
          [
            ...document.querySelectorAll("main .group\\/user .rounded-card"),
          ].some((b) => b.textContent.trim() === q) &&
          /Thinking|Stop the answer/.test(
            document.body.innerText +
              [...document.querySelectorAll("button")]
                .map((b) => b.getAttribute("aria-label"))
                .join(" ")
          ),
        name
      );
      must(
        (await answering()) === 1,
        "there is no way to stop the answer while it is being written"
      );
      await done();
      must(
        (await page
          .locator("main h2, main h3")
          .filter({ hasText: heading })
          .count()) >= 1,
        `the answer has no "${heading}" section`
      );
      must(
        (await page.locator("main").innerText()).indexOf("**") === -1 &&
          !(await page.locator("main").innerText()).includes("## "),
        "the answer shows its raw formatting marks"
      );
      await page.waitForFunction(
        (t) => document.querySelector("main h1")?.textContent.trim() === t,
        title,
        { timeout: 5000 }
      );
      must(
        (await page.getByRole("button", { name: "New chat" }).count()) === 1,
        "New chat did not appear"
      );
      return ms;
    },
    { each: true },
  ],
  [
    "textarea | Your question",
    async (el) => {
      must(
        await page.getByRole("button", { name: "Send" }).isDisabled(),
        "Send is live with nothing written"
      );
      await el.pressSequentially("What is ATP");
      must(
        !(await page.getByRole("button", { name: "Send" }).isDisabled()),
        "Send did not come alive"
      );
      await page.keyboard.press("Shift+Enter");
      await el.pressSequentially("in one line?");
      must(
        (await el.inputValue()) === "What is ATP\nin one line?",
        "Shift+Enter did not start a new line"
      );
      if (PHONE) {
        await page.keyboard.press("Enter");
        await sleep(150);
        must(
          (await el.inputValue()).endsWith("\n") && (await answering()) === 0,
          "on a touch keyboard Return sent the message instead of starting a line"
        );
        await el.fill("What is ATP in one line?");
        return react(
          page,
          () => page.getByRole("button", { name: "Send" }).click(),
          (q) =>
            [
              ...document.querySelectorAll("main .group\\/user .rounded-card"),
            ].some((b) => b.textContent.trim() === q),
          "What is ATP in one line?"
        );
      }
      const ms = await react(
        page,
        () => page.keyboard.press("Enter"),
        (q) =>
          [
            ...document.querySelectorAll("main .group\\/user .rounded-card"),
          ].some((b) => b.textContent.trim() === q),
        "What is ATP\nin one line?"
      );
      must(
        (await el.inputValue()) === "",
        "the box was not emptied after sending"
      );
      await done();
      must(
        /I'm running in the demo/.test(await thread()),
        "no answer came back"
      );
      return ms;
    },
  ],
  [
    /^input:file \| $/,
    async (el) => {
      await el.setInputFiles(FILE());
      await page
        .getByRole("button", { name: "Remove notes.txt" })
        .waitFor({ timeout: 5000 });
      must(
        (await tokens()).some((t) => /notes\.txt\s*this message only/.test(t)),
        `shown as ${JSON.stringify(await tokens())}`
      );
      must(
        !(await page.getByRole("button", { name: "Send" }).isDisabled()),
        "a file alone cannot be sent"
      );
    },
  ],
  [
    "button | Add material or change how Lumi answers",
    (el) => react(page, () => el.click(), P.menu),
  ],
  [
    "button | Send",
    async (el, { disabled }) => {
      must(
        disabled && (await el.isDisabled()),
        "Send is live with nothing to send"
      );
    },
  ],
]);
await extra(
  "ask: a new chat",
  "a half-written question is still there after a refresh",
  async () => {
    await demoAt(page, "/ask");
    await page.getByLabel("Your question").fill("half a question about osmo");
    await sleep(200);
    await page.reload();
    await page.getByLabel("Your question").waitFor();
    await sleep(300);
    must(
      (await page.getByLabel("Your question").inputValue()) ===
        "half a question about osmo",
      "the draft was lost"
    );
  }
);
await extra(
  "ask: a new chat",
  "the box grows with what is written, then scrolls inside itself",
  async () => {
    await demoAt(page, "/ask");
    const box = page.getByLabel("Your question");
    const h0 = (await box.boundingBox()).height;
    await box.fill("one\ntwo\nthree\nfour");
    await sleep(100);
    const h1v = (await box.boundingBox()).height;
    await box.fill(
      Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n")
    );
    await sleep(100);
    const h2v = (await box.boundingBox()).height;
    must(
      h1v > h0 + 30 && h2v <= 180 && h2v >= h1v,
      `heights ${h0}, ${h1v}, ${h2v}`
    );
  }
);

/* ── The + menu ───────────────────────────────────────────────────────── */
const openPlus = async () => {
  await demoAt(page, "/ask");
  await page
    .getByRole("button", { name: "Add material or change how Lumi answers" })
    .click();
  await page.getByRole("menu").waitFor();
  await sleep(220);
};
await state(
  page,
  "ask: the + menu",
  openPlus,
  [
    [
      "button | Add material or change how Lumi answers",
      (el) => react(page, () => el.click(), P.noMenu),
    ],
    [
      /^menuitem \| Attach files/,
      async (el) => {
        // Said before a file is picked, not only when one is turned away.
        must(
          /Any file, up to 50 MB each\./.test(await el.innerText()),
          `it says "${(await el.innerText()).replace(/\s+/g, " ")}"`
        );
        const [chooser] = await Promise.all([
          page.waitForEvent("filechooser", { timeout: 5000 }),
          el.click(),
        ]);
        must(chooser.isMultiple(), "only one file can be attached at a time");
        const ms = await react(
          page,
          () => chooser.setFiles(FILE("lecture.txt")),
          () =>
            [...document.querySelectorAll("main button")].some(
              (b) => b.getAttribute("aria-label") === "Remove lecture.txt"
            )
        );
        await sleep(250);
        must(
          await page.evaluate(() => !document.querySelector('[role="menu"]')),
          "the menu stayed open"
        );
        return ms;
      },
    ],
    ["menuitem | Use class material", opens("What should Lumi read?")],
  ],
  { ignore: [] }
);
await extra(
  "ask: the + menu",
  "in the demo it does not offer web search or more care (there is no model to ask)",
  async () => {
    await openPlus();
    must(
      (await page.getByRole("menuitem").count()) === 2,
      "extra items are offered"
    );
  }
);
await extra(
  "ask: a file attached",
  "a file over 50 MB is refused with a reason",
  async () => {
    await demoAt(page, "/ask");
    const big = path.join(os.tmpdir(), "big-test-file.bin");
    fs.writeFileSync(big, Buffer.alloc(51 * 1024 * 1024));
    try {
      await page.locator('main input[type="file"]').setInputFiles(big);
      await page
        .getByText('"big-test-file.bin" is over 50 MB.')
        .waitFor({ timeout: 6000 });
      must((await tokens()).length === 0, "it was attached anyway");
    } finally {
      fs.rmSync(big, { force: true });
    }
  }
);
const attach = async () => {
  await demoAt(page, "/ask");
  await page.locator('main input[type="file"]').setInputFiles(FILE());
  await page
    .getByRole("button", { name: "Remove notes.txt" })
    .waitFor({ timeout: 5000 });
  await sleep(200);
};
await state(
  page,
  "ask: a file attached",
  attach,
  [
    [
      "button | Remove notes.txt",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () => !document.querySelector("main ul.contents")
        );
        must(
          await page.getByRole("button", { name: "Send" }).isDisabled(),
          "Send stayed live with nothing to send"
        );
        return ms;
      },
    ],
    ["button | Change", opens("What should Lumi read?")],
    [
      "button | Send",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            !!document.querySelector("main .pb-4") &&
            document.querySelector("main .pb-4").innerText.includes("notes.txt")
        );
        await done();
        must(
          (await tokens()).length === 0,
          "the file stayed attached for the next message"
        );
        return ms;
      },
    ],
  ],
  {
    ignore: [
      ...SHELL,
      ...HEADER,
      /^button \| Why /,
      /^textarea/,
      /^input:file/,
      /^button \| Add material/,
    ],
  }
);

/* ── Choosing what Lumi reads ─────────────────────────────────────────── */
const openPicker = async () => {
  await openPlus();
  await page.getByRole("menuitem", { name: "Use class material" }).click();
  await dialog().waitFor();
  await sleep(250);
};
const confirmButton = () => dialog().locator("button").last();
await state(
  page,
  "ask: choosing material",
  openPicker,
  [
    [
      /^checkbox \| (Data Structures|Cell Biology|Microeconomics) 1 file$/,
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll('[role="dialog"] button')]
              .at(-1)
              .textContent.trim() === "Use 1 file"
        );
        must((await el.getAttribute("aria-checked")) === "true", "not ticked");
        await el.click();
        await sleep(120);
        must(
          (await el.getAttribute("aria-checked")) === "false" &&
            (await confirmButton().innerText()).trim() === "Use no material",
          "a second press did not untick it"
        );
        return ms;
      },
      { each: true },
    ],
    [
      /^button \| Show files in /,
      async (el, { name }) => {
        const cls = name.replace("Show files in ", "");
        const ms = await react(
          page,
          () => el.click(),
          (c) =>
            [...document.querySelectorAll('[role="dialog"] button')].some(
              (b) => b.getAttribute("aria-label") === `Hide files in ${c}`
            ),
          cls
        );
        must(
          (await dialog().locator("ul ul [role='checkbox']").count()) === 1,
          "the class's file is not listed"
        );
        await dialog()
          .getByRole("button", { name: `Hide files in ${cls}` })
          .click();
        await sleep(150);
        must(
          (await dialog().locator("ul ul [role='checkbox']").count()) === 0,
          "it did not fold away again"
        );
        return ms;
      },
      { each: true },
    ],
    [
      "button | Cancel",
      async (el) => {
        await dialog()
          .getByRole("checkbox", { name: /^Cell Biology/ })
          .click();
        const ms = await react(page, () => el.click(), P.noDialog);
        await sleep(250);
        must((await tokens()).length === 0, "the choice was kept after Cancel");
        return ms;
      },
    ],
    [
      "button | Use no material",
      async (el) => {
        await dialog()
          .getByRole("checkbox", { name: /^Cell Biology/ })
          .click();
        await dialog()
          .getByRole("checkbox", { name: /^Microeconomics/ })
          .click();
        await sleep(120);
        must(
          (await el.innerText()).trim() === "Use 2 files",
          `the button says ${(await el.innerText()).trim()}`
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            document.querySelectorAll("main ul.contents > li").length === 2
        );
        must(
          (await tokens())
            .map((t) => t.replace(/\s+/g, " ").trim())
            .join("|") === "Cell Biology 1 file|Microeconomics 1 file",
          `shown as ${JSON.stringify(await tokens())}`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
const openClassInPicker = async () => {
  await openPicker();
  await dialog()
    .getByRole("button", { name: "Show files in Cell Biology" })
    .click();
  await sleep(200);
};
await state(
  page,
  "ask: choosing material, a class opened",
  openClassInPicker,
  [
    [
      /^checkbox \| Lecture 4/,
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll('[role="dialog"] button')]
              .at(-1)
              .textContent.trim() === "Use 1 file"
        );
        must(
          (await dialog()
            .getByRole("checkbox", { name: /^Cell Biology/ })
            .getAttribute("aria-checked")) === "true",
          "the class is not shown as chosen when all its files are"
        );
        return ms;
      },
    ],
    [
      "button | Hide files in Cell Biology",
      (el) =>
        react(
          page,
          () => el.click(),
          () => !document.querySelector('[role="dialog"] ul ul')
        ),
    ],
  ],
  {
    ignore: [
      /^checkbox \| (Data Structures|Cell Biology|Microeconomics) /,
      /^button \| (Show files in|Cancel|Use )/,
    ],
  }
);
await extra(
  "ask: choosing material",
  "with more than five classes there is a search, and it finds classes and files",
  async () => {
    await demoAt(page, "/library");
    for (const name of ["Astronomy", "Botany", "Calculus"]) {
      await page.getByRole("button", { name: "New class" }).click();
      await dialog().getByLabel("Name").fill(name);
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name }).waitFor();
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Library" })
        .first()
        .click();
      await page.getByRole("heading", { name: "Library" }).waitFor();
      await sleep(200);
    }
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Ask" })
      .first()
      .click();
    await page.getByLabel("Your question").waitFor();
    await page
      .getByRole("button", { name: "Add material or change how Lumi answers" })
      .click();
    await page.getByRole("menuitem", { name: "Use class material" }).click();
    await dialog().waitFor();
    await sleep(250);
    const find = dialog().getByLabel("Find a class or file");
    must((await find.count()) === 1, "no search field with six classes");
    must(
      await dialog()
        .getByRole("checkbox", { name: /^Astronomy/ })
        .isDisabled(),
      "a class with no files can be ticked"
    );
    await find.fill("micro");
    await sleep(150);
    must(
      (await dialog().locator("ul > li > div [role='checkbox']").count()) === 1,
      "the search did not narrow to one class"
    );
    await find.fill("lecture 4");
    await sleep(150);
    must(
      (await dialog()
        .getByRole("checkbox", { name: /^Lecture 4/ })
        .count()) === 1,
      "a file's name does not find its class, opened"
    );
    await find.fill("zzz");
    await sleep(150);
    must(
      (await dialog().getByText('Nothing matches "zzz".').count()) === 1,
      "no message when nothing matches"
    );
  }
);
const chosen = async (classes = ["Cell Biology"]) => {
  await openPicker();
  for (const c of classes)
    await dialog()
      .getByRole("checkbox", { name: new RegExp(`^${c}`) })
      .click();
  await confirmButton().click();
  await page.locator("main ul.contents").waitFor();
  await sleep(300);
};
await state(
  page,
  "ask: a class chosen",
  () => chosen(),
  [
    [
      "button | Remove Cell Biology",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            !document.querySelector("main ul.contents") &&
            document.body.innerText.includes("What are you stuck on?")
        );
        return ms;
      },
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
        must(
          (await dialog()
            .getByRole("checkbox", { name: /^Cell Biology/ })
            .getAttribute("aria-checked")) === "true",
          "it does not open with the current choice ticked"
        );
        return ms;
      },
    ],
    [
      /^button \| Why does the sodium-potassium pump/,
      async (el) => {
        must(
          (await page
            .getByRole("heading", { name: "Ask about Cell Biology" })
            .count()) === 1 &&
            (await page
              .locator("main button")
              .filter({ hasText: /^Why / })
              .count()) === 1,
          "the screen does not turn to the chosen class"
        );
        const ms = await react(
          page,
          () => el.click(),
          () => !!document.querySelector("main .pb-4")
        );
        await done();
        must(
          /Lecture 4 - Membranes and transport\.md\s*in Cell Biology/.test(
            await thread()
          ),
          "the message does not show which file it drew on"
        );
        return ms;
      },
    ],
  ],
  { ignore: [...SHELL, ...HEADER, ...COMPOSER] }
);
await state(
  page,
  "ask: two classes chosen",
  () => chosen(["Cell Biology", "Microeconomics"]),
  [
    [
      "button | Clear",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () => !document.querySelector("main ul.contents")
        );
        return ms;
      },
    ],
    [
      /^button \| Remove (Cell Biology|Microeconomics)$/,
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () => document.querySelectorAll("main ul.contents > li").length === 1
        );
        must(
          (await page.getByRole("button", { name: "Clear" }).count()) === 0,
          "Clear is still offered with one thing left"
        );
        return ms;
      },
      { each: true },
    ],
  ],
  { ignore: [...SHELL, ...HEADER, ...COMPOSER, /^button \| (Change|Why )/] }
);
await state(
  page,
  "ask: opened from a class",
  async () => {
    await demoAt(page, "/ask?class=demo-class-bio");
    await page.locator("main ul.contents").waitFor({ timeout: 5000 });
    await sleep(300);
  },
  [
    [
      "button | Remove Cell Biology",
      (el) =>
        react(
          page,
          () => el.click(),
          () => !document.querySelector("main ul.contents")
        ),
    ],
  ],
  { ignore: [...SHELL, ...HEADER, ...COMPOSER, /^button \| (Change|Why )/] }
);

/* ── While Lumi is answering ──────────────────────────────────────────── */
const startAnswer = async () => {
  await demoAt(page, "/ask");
  await page.getByRole("button", { name: PUMP }).click();
  await page.getByRole("button", { name: "Stop the answer" }).waitFor();
  await page.waitForFunction(
    () =>
      (document.querySelector("main .pb-4 .read")?.innerText.length ?? 0) > 80,
    null,
    { timeout: 8000 }
  );
};
await extra(
  "ask: while Lumi answers",
  "the writing mark is at the end of the line being written, and gone when the answer is finished",
  async () => {
    await demoAt(page, "/ask");
    await page.getByRole("button", { name: PUMP }).click();
    // Caught on the way: the mark, the block it is in, and the last letter
    // before it.
    const seen = await page
      .waitForFunction(
        () => {
          const mark = document.querySelector(
            "main .pb-4 .read .animate-caret"
          );
          if (!mark || mark.parentElement.textContent.trim().length < 12)
            return null;
          let node = mark.previousSibling;
          while (node && node.nodeType !== 3)
            node = node.lastChild ?? node.previousSibling;
          if (!node || !node.textContent.trim()) return null;
          const range = document.createRange();
          range.setStart(node, node.textContent.length - 1);
          range.setEnd(node, node.textContent.length);
          const letter = range.getBoundingClientRect();
          const at = mark.getBoundingClientRect();
          return {
            inside: mark.parentElement.tagName.toLowerCase(),
            sameLine:
              Math.abs(
                (letter.top + letter.bottom) / 2 - (at.top + at.bottom) / 2
              ) <
              letter.height * 0.6,
            after: at.left >= letter.left - 1,
          };
        },
        null,
        { timeout: 8000, polling: 40 }
      )
      .then((handle) => handle.jsonValue());
    // (It used to be drawn after the answer's last paragraph, which put it
    // on an empty line of its own underneath.)
    must(
      seen.sameLine && seen.after && seen.inside !== "div",
      `the mark was ${JSON.stringify(seen)}`
    );
    await page
      .getByRole("button", { name: /Make cards/ })
      .first()
      .waitFor({ timeout: 30000 });
    must(
      (await page.locator("main .pb-4 .animate-caret").count()) === 0,
      "the mark is still there under a finished answer"
    );
    if (PHONE) return;
    // And the buttons under it: Copy's background is drawn whole. The row
    // starts a little left of the text, where a box that scrolls used to cut
    // it off.
    const copy = page.getByRole("button", { name: "Copy the answer" });
    await copy.hover();
    await sleep(200);
    const cut = await copy.evaluate((button) => {
      const left = button.getBoundingClientRect().left;
      let edge = -Infinity;
      for (let el = button.parentElement; el; el = el.parentElement) {
        const style = getComputedStyle(el);
        if (/(auto|hidden|scroll|clip)/.test(style.overflowX + style.overflowY))
          edge = Math.max(edge, el.getBoundingClientRect().left);
      }
      return Math.max(0, Math.round(edge - left));
    });
    must(cut === 0, `${cut}px of Copy's background is cut off on the left`);
  }
);
const answerLength = () =>
  page.evaluate(
    () => document.querySelector("main .pb-4 .read")?.innerText.length ?? 0
  );
// The demo keeps what would be the database in this tab's storage, so what was really saved can be read.
const saved = () =>
  page.evaluate(() =>
    (
      JSON.parse(sessionStorage.getItem("lumi:demo:data") || "{}")
        .conversations ?? []
    ).map((c) => ({
      id: c.id,
      title: c.title,
      question: c.question ?? "",
      turns: (() => {
        try {
          return JSON.parse(c.messages_metadata).messages.map((m) => [
            m.type,
            (m.content ?? "").length,
          ]);
        } catch {
          return [];
        }
      })(),
    }))
  );
await state(
  page,
  "ask: Lumi is answering",
  startAnswer,
  [
    [
      "button | Stop the answer",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll("main button")].some(
              (b) => b.getAttribute("aria-label") === "Send"
            )
        );
        const a = await answerLength();
        await sleep(700);
        const b = await answerLength();
        must(
          a > 60 && a === b,
          `the answer kept growing after Stop (${a} then ${b})`
        );
        must(
          (await page
            .getByRole("button", { name: "Copy the answer" })
            .count()) === 1,
          "what was written before Stop cannot be copied"
        );
        return ms;
      },
    ],
    [
      "button | New chat",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            !document.querySelector("main .pb-4") &&
            document.body.innerText.includes("What are you stuck on?")
        );
        await sleep(2500);
        must(
          (await page.locator("main .pb-4").count()) === 0 &&
            (await answering()) === 0,
          "the old answer carried on after New chat"
        );
        must(
          (await h1(page)) === "Ask Lumi",
          `the heading says "${await h1(page)}"`
        );
        must(
          await page.getByRole("button", { name: "Send" }).isDisabled(),
          "Send is not back"
        );
        await page.reload();
        await page.getByLabel("Your question").waitFor();
        await sleep(400);
        must(
          (await page.locator("main .pb-4").count()) === 0,
          "the abandoned chat came back after a refresh"
        );
        const kept = (await saved()).filter(
          (c) =>
            c.question.includes("sodium-potassium pump") &&
            c.id !== "demo-conv-bio"
        );
        must(
          kept.length === 1 &&
            kept[0].turns.length === 2 &&
            kept[0].turns[1][1] > 60 &&
            kept[0].turns[1][1] < 900,
          `what was left of the abandoned exchange: ${JSON.stringify(kept)}`
        );
        return ms;
      },
    ],
    ["button | Past chats", opens("Past chats")],
    [
      "textarea | Your question",
      async (el) => {
        await el.fill("a follow-up, written while waiting");
        await page.keyboard.press("Enter");
        await sleep(200);
        must(
          (await page
            .locator("main .group\\/user .rounded-card")
            .filter({ hasText: "a follow-up, written while waiting" })
            .count()) === 0,
          "a second question went out on top of the first"
        );
        must(
          (await el.inputValue()).startsWith("a follow-up"),
          "what was typed while waiting was thrown away"
        );
      },
    ],
  ],
  {
    ignore: [
      ...SHELL,
      /^button \| Copy your message$/,
      /^input:file/,
      /^button \| Add material/,
    ],
  }
);
await extra(
  "ask: Lumi is answering",
  "leaving a saved chat part-way through an answer keeps that chat whole, and the next chat is saved as its own",
  async () => {
    await demoAt(page, "/ask");
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByRole("button", { name: /^Why quicksort/ })
      .click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .waitFor({ timeout: 5000 });
    await sleep(400);
    await ask(PUMP);
    await page.getByRole("button", { name: "Stop the answer" }).waitFor();
    await sleep(1500);
    await page.getByRole("button", { name: "New chat" }).click();
    await sleep(300);
    await ask("Something unrelated, in the new chat");
    await done();
    await sleep(1200);
    const all = await saved();
    const old = all.find((c) => c.id === "demo-conv-cs");
    must(
      old &&
        old.turns.length === 4 &&
        old.turns[0][1] === 67 &&
        old.turns[1][1] > 1000 &&
        old.turns[2][1] === PUMP.length &&
        old.turns[3][1] > 60,
      `the chat that was left now holds ${JSON.stringify(old?.turns)}`
    );
    const fresh = all.filter((c) => c.question.includes("Something unrelated"));
    must(
      fresh.length === 1 &&
        fresh[0].turns.length === 2 &&
        fresh[0].id !== "demo-conv-cs",
      `the new chat was saved as ${JSON.stringify(fresh)}`
    );
    must(all.length === 3, `${all.length} chats are saved, there should be 3`);
  }
);
await extra(
  "ask: Lumi is answering",
  "opening a past chat part-way through an answer does the same: nothing is written into the chat that was opened",
  async () => {
    await demoAt(page, "/ask");
    await page.getByRole("button", { name: PUMP }).click();
    await page.getByRole("button", { name: "Stop the answer" }).waitFor();
    await sleep(1500);
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByRole("button", { name: /^Why quicksort/ })
      .click();
    await page.waitForFunction(
      () =>
        document.querySelector("main h1")?.textContent.trim() ===
        "Why quicksort averages n log n",
      null,
      { timeout: 5000 }
    );
    await sleep(2500);
    must(
      (await answering()) === 0 &&
        (await thread()).includes("The recurrence") &&
        !(await thread()).includes("One cycle"),
      "the old answer is still running, or its text is in the chat that was opened"
    );
    const all = await saved();
    const opened = all.find((c) => c.id === "demo-conv-cs");
    must(
      opened.turns.length === 2 && opened.turns[1][1] > 1000,
      `the opened chat now holds ${JSON.stringify(opened.turns)}`
    );
    const leftBehind = all.filter(
      (c) =>
        c.question.includes("sodium-potassium pump") && c.id !== "demo-conv-bio"
    );
    must(
      leftBehind.length === 1 && leftBehind[0].turns.length === 2,
      `the chat that was left: ${JSON.stringify(leftBehind)}`
    );
  }
);
await extra(
  "ask: an answer on the page",
  "the next question can be sent the moment an answer ends, without waiting for it to be saved",
  async () => {
    await demoAt(page, "/ask");
    await page.getByRole("button", { name: PUMP }).click();
    await page.getByRole("button", { name: "Stop the answer" }).waitFor();
    await page
      .getByLabel("Your question")
      .fill("and what happens if the pump stops?");
    await page.evaluate(() => {
      window.__lock = { end: 0, free: 0 };
      const tick = () => {
        const stop = document.querySelector(
          'button[aria-label="Stop the answer"]'
        );
        const send = document.querySelector('button[aria-label="Send"]');
        if (!window.__lock.end && !stop && send)
          window.__lock.end = performance.now();
        if (window.__lock.end && !window.__lock.free && send && !send.disabled)
          window.__lock.free = performance.now();
        if (!window.__lock.free) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await page.waitForFunction(() => window.__lock.free > 0, null, {
      timeout: 30000,
    });
    const waited = await page.evaluate(() =>
      Math.round(window.__lock.free - window.__lock.end)
    );
    must(
      waited <= 40,
      `Send stayed locked for ${waited} ms after the answer ended`
    );
    // ...and a follow-up sent in that moment still ends up saved with the first, in one chat.
    await page.getByRole("button", { name: "Send" }).click();
    await page.getByRole("button", { name: "Stop the answer" }).waitFor();
    await done();
    await sleep(1200);
    const mine = (await saved()).filter(
      (c) =>
        c.question.includes("sodium-potassium pump") && c.id !== "demo-conv-bio"
    );
    must(
      mine.length === 1 && mine[0].turns.length === 4,
      `saved as ${JSON.stringify(mine.map((c) => c.turns))}`
    );
    return waited;
  }
);
await extra(
  "ask: Lumi is answering",
  "Stop in the first moment, before any words, leaves no empty answer behind",
  async () => {
    await demoAt(page, "/ask");
    await page.getByRole("button", { name: PUMP }).click();
    await page.getByRole("button", { name: "Stop the answer" }).waitFor();
    await sleep(150);
    await page.getByRole("button", { name: "Stop the answer" }).click();
    await sleep(600);
    must(
      (await page.locator("main .pb-4 .group\\/lumi").count()) === 0,
      "an empty answer was left on the page"
    );
    must(
      (await page
        .locator("main .group\\/user .rounded-card")
        .filter({ hasText: PUMP })
        .count()) === 1,
      "the question was lost"
    );
  }
);

/* ── An answer on the page ────────────────────────────────────────────── */
const answered = async (question = PUMP) => {
  await demoAt(page, "/ask");
  await page.getByRole("button", { name: question }).click();
  await done();
};
const copies = (label, check) => async (el) => {
  const ms = await react(
    page,
    () => el.click(),
    () =>
      [...document.querySelectorAll("main button")].some(
        (b) => b.textContent.trim() === "Copied"
      )
  );
  await check(await copied());
  await sleep(2100);
  must(
    (await page
      .locator("main button")
      .filter({ hasText: /^Copied$/ })
      .count()) === 0,
    "the button never went back to Copy"
  );
  return ms;
};
await state(
  page,
  "ask: an answer on the page",
  () => answered(),
  [
    [
      "button | New chat",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            !document.querySelector("main .pb-4") &&
            document.body.innerText.includes("What are you stuck on?")
        );
        must(
          (await h1(page)) === "Ask Lumi" &&
            (await page.getByRole("button", { name: "New chat" }).count()) ===
              0,
          "the chat did not reset fully"
        );
        return ms;
      },
    ],
    [
      "button | Copy your message",
      async (el) => {
        if (!PHONE) {
          const wrap = el.locator("xpath=..");
          await page.mouse.move(5, 300);
          await sleep(200);
          must(
            (await wrap.evaluate((e) => getComputedStyle(e).opacity)) === "0",
            "it shows all the time on a computer, where it should wait for the pointer"
          );
          await page
            .locator("main .group\\/user .rounded-card")
            .first()
            .hover();
          await sleep(200);
          must(
            (await wrap.evaluate((e) => getComputedStyle(e).opacity)) === "1",
            "it does not appear when the pointer is over the message"
          );
        } else
          must(
            (await el
              .locator("xpath=..")
              .evaluate((e) => getComputedStyle(e).opacity)) === "1",
            "on a phone it is hidden, with no pointer to bring it out"
          );
        return copies("message", (c) =>
          must(c?.["text/plain"] === PUMP, `copied ${JSON.stringify(c)}`)
        )(el);
      },
    ],
    [
      "button | Copy the answer",
      copies("answer", (c) => {
        must(
          c?.["text/plain"]?.includes("One cycle") &&
            !/[#*>]{1,2} ?\w/.test(c["text/plain"].slice(0, 400)) &&
            !c["text/plain"].includes("**"),
          `plain text: ${c?.["text/plain"]?.slice(0, 120)}`
        );
        must(
          /<h2/.test(c?.["text/html"] ?? "") &&
            /<strong>/.test(c["text/html"]) &&
            !/<button/.test(c["text/html"]),
          "the rich copy is missing its headings or bold, or carries the buttons"
        );
      }),
    ],
    ["button | Make cards", opens("Make cards from this answer")],
  ],
  {
    ignore: [
      ...SHELL,
      /^button \| (Past chats|Rename this chat)$/,
      ...COMPOSER,
    ],
  }
);
await extra(
  "ask: an answer on the page",
  "after a refresh the conversation is still there, under its title, at the latest message",
  async () => {
    await answered();
    await page.waitForFunction(
      () =>
        document.querySelector("main h1")?.textContent.trim() ===
        "The 3 Na+ / 2 K+ ratio",
      null,
      { timeout: 5000 }
    );
    await sleep(700);
    await page.reload();
    await page.getByLabel("Your question").waitFor();
    await sleep(900);
    must(
      (await thread()).includes(PUMP) && (await thread()).includes("One cycle"),
      "the conversation is gone"
    );
    must(
      (await h1(page)) === "The 3 Na+ / 2 K+ ratio",
      `the heading says "${await h1(page)}"`
    );
    const gap = await page.evaluate(() => {
      const c = document.querySelector("main .overflow-y-auto");
      return Math.round(c.scrollHeight - c.scrollTop - c.clientHeight);
    });
    must(gap < 30, `it opened ${gap} px above the latest message`);
  }
);
await extra(
  "ask: an answer on the page",
  "a second question continues the same conversation, and the first answer's buttons step back until pointed at",
  async () => {
    await answered();
    await ask(ELASTIC);
    await page.getByRole("button", { name: "Stop the answer" }).waitFor();
    await done();
    const text = await thread();
    must(
      text.indexOf(PUMP) < text.indexOf(ELASTIC) &&
        text.includes("A quick example") &&
        text.includes("One cycle"),
      "the two exchanges are not both on the page in order"
    );
    must(
      (await page.getByRole("button", { name: "Copy the answer" }).count()) ===
        2,
      "each answer should have its own Copy"
    );
    if (!PHONE) {
      await page.mouse.move(5, 300);
      await sleep(250);
      const rowsOpacity = await page
        .locator("main .group\\/lumi > div:last-child")
        .evaluateAll((list) => list.map((e) => getComputedStyle(e).opacity));
      must(
        rowsOpacity.join() === "0,1",
        `the buttons under the answers have opacity ${rowsOpacity.join()}`
      );
    }
    must(
      (await page.locator("main table").count()) === 1,
      "the table in the second answer was not drawn as a table"
    );
  }
);
await extra(
  "ask: an answer on the page",
  "scrolling up brings a button that jumps back to the latest message",
  async () => {
    await answered(QUICK);
    const box = await page.locator("main .overflow-y-auto").boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    if (PHONE)
      await page.evaluate(() => {
        const c = document.querySelector("main .overflow-y-auto");
        c.dispatchEvent(new Event("touchmove", { bubbles: true }));
        c.scrollTop = 0;
      });
    else await page.mouse.wheel(0, -900);
    const jump = page.getByRole("button", {
      name: "Jump to the latest message",
    });
    await jump.waitFor({ timeout: 3000 });
    const ms = await react(
      page,
      () => jump.click(),
      () => {
        const c = document.querySelector("main .overflow-y-auto");
        return c.scrollHeight - c.scrollTop - c.clientHeight < 30;
      }
    );
    await sleep(400);
    must((await jump.count()) === 0, "the button stayed after jumping");
    return ms;
  }
);
await state(
  page,
  "ask: an answer with code in it",
  () => answered(QUICK),
  [
    [
      "button | Copy code",
      copies("code", (c) =>
        must(
          c?.["text/plain"]?.startsWith("import random") &&
            c["text/plain"].includes(
              "return quicksort(less) + equal + quicksort(greater)"
            ) &&
            !c["text/plain"].includes("```"),
          `copied ${c?.["text/plain"]?.slice(0, 80)}`
        )
      ),
    ],
  ],
  {
    ignore: [
      ...SHELL,
      ...HEADER,
      ...COMPOSER,
      /^button \| (Copy your message|Copy the answer|Make cards)$/,
    ],
  }
);
await extra(
  "ask: an answer with code in it",
  "the formulas are drawn as formulas, not as their source",
  async () => {
    await answered(QUICK);
    must(
      (await page.locator("main .katex").count()) >= 5 &&
        !/\$\$|\\log/.test(
          await page.locator("main .pb-4 .read").evaluate((e) => {
            const c = e.cloneNode(true);
            c.querySelectorAll(".katex, pre").forEach((x) => x.remove());
            return c.innerText;
          })
        ),
      "the maths was left as typed"
    );
  }
);

/* ── Cards from an answer ─────────────────────────────────────────────── */
const openCards = async () => {
  await answered();
  await page.getByRole("button", { name: "Make cards" }).click();
  await dialog().waitFor();
  await sleep(250);
};
const picked = () =>
  dialog()
    .locator('input[type="radio"]')
    .evaluateAll((list) =>
      list
        .filter((i) => i.checked)
        .map(
          (i) =>
            i.getAttribute("aria-label") ??
            i.closest("label").textContent.trim()
        )
    );
await state(
  page,
  "ask: cards from an answer",
  openCards,
  [
    [
      /^input:radio \| (Data Structures|Cell Biology|Microeconomics)$/,
      async (el, { name }) => {
        await el.locator("xpath=..").click();
        await sleep(100);
        must(
          (await picked()).join() === name,
          `chosen: ${(await picked()).join()}`
        );
      },
      { each: true },
    ],
    [
      "input:radio | A new class",
      async (el) => {
        await el.locator("xpath=..").click();
        await sleep(200);
        must((await picked()).join() === "A new class", "not chosen");
        must(
          await page.evaluate(
            () =>
              document.activeElement?.getAttribute("aria-label") ===
              "Name of the new class"
          ),
          "choosing it does not go on to its name"
        );
      },
    ],
    [
      "input:text | Name of the new class",
      async (el) => {
        await el.click();
        await el.pressSequentially("Physiology");
        must(
          (await picked()).join() === "A new class" &&
            (await el.inputValue()) === "Physiology",
          "typing a name does not choose the new class"
        );
      },
    ],
    ["button | Cancel", (el) => react(page, () => el.click(), P.noDialog)],
    [
      "button | Make cards",
      async (el) => {
        await dialog()
          .locator("label")
          .filter({ hasText: "Cell Biology" })
          .click();
        const ms = await react(
          page,
          () => el.click(),
          () =>
            /^Writing/.test(
              [...document.querySelectorAll('[role="dialog"] button')]
                .at(-1)
                .textContent.trim()
            )
        );
        must(
          (await dialog().getByRole("button", { name: "Stop" }).count()) === 1,
          "Cancel did not become Stop"
        );
        await page
          .getByText("4 cards added to Cell Biology")
          .waitFor({ timeout: 10000 });
        must(
          (await dialog().count()) === 0 ||
            (await page.waitForFunction(
              () => document.querySelectorAll('[role="dialog"]').length === 0,
              null,
              { timeout: 2000 }
            )),
          "the dialog stayed"
        );
        must(
          (await page.getByRole("button", { name: "Make cards" }).count()) ===
            0,
          "the same answer can be turned into cards twice"
        );
        await sleep(300);
        must(
          await page.evaluate(
            () => document.activeElement?.textContent?.trim() === "Review them"
          ),
          "the keyboard was dropped when the dialog closed"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "ask: cards from an answer",
  "a new class needs a name, and with one the class and its cards are made",
  async () => {
    await openCards();
    await dialog()
      .locator('input[aria-label="A new class"]')
      .locator("xpath=..")
      .click();
    await sleep(150);
    await dialog().getByRole("button", { name: "Make cards" }).click();
    await dialog()
      .getByText("Give the new class a name.")
      .waitFor({ timeout: 3000 });
    await dialog().getByLabel("Name of the new class").fill("Physiology");
    await page.keyboard.press("Enter");
    await page
      .getByText("4 cards added to Physiology")
      .waitFor({ timeout: 10000 });
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Library" })
      .first()
      .click();
    await page.getByRole("heading", { name: "Library" }).waitFor();
    await sleep(300);
    must(
      (await page
        .getByRole("link", { name: /^Physiology .*4 cards/ })
        .count()) === 1,
      "the new class is not in the library with its four cards"
    );
  }
);
await extra(
  "ask: cards from an answer",
  "Stop, while Lumi is writing, adds nothing",
  async () => {
    await openCards();
    await dialog().getByRole("button", { name: "Make cards" }).click();
    await dialog().getByRole("button", { name: "Stop" }).waitFor();
    await sleep(500);
    await dialog().getByRole("button", { name: "Stop" }).click();
    await sleep(400);
    must(
      (await dialog().getByRole("button", { name: "Make cards" }).count()) ===
        1 && (await dialog().locator('[role="alert"]').count()) === 0,
      "it did not go back to ready, or reported an error"
    );
    await sleep(1800);
    must(
      (await page.getByText(/cards added to/).count()) === 0,
      "cards were added after Stop"
    );
  }
);
const cardsMade = async () => {
  await openCards();
  await dialog().locator("label").filter({ hasText: "Cell Biology" }).click();
  await dialog().getByRole("button", { name: "Make cards" }).click();
  await page
    .getByRole("link", { name: "Review them" })
    .waitFor({ timeout: 10000 });
  await sleep(400);
};
await state(
  page,
  "ask: cards were made from the answer",
  cardsMade,
  [
    [
      "link | Review them",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            location.pathname + location.search ===
              "/review?class=demo-class-bio" &&
            /^1 of \d+$/.test(
              document
                .querySelector('[aria-label="Session progress"] + span')
                ?.textContent.trim() ?? ""
            )
        );
        await page.getByRole("button", { name: "End session" }).click();
        await page.getByLabel("Your question").waitFor({ timeout: 5000 });
        await sleep(500);
        must(
          pathOf(page) === "/ask" && (await thread()).includes("One cycle"),
          `ending the review went to ${pathOf(page)}, or the conversation was not there`
        );
        return ms;
      },
    ],
  ],
  {
    ignore: [
      ...SHELL,
      ...HEADER,
      ...COMPOSER,
      /^button \| (Copy your message|Copy the answer)$/,
    ],
  }
);

/* ── Past chats ───────────────────────────────────────────────────────── */
const openPast = async () => {
  await demoAt(page, "/ask");
  await page.getByRole("button", { name: "Past chats" }).click();
  await dialog()
    .getByRole("button", { name: /^Why quicksort/ })
    .waitFor({ timeout: 5000 });
  await sleep(250);
};
const chatRows = () => dialog().locator("ul > li").count();
await state(
  page,
  "ask: past chats",
  openPast,
  [
    [
      /^button \| (Why quicksort averages n log n|The 3 Na\+ \/ 2 K\+ ratio) /,
      async (el, { name }) => {
        const title = name.startsWith("Why quicksort")
          ? "Why quicksort averages n log n"
          : "The 3 Na+ / 2 K+ ratio";
        const question = name.startsWith("Why quicksort") ? QUICK : PUMP;
        must(
          new RegExp(
            `${name.startsWith("Why quicksort") ? "Data Structures" : "Cell Biology"}, `
          ).test(name),
          "the row does not say which class the chat was about"
        );
        const ms = await react(
          page,
          () => el.click(),
          ([t, q]) =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            document.querySelector("main h1")?.textContent.trim() === t &&
            (document.querySelector("main .pb-4")?.innerText.includes(q) ??
              false),
          [title, question]
        );
        must(
          (await page
            .getByRole("button", { name: "Copy the answer" })
            .count()) === 1 &&
            (await page.getByRole("button", { name: "New chat" }).count()) ===
              1,
          "the opened chat is missing its answer or New chat"
        );
        return ms;
      },
      { each: true },
    ],
    [
      /^button \| Rename this chat/,
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.activeElement?.getAttribute("aria-label") === "Chat title"
        );
        must(
          (await dialog().getByLabel("Chat title").inputValue()).length > 5,
          "the field does not start with the current title"
        );
        return ms;
      },
      { each: true },
    ],
    [/^button \| Delete this chat/, opens("Delete this chat?"), { each: true }],
  ],
  { ignore: [] }
);
await extra(
  "ask: past chats",
  "when a question over the list is closed, Tab pressed straight after stays in the list",
  async () => {
    // The question is still on the page while it fades. The list under it
    // has the keyboard again from the moment the question is closed.
    await openPast();
    await dialog()
      .getByRole("button", { name: /Delete this chat/ })
      .last()
      .focus();
    await page.keyboard.press("Enter");
    await page.getByRole("heading", { name: "Delete this chat?" }).waitFor();
    await sleep(350);
    await dialog().getByRole("button", { name: "Cancel" }).focus();
    await page.keyboard.press("Enter");
    await sleep(60);
    await page.keyboard.press("Tab");
    await sleep(400);
    const where = await page.evaluate(() => ({
      open: document.querySelectorAll('[role="dialog"]').length,
      inside: !!document.activeElement?.closest('[role="dialog"]'),
    }));
    must(
      where.open === 1 && where.inside,
      `the keyboard left the list of chats: ${JSON.stringify(where)}`
    );
  }
);
await extra("ask: past chats", "Escape closes the list", async () => {
  await openPast();
  return react(page, () => page.keyboard.press("Escape"), P.noDialog);
});
const renaming = async () => {
  await openPast();
  await dialog()
    .getByRole("button", { name: "Rename this chat" })
    .first()
    .click();
  await dialog().getByLabel("Chat title").waitFor();
  await sleep(150);
};
await state(
  page,
  "ask: renaming a chat",
  renaming,
  [
    [
      "input:text | Chat title",
      async (el) => {
        await el.fill("Quicksort, the short version");
        const ms = await react(
          page,
          () => page.keyboard.press("Enter"),
          () =>
            !document.querySelector('[role="dialog"] input') &&
            [...document.querySelectorAll('[role="dialog"] li')].some((li) =>
              li.textContent.includes("Quicksort, the short version")
            )
        );
        must((await chatRows()) === 2, "a chat went missing");
        return ms;
      },
    ],
  ],
  { ignore: [/^button \| /] }
);
await extra(
  "ask: renaming a chat",
  "Escape gives up the rename and leaves the list open",
  async () => {
    await renaming();
    await dialog().getByLabel("Chat title").fill("Never mind this name");
    await page.keyboard.press("Escape");
    await sleep(400);
    must(
      (await page.locator('[role="dialog"]').count()) === 1,
      "Escape closed the whole list"
    );
    must(
      (await dialog().getByLabel("Chat title").count()) === 0 &&
        (await dialog().getByText("Never mind this name").count()) === 0 &&
        (await dialog().getByText("Why quicksort averages n log n").count()) ===
          1,
      "the name was changed, or the field stayed"
    );
  }
);
await extra(
  "ask: renaming a chat",
  "leaving the field saves the name too, an empty name changes nothing, and the name is still there next time",
  async () => {
    await renaming();
    await dialog().getByLabel("Chat title").fill("Saved by leaving the field");
    await dialog().locator("h2").click();
    await sleep(500);
    must(
      (await dialog().getByText("Saved by leaving the field").count()) === 1,
      "leaving the field did not save"
    );
    await dialog()
      .getByRole("button", { name: "Rename this chat" })
      .first()
      .click();
    await dialog().getByLabel("Chat title").fill("");
    await page.keyboard.press("Enter");
    await sleep(400);
    must(
      (await dialog().getByText("Saved by leaving the field").count()) === 1,
      "an empty name replaced the title"
    );
    await page.keyboard.press("Escape");
    await sleep(300);
    await page.reload();
    await page.getByLabel("Your question").waitFor();
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByText("Saved by leaving the field")
      .waitFor({ timeout: 5000 });
  }
);
const deletingChat = async () => {
  await openPast();
  await dialog()
    .getByRole("button", { name: "Delete this chat" })
    .first()
    .click();
  await page.getByRole("heading", { name: "Delete this chat?" }).waitFor();
  await sleep(250);
};
await state(
  page,
  "ask: delete this chat?",
  deletingChat,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () => document.querySelectorAll('[role="dialog"]').length === 1
        );
        must((await chatRows()) === 2, "the chat went anyway");
        return ms;
      },
    ],
    [
      "button | Delete chat",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () => {
            const lists = [...document.querySelectorAll('[role="dialog"] ul')];
            return lists.length > 0 && lists[0].children.length === 1;
          }
        );
        await sleep(400);
        must(
          (await page.locator('[role="dialog"]').count()) === 1 &&
            (await dialog()
              .getByRole("button", { name: /^The 3 Na/ })
              .count()) === 1,
          "the list did not stay open with the other chat in it"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "ask: delete this chat?",
  "deleting the chat that is open starts a new one",
  async () => {
    await openPast();
    await dialog()
      .getByRole("button", { name: /^Why quicksort/ })
      .click();
    await page
      .getByRole("button", { name: "Copy the answer" })
      .waitFor({ timeout: 5000 });
    await sleep(300);
    await page.getByRole("button", { name: "Past chats" }).click();
    await dialog()
      .getByRole("button", { name: /^Why quicksort/ })
      .waitFor();
    await dialog()
      .locator("li")
      .filter({ hasText: "Why quicksort" })
      .getByRole("button", { name: "Delete this chat" })
      .click();
    await page.getByRole("heading", { name: "Delete this chat?" }).waitFor();
    await sleep(200);
    await dialog().getByRole("button", { name: "Delete chat" }).click();
    await sleep(900);
    must(
      (await page.locator("main .pb-4").count()) === 0 &&
        (await h1(page)) === "Ask Lumi",
      "the deleted chat is still on the page"
    );
  }
);

errors.length && console.log("page errors:", [...new Set(errors)].slice(0, 8));
await browser.close();
process.exit(summarize("demo: Ask") ? 1 : 0);
