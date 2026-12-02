// Every control on a class's Materials and Tests tabs, the file viewer, the
// practice test from start to results, the review session, Progress, and the
// demo's Settings and Help.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  BASE,
  CLASS,
  PHONE,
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
  legalTests,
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
const FILE = (
  name = "notes.txt",
  text = "Osmosis is the movement of water across a membrane. ".repeat(20),
  mimeType = "text/plain"
) => ({ name, mimeType, buffer: Buffer.from(text) });
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAYAAADED76LAAAAFklEQVR4nGP8z8Dwn4EIwESMolGF+AEAR1gCDmZ5fUsAAAAASUVORK5CYII=",
  "base64"
);
const CLASS_BASE = [/^link \| /, /^tab \| /, /^button \| Class options$/];
const MATERIALS = CLASS + "?tab=materials";
const TESTS = CLASS + "?tab=tests";
const FILE_AT = MATERIALS + "&file=demo-file-bio";

/* ── Materials ────────────────────────────────────────────────────────── */
const choose = async (el, files) => {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser", { timeout: 5000 }),
    el.click(),
  ]);
  return { chooser, set: () => chooser.setFiles(files) };
};
const rowWith = (name) =>
  page.locator('main [role="tabpanel"] ul > li').filter({ hasText: name });
await state(
  page,
  "class: materials",
  () => demoAt(page, MATERIALS),
  [
    [
      /^button \| Add files/,
      async (el) => {
        const { chooser, set } = await choose(el, FILE());
        must(chooser.isMultiple(), "only one file can be chosen at a time");
        const ms = await react(page, set, () =>
          [...document.querySelectorAll('main [role="tabpanel"] ul > li')].some(
            (li) => li.textContent.includes("notes.txt")
          )
        );
        await page.getByText("1 file added").waitFor({ timeout: 4000 });
        await rowWith("notes.txt")
          .getByRole("button", { name: "Delete notes.txt" })
          .waitFor({ timeout: 4000 });
        must(
          (await tabCount("Materials")) === 2,
          "the tab does not count the new file"
        );
        return ms;
      },
    ],
    [
      /^input:file \| /,
      async (el) => {
        await el.setInputFiles([
          FILE("one.txt"),
          FILE("two.md", "# Two\n\nSome notes. ".repeat(30), "text/markdown"),
        ]);
        await page.getByText("2 files added").waitFor({ timeout: 6000 });
        must(
          (await rowWith("one.txt").count()) === 1 &&
            (await rowWith("two.md").count()) === 1 &&
            (await tabCount("Materials")) === 3,
          "both files should be listed"
        );
      },
    ],
    [
      /^button \| Lecture 4/,
      async (el) => {
        // The file opens over the list, the way a dialog does, and which
        // file it is is in the address.
        const ms = await react(
          page,
          () => el.click(),
          P.dialog,
          "Lecture 4 - Membranes and transport.md"
        );
        must(pathOf(page) === FILE_AT, `the address is ${pathOf(page)}`);
        await dialog().locator("pre").waitFor({ timeout: 5000 });
        must(
          (await dialog().locator("pre").innerText()).length > 200,
          "the file's text is not shown"
        );
        return ms;
      },
    ],
    [/^button \| Delete Lecture 4/, opens("Delete this file?")],
  ],
  { ignore: [...SHELL, ...CLASS_BASE] }
);

await extra(
  "class: materials",
  "a file dropped onto the box is added, and the box shows it is ready while the file is over it",
  async () => {
    await demoAt(page, MATERIALS);
    // What a browser sends as a file is dragged over the box and let go.
    const fire = (types) =>
      page.evaluate((types) => {
        const dt = new DataTransfer();
        dt.items.add(
          new File(["Dropped text. ".repeat(40)], "dropped.txt", {
            type: "text/plain",
          })
        );
        const box = [...document.querySelectorAll("main button")].find((b) =>
          b.textContent.includes("Add files")
        );
        for (const type of types)
          box.dispatchEvent(
            new DragEvent(type, {
              bubbles: true,
              cancelable: true,
              dataTransfer: dt,
            })
          );
      }, types);
    const marked = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("main button")]
          .find((b) => b.textContent.includes("Add files"))
          .className.includes("shadow-[inset")
      );
    await fire(["dragenter"]);
    await sleep(100);
    must(await marked(), "no sign that the box will take the file");
    await fire(["dragleave"]);
    await sleep(100);
    must(!(await marked()), "the box stayed marked after the file left");
    const ms = await react(
      page,
      () => fire(["dragenter", "dragover", "drop"]),
      () =>
        [...document.querySelectorAll('main [role="tabpanel"] ul > li')].some(
          (li) => li.textContent.includes("dropped.txt")
        )
    );
    await page.getByText("1 file added").waitFor({ timeout: 4000 });
    return ms;
  }
);
await extra(
  "class: materials",
  "the same file twice is refused, with a reason",
  async () => {
    await demoAt(page, MATERIALS);
    const input = page.locator('main input[type="file"]');
    await input.setInputFiles(FILE("same.txt"));
    await page.getByText("1 file added").waitFor({ timeout: 5000 });
    await input.setInputFiles(FILE("same.txt"));
    await page
      .getByText("That file is already in this class.")
      .waitFor({ timeout: 4000 });
    must(
      (await rowWith("same.txt").count()) === 1 &&
        (await tabCount("Materials")) === 2,
      "it was added a second time"
    );
  }
);
await extra(
  "class: materials",
  "any kind of file is taken, and one over 50 MB is turned away while the rest go in",
  async () => {
    // Nothing is refused for what it is: a spreadsheet, a video, a program,
    // a file with no ending at all. Size is the only limit.
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-kinds-"));
    const kept = ["grades.xlsx", "lecture.mp4", "setup.exe", "sketch.psd"];
    const read = ["README"];
    const big = "whole-textbook.pdf";
    for (const name of [...kept, ...read])
      fs.writeFileSync(path.join(dir, name), `not really a ${name}\n`);
    fs.writeFileSync(path.join(dir, big), Buffer.alloc(51 * 1024 * 1024));
    try {
      await demoAt(page, MATERIALS);
      // The limit is said where files are added, on a phone too (where the
      // bar has no room for the rest of its line).
      const bar = (
        await page.getByRole("button", { name: /^Add files/ }).innerText()
      ).replace(/\s+/g, " ");
      must(
        /up to 50 MB each$/.test(bar) &&
          (PHONE || /Drop them here or click to choose/.test(bar)),
        `the bar that takes files says "${bar}"`
      );
      const before = await tabCount("Materials");
      await page
        .locator('main input[type="file"]')
        .setInputFiles(
          [big, ...kept, ...read].map((name) => path.join(dir, name))
        );
      await page
        .getByText(`"${big}" is over 50 MB.`)
        .waitFor({ timeout: 8000 });
      for (const name of [...kept, ...read])
        await rowWith(name)
          .getByRole("button", { name: `Delete ${name}` })
          .waitFor({ timeout: 15000 });
      for (const name of kept)
        must(
          /Stored, but Lumi can't read this file type/.test(
            await rowWith(name).innerText()
          ),
          `${name} does not say that Lumi cannot read it`
        );
      must(
        !/can't read/.test(await rowWith("README").innerText()),
        "a file with no ending is treated as one Lumi cannot read"
      );
      must(
        (await rowWith(big).count()) === 0 &&
          (await tabCount("Materials")) === before + kept.length + read.length,
        `the count went from ${before} to ${await tabCount("Materials")}, or the file that is too big was added`
      );
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
);
await extra(
  "class: materials",
  "a file Lumi cannot read is stored and says so, with no offer to make cards",
  async () => {
    await demoAt(page, MATERIALS);
    await page
      .locator('main input[type="file"]')
      .setInputFiles(
        FILE("archive.zip", "PK not really a zip", "application/zip")
      );
    await rowWith("archive.zip")
      .getByRole("button", { name: "Delete archive.zip" })
      .waitFor({ timeout: 5000 });
    must(
      /Stored, but Lumi can't read this file type/.test(
        await rowWith("archive.zip").innerText()
      ),
      "no explanation on the row"
    );
    await page.getByText("1 file added").waitFor({ timeout: 4000 });
    must(
      (await page.getByRole("button", { name: "Make cards" }).count()) === 0,
      "it offered to make cards from it"
    );
  }
);
await extra(
  "class: materials",
  "a new file is still listed after a refresh",
  async () => {
    await demoAt(page, MATERIALS);
    await page
      .locator('main input[type="file"]')
      .setInputFiles(FILE("kept.txt"));
    await rowWith("kept.txt")
      .getByRole("button", { name: "Delete kept.txt" })
      .waitFor({ timeout: 5000 });
    await page.reload();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await settle(page);
    must(
      (await rowWith("kept.txt").count()) === 1 && pathOf(page) === MATERIALS,
      "it is gone, or the tab changed"
    );
  }
);

const addFile = async () => {
  await demoAt(page, MATERIALS);
  await page
    .locator('main input[type="file"]')
    .setInputFiles(FILE("membranes.txt"));
  await page
    .getByRole("button", { name: "Make cards" })
    .waitFor({ timeout: 6000 });
  await sleep(200);
};
await state(
  page,
  "class: a file just added",
  addFile,
  [
    [
      "button | Make cards",
      async (el) => {
        const ms = await react(page, () => el.click(), P.dialog, "Add cards");
        await sleep(300);
        must(
          pathOf(page) === CLASS,
          `it should be on the Cards tab, the address is ${pathOf(page)}`
        );
        const ticks = await dialog()
          .locator('input[type="checkbox"]')
          .evaluateAll((list) =>
            list.map((i) => [i.closest("label").textContent.trim(), i.checked])
          );
        must(
          JSON.stringify(ticks.sort()) ===
            JSON.stringify([
              ["Lecture 4 - Membranes and transport.md", false],
              ["membranes.txt", true],
            ]),
          `ticked: ${JSON.stringify(ticks)}`
        );
        return ms;
      },
    ],
  ],
  { ignore: [...SHELL, ...CLASS_BASE, /^button \| /, /^input:file/] }
);
await extra(
  "class: a file just added",
  "Make cards pressed with a file open closes the file and offers the cards, and the file does not open again with its tab",
  async () => {
    await addFile();
    // The message outlives the list: a file is opened while it is up.
    await rowWith("Lecture 4").locator("button").first().click();
    await dialog().locator("pre").waitFor({ timeout: 5000 });
    const ms = await react(
      page,
      () => page.getByRole("button", { name: "Make cards" }).click(),
      P.dialog,
      "Add cards"
    );
    await sleep(300);
    must(
      pathOf(page) === CLASS,
      `the file is still in the address, or the tab is wrong: ${pathOf(page)}`
    );
    must(
      (await page.locator('[role="dialog"]').count()) === 1,
      "the file is still open behind the dialog"
    );
    await page.keyboard.press("Escape");
    await page.waitForFunction(
      () => document.querySelectorAll('[role="dialog"]').length === 0,
      null,
      { timeout: 4000 }
    );
    await page.getByRole("tab", { name: /^Materials/ }).click();
    await rowWith("Lecture 4").waitFor({ timeout: 4000 });
    await sleep(300);
    must(
      (await page.locator('[role="dialog"]').count()) === 0 &&
        pathOf(page) === MATERIALS,
      `back on Materials the file opened by itself (${pathOf(page)})`
    );
    return ms;
  }
);
await extra(
  "class: a file just added",
  "the offer to make cards goes away when you leave the class",
  async () => {
    await addFile();
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Library" })
      .first()
      .click();
    await page.getByRole("heading", { name: "Library" }).waitFor();
    await sleep(300);
    must(
      (await page.getByRole("button", { name: "Make cards" }).count()) === 0,
      "the offer followed to another page"
    );
  }
);

/* ── The file viewer ──────────────────────────────────────────────────── */
const openViewer = async () => {
  await demoAt(page, FILE_AT, { wait: '[role="dialog"] pre' });
  await sleep(250);
};
const download = async (el, want) => {
  const [dl] = await Promise.all([
    page.waitForEvent("download", { timeout: 6000 }),
    el.click(),
  ]);
  must(
    dl.suggestedFilename() === want,
    `it would be saved as ${dl.suggestedFilename()}`
  );
  const file = await dl.path();
  must(file && fs.statSync(file).size > 10, "the saved file is empty");
};
await state(
  page,
  "file viewer",
  openViewer,
  [
    [
      "button | Close preview",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          pathOf(page) === MATERIALS,
          `closing left the address at ${pathOf(page)}`
        );
        must(
          (await page
            .getByRole("tab", { name: /^Materials/ })
            .getAttribute("aria-selected")) === "true",
          "not back on Materials"
        );
        return ms;
      },
    ],
    [
      "button | Download",
      (el) => download(el, "Lecture 4 - Membranes and transport.md"),
    ],
  ],
  { ignore: [] }
);
await extra("file viewer", "Escape closes it", async () => {
  await openViewer();
  const ms = await react(page, () => page.keyboard.press("Escape"), P.noDialog);
  must(pathOf(page) === MATERIALS, "the address still names the file");
  return ms;
});
await extra(
  "file viewer",
  "it opens the way every dialog does: over the class, which stays put behind it, and a press outside it closes it",
  async () => {
    await openViewer();
    must(
      (
        await page.evaluate(
          () =>
            getComputedStyle(document.body).overflow +
            "/" +
            getComputedStyle(document.documentElement).overflow
        )
      ).includes("hidden"),
      "the page behind can still scroll"
    );
    // The class is still there behind it, navigation and all: it is not a
    // screen of its own.
    must(
      (await page.getByRole("heading", { name: "Cell Biology" }).count()) ===
        1 && (await page.locator('nav[aria-label="Main"]').count()) > 0,
      "the class is not on the page behind the file"
    );
    const box = await dialog().boundingBox();
    const view = page.viewportSize();
    must(
      box.width <= view.width && box.height <= view.height,
      `the file takes ${Math.round(box.width)} by ${Math.round(box.height)} of a ${view.width} by ${view.height} window`
    );
    // Outside it: above the sheet on a phone, beside the panel elsewhere.
    const ms = await react(
      page,
      () => page.mouse.click(8, PHONE ? 8 : Math.round(view.height / 2)),
      P.noDialog
    );
    must(pathOf(page) === MATERIALS, `it closed onto ${pathOf(page)}`);
    return ms;
  }
);
await extra("file viewer", "a refresh comes back to the file", async () => {
  await openViewer();
  await page.reload();
  await dialog().locator("pre").waitFor({ timeout: 10000 });
  await settle(page);
  must(pathOf(page) === FILE_AT, `the address is ${pathOf(page)}`);
  must(
    /Lecture 4 - Membranes and transport\.md/.test(
      await dialog().locator("h2").innerText()
    ),
    "the file that came back is not named"
  );
});
await extra(
  "file viewer",
  "opened from far down the list, it leaves the list where it was and the history alone, and gives the keyboard back to its row",
  async () => {
    await demoAt(page, MATERIALS);
    await page
      .locator('main input[type="file"]')
      .setInputFiles(
        Array.from({ length: 14 }, (_, i) =>
          FILE(
            `week-${String(i + 1).padStart(2, "0")}.txt`,
            "Notes for the week. ".repeat(20 + i)
          )
        )
      );
    await page.getByText("14 files added").waitFor({ timeout: 15000 });
    const row = rowWith("week-10.txt").locator("button").first();
    // Into the middle of the window, which is well down the page.
    await row.evaluate((el) => el.scrollIntoView({ block: "center" }));
    await sleep(150);
    const steps = () => page.evaluate(() => history.state?.idx ?? -1);
    const before = await steps();
    // Opened from the keyboard: Safari does not give a button the keyboard
    // when it is pressed with a mouse, so there would be no row to give it
    // back to.
    await row.focus();
    await sleep(100);
    const was = await page.evaluate(() => Math.round(window.scrollY));
    must(was > 60, `the list was not long enough to scroll (${was}px)`);
    await page.keyboard.press("Enter");
    await dialog().locator("pre").waitFor({ timeout: 5000 });
    must(
      /week-10\.txt/.test(await dialog().locator("h2").innerText()),
      "the file that opened is not the one pressed"
    );
    const ms = await react(
      page,
      () => page.getByRole("button", { name: "Close preview" }).click(),
      P.noDialog
    );
    await sleep(200);
    const now = await page.evaluate(() => Math.round(window.scrollY));
    must(
      Math.abs(now - was) <= 4,
      `the list came back at ${now}px, it was left at ${was}px`
    );
    must(
      (await steps()) === before && pathOf(page) === MATERIALS,
      `opening and closing a file moved the history by ${(await steps()) - before}`
    );
    must(
      await page.evaluate(() =>
        (document.activeElement?.textContent ?? "").includes("week-10.txt")
      ),
      "the keyboard is not on the row that was opened"
    );
    return ms;
  }
);
const openNoPreview = async () => {
  await demoAt(page, MATERIALS);
  await page
    .locator('main input[type="file"]')
    .setInputFiles(
      FILE("archive.zip", "PK not really a zip", "application/zip")
    );
  await rowWith("archive.zip")
    .getByRole("button", { name: "Delete archive.zip" })
    .waitFor({ timeout: 5000 });
  await rowWith("archive.zip").locator("button").first().click();
  await dialog()
    .getByText("No preview for this file type")
    .waitFor({ timeout: 5000 });
  await sleep(200);
};
await state(
  page,
  "file viewer: a file with no preview",
  openNoPreview,
  [
    [
      "button | Close preview",
      (el) => react(page, () => el.click(), P.noDialog),
    ],
    // One Download, beside the file's name. (There were two: one in the bar
    // across the top, one under the message.)
    ["button | Download", (el) => download(el, "archive.zip")],
  ],
  { ignore: [] }
);
await extra("file viewer", "a picture opens as a picture", async () => {
  await demoAt(page, MATERIALS);
  await page
    .locator('main input[type="file"]')
    .setInputFiles({ name: "diagram.png", mimeType: "image/png", buffer: PNG });
  await rowWith("diagram.png")
    .getByRole("button", { name: "Delete diagram.png" })
    .waitFor({ timeout: 5000 });
  await rowWith("diagram.png").locator("button").first().click();
  await dialog().locator("img").waitFor({ timeout: 5000 });
  await page.waitForFunction(
    () => document.querySelector('[role="dialog"] img')?.naturalWidth > 0,
    null,
    { timeout: 5000 }
  );
});

const openDeleteFile = async () => {
  await demoAt(page, MATERIALS);
  await page.getByRole("button", { name: /^Delete Lecture 4/ }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "delete file",
  openDeleteFile,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          (await rowWith("Lecture 4").count()) === 1,
          "the file went anyway"
        );
        return ms;
      },
    ],
    [
      "button | Delete file",
      async (el) => {
        must(
          /Lecture 4 - Membranes and transport\.md will be removed/.test(
            await dialog().innerText()
          ),
          "the dialog does not name the file"
        );
        const ms = await react(
          page,
          () => el.click(),
          () =>
            !document.querySelector('main [role="tabpanel"] ul') &&
            document.body.innerText.includes("Add notes, slides or readings")
        );
        await sleep(400);
        must(
          (await tabCount("Materials")) === 0 && (await dialog().count()) === 0,
          "the count or the dialog did not follow"
        );
        await page.reload();
        await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
        await settle(page);
        must(
          (await tabCount("Materials")) === 0,
          "the file came back after a refresh"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
const emptyMaterials = async () => {
  await openDeleteFile();
  await dialog().getByRole("button", { name: "Delete file" }).click();
  await page.getByText("Add notes, slides or readings").waitFor();
  await sleep(400);
};
await extra(
  "class: materials, none yet",
  "the place files go says any file is taken and how big one may be",
  async () => {
    // It named only the kinds Lumi reads, which read as the list of what
    // was allowed, and the size limit was first heard of at a refusal.
    await emptyMaterials();
    const says = (
      await page
        .getByRole("button", { name: /^Add notes, slides or readings/ })
        .innerText()
    ).replace(/\s+/g, " ");
    must(
      /Any file, up to 50 MB each\. Lumi reads PDF, Word, PowerPoint, photos and text\./.test(
        says
      ),
      `it says "${says}"`
    );
  }
);
await state(
  page,
  "class: materials, none yet",
  emptyMaterials,
  [
    [
      /^button \| Add notes, slides or readings/,
      async (el) => {
        const { set } = await choose(el, FILE("first.txt"));
        const ms = await react(page, set, () =>
          [...document.querySelectorAll('main [role="tabpanel"] ul > li')].some(
            (li) => li.textContent.includes("first.txt")
          )
        );
        return ms;
      },
    ],
    [
      /^input:file \| /,
      async (el) => {
        await el.setInputFiles(FILE("second.txt"));
        await rowWith("second.txt").waitFor({ timeout: 5000 });
      },
    ],
  ],
  { ignore: [...SHELL, ...CLASS_BASE] }
);

/* ── Tests tab ────────────────────────────────────────────────────────── */
await state(
  page,
  "class: tests",
  () => demoAt(page, TESTS),
  [
    // Asked for in a dialog on this page, the way new cards are.
    ["button | New practice test", opens("New practice test")],
    [
      /^link \| \d+ of \d+ correct/,
      goes(CLASS + "/test?attempt=demo-quiz-bio-1", "4 of 5 correct"),
    ],
    ["button | Delete this test", opens("Delete this test?")],
  ],
  {
    ignore: [
      ...SHELL,
      /^link \| (Library #2|Review \d+ cards?|Ask about this class)$/,
      /^tab \| /,
      /^button \| Class options$/,
    ],
  }
);
await extra(
  "class: tests",
  "the class's way back still leads to the library after a screen that had nothing to show sent you here",
  async () => {
    // Into the class from the library, a test begun and closed again.
    await demoAt(page, "/library");
    await page
      .locator("main a")
      .filter({ hasText: "Cell Biology" })
      .first()
      .click();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await page.getByRole("tab", { name: /^Tests/ }).click();
    await page.getByRole("button", { name: "New practice test" }).click();
    await dialog().getByRole("radio", { name: "10", exact: true }).click();
    await dialog().getByRole("button", { name: "Start test" }).click();
    await page.getByText("1 of 10").waitFor({ timeout: 9000 });
    await page.getByRole("button", { name: "Close" }).click();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await sleep(300);
    // The browser's Forward: the test's address, with no test left to show,
    // sends you back here with the dialog that sets one up.
    await page.goForward();
    await dialog()
      .getByRole("button", { name: "Start test" })
      .waitFor({ timeout: 8000 });
    await dialog().getByRole("button", { name: "Cancel" }).click();
    await page.waitForFunction(
      () => !document.querySelector('[role="dialog"]'),
      null,
      { timeout: 4000 }
    );
    const back = page.locator("main a").first();
    must(
      (await back.getAttribute("href")) === "/library",
      `the class's way back leads to ${await back.getAttribute("href")}`
    );
    const ms = await react(page, () => back.click(), P.page, [
      "/library",
      "Library",
    ]);
    // The same when a review opened by its address is ended onto its class.
    await demoAt(page, "/review?class=demo-class-bio", {
      wait: 'main [role="button"]',
    });
    await page.getByRole("button", { name: "End session" }).click();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await sleep(200);
    must(
      (await page.locator("main a").first().getAttribute("href")) ===
        "/library",
      `after a review the class's way back leads to ${await page.locator("main a").first().getAttribute("href")}`
    );
    return ms;
  }
);
const openDeleteTest = async () => {
  await demoAt(page, TESTS);
  await page.getByRole("button", { name: "Delete this test" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "delete test",
  openDeleteTest,
  [
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must((await tabCount("Tests")) === 1, "the test went anyway");
        return ms;
      },
    ],
    [
      "button | Delete test",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            !document.querySelector(
              'main [role="tabpanel"] a[href*="attempt="]'
            )
        );
        await sleep(400);
        must(
          (await tabCount("Tests")) === 0 &&
            /A practice test checks whether you can use an idea/.test(
              await page.locator('[role="tabpanel"]').innerText()
            ),
          "the tab did not go back to its empty state"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);

/* ── A class with nothing in it ───────────────────────────────────────── */
const emptyClass = async (tab = "") => {
  await demoAt(page, "/library");
  await page.getByRole("button", { name: "New class" }).click();
  await dialog().getByLabel("Name").fill("Astronomy");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Astronomy" }).waitFor();
  await settle(page);
  if (tab) {
    await page.getByRole("tab", { name: new RegExp(`^${tab}`) }).click();
    await sleep(300);
  }
};
await state(
  page,
  "a new class with nothing in it: cards",
  () => emptyClass(),
  [
    [
      "button | Add material",
      async (el) => {
        // With nothing Lumi can read, the first thing to do is add something.
        const panel = await page.locator('[role="tabpanel"]').innerText();
        must(
          /Add your notes, slides or readings/.test(panel) &&
            !/class name/.test(panel) &&
            !/No cards\b/.test(panel),
          `the tab says: ${panel.replace(/\s+/g, " ").slice(0, 140)}`
        );
        const ms = await react(
          page,
          () => el.click(),
          () => new URLSearchParams(location.search).get("tab") === "materials"
        );
        await page.getByText("Add notes, slides or readings").waitFor();
        return ms;
      },
    ],
    ["button | Write one yourself", opens("Write a card")],
    [
      "button | Cards on a topic",
      async (el) => {
        const ms = await react(page, () => el.click(), P.dialog, "Add cards");
        const text = await dialog().innerText();
        must(
          /no material Lumi can read/.test(text) &&
            /general knowledge, not from your course/.test(text) &&
            !/class name/.test(text),
          "it does not say where the cards would come from"
        );
        must(
          (await dialog().locator('input[type="checkbox"]').count()) === 0,
          "there is a file to tick in a class with no files"
        );
        return ms;
      },
    ],
  ],
  { ignore: [...SHELL, ...CLASS_BASE] }
);
const onATopic = async () => {
  await emptyClass();
  await page.getByRole("button", { name: "Cards on a topic" }).click();
  await dialog().waitFor();
  await sleep(250);
};
const makeIt = () => dialog().locator("button").last();
await state(
  page,
  "a new class with nothing in it: cards on a topic",
  onATopic,
  [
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
          await makeIt().isDisabled(),
          "the button is live with no topic named"
        );
        return ms;
      },
      { each: true },
    ],
    [
      "input:text | Topic",
      async (el) => {
        must(
          await makeIt().isDisabled(),
          "the button does not wait for a topic"
        );
        // Enter with nothing typed asks for nothing.
        await el.focus();
        await page.keyboard.press("Enter");
        await sleep(250);
        must(
          (await makeIt().innerText()).trim() === "Make 10 cards" &&
            (await dialog().locator('[role="alert"]').count()) === 0,
          "Enter with no topic started something"
        );
        const ms = await react(
          page,
          () => el.fill("The life of a star"),
          () =>
            [...document.querySelectorAll('[role="dialog"] button')].at(-1)
              .disabled === false
        );
        must((await el.getAttribute("maxlength")) === "200", "no length limit");
        await el.fill(" ");
        await sleep(120);
        must(await makeIt().isDisabled(), "a space counts as a topic");
        return ms;
      },
    ],
    ["button | Cancel", (el) => react(page, () => el.click(), P.noDialog)],
    [
      "button | Make 10 cards",
      async (el, { disabled }) => {
        must(disabled, "it can be pressed before a topic is named");
        await dialog().getByLabel("Topic").fill("The life of a star");
        // The demo writes no new cards, and says so here as it does anywhere.
        await el.click();
        await dialog().locator('[role="alert"]').waitFor({ timeout: 6000 });
        must(
          /The demo can't write new cards/.test(
            await dialog().locator('[role="alert"]').innerText()
          ),
          `it says: ${await dialog().locator('[role="alert"]').innerText()}`
        );
        must(
          (await makeIt().innerText()).trim() === "Make 10 cards",
          "the button did not come back"
        );
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "a new class with nothing in it: cards",
  "it has no Review button, and Ask opens with the class named",
  async () => {
    await emptyClass();
    must(
      (await page.getByRole("link", { name: /^Review/ }).count()) === 0,
      "it offers a review with no cards"
    );
    await page.getByRole("link", { name: "Ask about this class" }).click();
    await page.getByText("Ask about Astronomy").waitFor({ timeout: 4000 });
    // There is no material to answer from, and the screen says so. It offers
    // none of the questions it would for a class with notes: they could
    // only be answered by guessing what the class's name stands for.
    const said = await page.locator("main").innerText();
    must(
      /no material Lumi can read, so answers come from general knowledge/.test(
        said
      ) && !/most important ideas|Quiz me on/.test(said),
      `the chat says: ${said.replace(/\s+/g, " ").slice(0, 160)}`
    );
    await page.getByRole("link", { name: "Add material" }).click();
    await page.getByText("Add notes, slides or readings").waitFor({
      timeout: 4000,
    });
    must(
      /^\/library\/[^/]+\?tab=materials$/.test(pathOf(page)),
      `Add material led to ${pathOf(page)}`
    );
  }
);
await extra(
  "a new class with nothing in it: tests",
  "opened by its address, the test leads to the class's tests, where there is nothing to start one from",
  async () => {
    await emptyClass();
    const id = pathOf(page).split("/")[2].split("?")[0];
    await page.goto(BASE + `/library/${id}/test`);
    await page
      .getByText("Add material or cards to this class first.")
      .waitFor({ timeout: 8000 });
    await sleep(400);
    must(
      pathOf(page) === `/library/${id}?tab=tests`,
      `the test's address led to ${pathOf(page)}`
    );
    must(
      (await page.locator('[role="dialog"]').count()) === 0 &&
        (await page
          .getByRole("button", { name: "New practice test" })
          .isDisabled()),
      "a test can be started with nothing to test on"
    );
  }
);
await state(
  page,
  "a new class with nothing in it: tests",
  () => emptyClass("Tests"),
  [
    [
      "button | New practice test",
      async (el, { disabled }) => {
        must(
          disabled && (await el.isDisabled()),
          "a test can be started with nothing to test on"
        );
        must(
          (await page
            .getByText("Add material or cards to this class first.")
            .count()) === 1,
          "no reason is given"
        );
        await el.click({ force: true }).catch(() => {});
        await sleep(300);
        must(
          !pathOf(page).endsWith("/test"),
          "pressing it went to the test anyway"
        );
      },
    ],
  ],
  { ignore: [...SHELL, ...CLASS_BASE] }
);

/* ── The practice test ────────────────────────────────────────────────── */
const TEST = CLASS + "/test";
// A test is set up in a dialog on the class's Tests tab, and written while
// the dialog is open.
const openSetup = async () => {
  await demoAt(page, TESTS);
  await page.getByRole("button", { name: "New practice test" }).click();
  await dialog().waitFor();
  await sleep(250);
};
const startTest = async () => {
  await openSetup();
  await dialog().getByRole("radio", { name: "10", exact: true }).click();
  await dialog().getByRole("button", { name: "Start test" }).click();
  await page.getByText("1 of 10").waitFor({ timeout: 9000 });
  await sleep(350);
};
// Answer the question on screen, whichever kind it is.
const answerHere = async (written) => {
  const box = page.getByLabel("Your answer");
  if (await box.count()) await box.fill(written);
  else await page.locator('main [role="radio"]').first().click();
};
const skip = async (n) => {
  for (let i = 0; i < n; i++) {
    await page.getByRole("button", { name: "Skip" }).click();
    await sleep(200);
  }
  await sleep(150);
};
// The count beside the line at the top ("2 of 10"), found by the line it
// follows.
const counter = () =>
  page.locator('[aria-label="Test progress"] + span').innerText();
// Where a row of buttons ends, and where the window does.
const clears = (label) =>
  page.evaluate((label) => {
    const button = [...document.querySelectorAll("main button")].find((b) =>
      b.textContent.trim().startsWith(label)
    );
    const box = button.getBoundingClientRect();
    return {
      top: Math.round(box.top),
      bottom: Math.round(box.bottom),
      floor: innerHeight,
    };
  }, label);
// A focus screen: the app's width and paper, and none of its navigation.
const focused = async (what) => {
  must(
    (await page.locator("main").count()) === 1 &&
      (await page.locator('nav[aria-label="Main"]').count()) === 0,
    `${what} has the app's navigation on it`
  );
  const frame = await page.evaluate(() => {
    const root = document.querySelector("main").parentElement;
    const box = root.getBoundingClientRect();
    return {
      width: Math.round(box.width),
      left: Math.round(box.left),
      right: Math.round(innerWidth - box.right),
      ground: getComputedStyle(root).backgroundColor,
    };
  });
  must(
    frame.width <= 1160 && Math.abs(frame.left - frame.right) <= 1,
    `${what} is ${frame.width}px wide, ${frame.left}px from the left and ${frame.right}px from the right`
  );
  must(
    /rgba\(0, 0, 0, 0\)|transparent/.test(frame.ground),
    `${what} has a ground of its own (${frame.ground}), not the app's paper`
  );
};
await state(
  page,
  "new practice test",
  openSetup,
  [
    [
      // The files to write it from: every one ticked to begin with, and at
      // least one is needed.
      /^input:checkbox \| Lecture 4/,
      async (el) => {
        must(await el.isChecked(), "the class's file is not ticked to begin");
        // The box itself is hidden behind a drawn one: its row is pressed.
        const row = dialog().locator("label").filter({ hasText: "Lecture 4" });
        const start = dialog().getByRole("button", { name: "Start test" });
        await row.click();
        must(!(await el.isChecked()), "pressing its row did not untick it");
        must(
          await start.isDisabled(),
          "a test can be started from no file at all"
        );
        must(
          (await dialog()
            .getByText("Choose at least one file to write the test from.")
            .count()) === 1,
          "it does not say why it cannot start"
        );
        await row.click();
        must(
          (await el.isChecked()) && (await start.isEnabled()),
          "ticking the file again did not bring Start back"
        );
      },
    ],
    [
      /^radio \| (10|20|30)$/,
      async (el, { name }) => {
        await el.click();
        const checked = await dialog()
          .locator('[role="radiogroup"]')
          .first()
          .locator('[aria-checked="true"]')
          .allInnerTexts();
        must(
          JSON.stringify(checked) === JSON.stringify([name]),
          `chosen: ${checked.join()}`
        );
      },
      { each: true },
    ],
    [
      /^radio \| (Easy|Medium|Hard)$/,
      async (el, { name }) => {
        await el.click();
        const checked = await dialog()
          .locator('[role="radiogroup"]')
          .nth(1)
          .locator('[aria-checked="true"]')
          .allInnerTexts();
        must(
          JSON.stringify(checked) === JSON.stringify([name]),
          `chosen: ${checked.join()}`
        );
      },
      { each: true },
    ],
    [
      "button | Cancel",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(pathOf(page) === TESTS, `cancelling went to ${pathOf(page)}`);
        return ms;
      },
    ],
    [
      "button | Start test",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          P.text,
          "Reading the material"
        );
        await page
          .getByText("Writing the questions.")
          .waitFor({ timeout: 4000 });
        // The screen the test is taken on opens with the test written.
        await page.getByText("1 of 10").waitFor({ timeout: 6000 });
        must(
          pathOf(page) === TEST &&
            (await page.locator('[role="dialog"]').count()) === 0,
          `the test opened at ${pathOf(page)}, or the dialog stayed`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "new practice test",
  "with many files to tick, the row the keyboard is on is always in view, and the dialog is no taller than it looks",
  async () => {
    await demoAt(page, MATERIALS);
    await page
      .locator('main input[type="file"]')
      .setInputFiles(
        Array.from({ length: 15 }, (_, i) =>
          FILE(
            `week-${String(i + 1).padStart(2, "0")}.md`,
            "# Notes\n\nSome notes for the week. ".repeat(12 + i),
            "text/markdown"
          )
        )
      );
    await page.getByText("15 files added").waitFor({ timeout: 20000 });
    await page.getByRole("tab", { name: /^Tests/ }).click();
    await page.getByRole("button", { name: "New practice test" }).click();
    await dialog().waitFor();
    await sleep(400);
    const spare = await dialog().evaluate(
      (d) => d.scrollHeight - d.clientHeight
    );
    must(spare <= 1, `the dialog can be scrolled ${spare}px into nothing`);
    const boxes = dialog().locator('input[type="checkbox"]');
    const offered = await boxes.count();
    must(offered === 16, `${offered} files are offered`);
    let moved = 0;
    for (let i = 0; i < offered; i++) {
      // The keyboard is put on each box in turn. (Safari's own Tab passes
      // over tick boxes unless it is told not to.)
      await boxes.nth(i).focus();
      await sleep(40);
      const row = await boxes.nth(i).evaluate((box) => {
        const label = box.closest("label").getBoundingClientRect();
        const list = box.closest("fieldset").querySelector("div");
        const frame = list.getBoundingClientRect();
        return {
          seen: label.top >= frame.top - 1 && label.bottom <= frame.bottom + 1,
          at: list.scrollTop,
        };
      });
      must(row.seen, `the keyboard is on file ${i + 1}, which is out of sight`);
      moved = Math.max(moved, row.at);
    }
    must(moved > 0, "the list never had to move, so nothing was shown");
  }
);
const writing = async () => {
  await openSetup();
  await dialog().getByRole("button", { name: "Start test" }).click();
  await page.getByText("Reading the material").waitFor();
};
await state(
  page,
  "new practice test: being written",
  writing,
  [
    [
      "button | Stop",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll('[role="dialog"] button')].some(
              (b) => b.textContent.trim() === "Start test" && !b.disabled
            )
        );
        await sleep(2400);
        must(
          pathOf(page) === TESTS &&
            (await page.getByText("1 of 10").count()) === 0,
          "the test arrived after it was stopped"
        );
        must(
          (await dialog().locator('[role="alert"]').count()) === 0 &&
            (await page
              .locator('[role="status"][aria-live="polite"] > div')
              .count()) === 0,
          "stopping was reported as a failure"
        );
        return ms;
      },
    ],
  ],
  // Held still while the test is written: the choices, and the button that
  // started it (which says what is happening).
  {
    ignore: [
      /^input:checkbox \| /,
      /^radio \| /,
      /^button \| (Reading|Writing)$/,
    ],
  }
);
await extra(
  "new practice test: being written",
  "Escape and a press outside do not close it in the middle of the work",
  async () => {
    await writing();
    await page.keyboard.press("Escape");
    await page.mouse.click(8, 8);
    await sleep(300);
    must(
      (await page.locator('[role="dialog"]').count()) === 1,
      "the dialog closed while the test was being written"
    );
    await page.getByText("1 of 10").waitFor({ timeout: 9000 });
  }
);

await extra(
  "new practice test: being written",
  "the keyboard stays in the dialog while the test is written, whichever way Tab goes",
  async () => {
    await openSetup();
    // Started from the keyboard: the button that has it then goes still,
    // and the browser takes the keyboard off it.
    await dialog().getByRole("button", { name: "Start test" }).focus();
    await page.keyboard.press("Enter");
    await page.getByText("Reading the material").waitFor();
    for (const key of [
      "Shift+Tab",
      "Shift+Tab",
      "Shift+Tab",
      "Tab",
      "Tab",
      "Tab",
    ]) {
      await page.keyboard.press(key);
      must(
        await page.evaluate(
          () => !!document.activeElement?.closest('[role="dialog"]')
        ),
        `${key} took the keyboard out of the dialog`
      );
    }
    await page.getByText("1 of 10").waitFor({ timeout: 9000 });
  }
);

await state(
  page,
  "test: first question",
  startTest,
  [
    ["button | Close", goes(TESTS, "Cell Biology")],
    [
      /^radio \| [1-4] /,
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll("main button")].some(
              (b) => b.textContent.trim() === "Next"
            )
        );
        must(
          (await el.getAttribute("aria-checked")) === "true" &&
            (await page
              .locator('main [role="radio"][aria-checked="true"]')
              .count()) === 1,
          "not the one answer marked"
        );
        return ms;
      },
      { each: true },
    ],
    [
      "button | Back",
      async (el, { disabled }) => {
        must(disabled, "Back is offered on the first question");
      },
    ],
    [
      "button | Skip",
      async (el) => {
        const ms = await react(page, () => el.click(), P.text, "2 of 10");
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "test: first question",
  "the number keys choose an answer, Enter moves on, and a number with no answer does nothing",
  async () => {
    await startTest();
    await page.keyboard.press("9");
    await sleep(120);
    must(
      (await page
        .locator('main [role="radio"][aria-checked="true"]')
        .count()) === 0,
      "9 chose something"
    );
    await page.keyboard.press("Enter");
    await sleep(150);
    must(
      (await counter()).trim() === "1 of 10",
      "Enter moved on with nothing answered"
    );
    const ms = await react(
      page,
      () => page.keyboard.press("2"),
      () =>
        document
          .querySelectorAll('main [role="radio"]')[1]
          ?.getAttribute("aria-checked") === "true"
    );
    await page.keyboard.press("Enter");
    await sleep(200);
    must((await counter()).trim() === "2 of 10", "Enter did not move on");
    return ms;
  }
);
await extra(
  "test: first question",
  "the test has the screen to itself: the app's width and paper, none of its navigation, and the row with Next on screen",
  async () => {
    await startTest();
    await focused("the test");
    const row = await clears("Skip");
    must(
      row.top >= 0 && row.bottom <= row.floor,
      `the row ends at ${row.bottom}px in a window ${row.floor}px high`
    );
  }
);
await extra(
  "test: first question",
  "Enter on an answer's row chooses that row and moves on, and the key is not passed on to the next question",
  async () => {
    await startTest();
    const rows = page.locator('main [role="radio"]');
    await rows.nth(1).focus();
    const ms = await react(
      page,
      () => page.keyboard.press("Enter"),
      P.text,
      "2 of 10"
    );
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByText("1 of 10").waitFor({ timeout: 4000 });
    await sleep(250);
    must(
      (await rows.nth(1).getAttribute("aria-checked")) === "true",
      "the row under the keyboard was not recorded"
    );
    // Changing the answer the same way.
    await rows.nth(2).focus();
    await page.keyboard.press("Enter");
    await page.getByText("2 of 10").waitFor({ timeout: 4000 });
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByText("1 of 10").waitFor({ timeout: 4000 });
    await sleep(250);
    must(
      (await rows.nth(2).getAttribute("aria-checked")) === "true" &&
        (await page
          .locator('main [role="radio"][aria-checked="true"]')
          .count()) === 1,
      "Enter on another row moved on with the earlier answer"
    );
    // On to the written question (the fourth) by keys alone, from the
    // screen itself: its box opens empty, not holding the Enter.
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await page.getByText("2 of 10").waitFor({ timeout: 4000 });
    await page.locator("#content").focus();
    for (const next of ["3 of 10", "4 of 10"]) {
      await page.keyboard.press("1");
      await sleep(120);
      await page.keyboard.press("Enter");
      await page.getByText(next).waitFor({ timeout: 4000 });
      await sleep(200);
    }
    const held = await page.getByLabel("Your answer").inputValue();
    must(
      held === "",
      `the written question opened holding ${JSON.stringify(held)}`
    );
    return ms;
  }
);
await extra(
  "test: first question",
  "an answer chosen by its number after another row was pressed is the one Enter keeps",
  async () => {
    await startTest();
    const rows = page.locator('main [role="radio"]');
    // Row 1 is pressed (the keyboard is on it), then 3 changes the answer.
    await rows.nth(0).focus();
    await page.keyboard.press("Space");
    await sleep(120);
    await page.keyboard.press("3");
    await sleep(150);
    must(
      (await rows.nth(2).getAttribute("aria-checked")) === "true",
      "3 did not choose the third answer"
    );
    const ms = await react(
      page,
      () => page.keyboard.press("Enter"),
      P.text,
      "2 of 10"
    );
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByText("1 of 10").waitFor({ timeout: 4000 });
    await sleep(250);
    must(
      (await rows.nth(2).getAttribute("aria-checked")) === "true" &&
        (await page
          .locator('main [role="radio"][aria-checked="true"]')
          .count()) === 1,
      "Enter kept the row pressed first, not the answer shown as chosen"
    );
    return ms;
  }
);
const answered = async () => {
  await startTest();
  await page.locator('main [role="radio"]').nth(1).click();
  await sleep(150);
};
await state(
  page,
  "test: first question, answered",
  answered,
  [
    ["button | Next", (el) => react(page, () => el.click(), P.text, "2 of 10")],
    // Leaving asks first once there is an answer to lose.
    ["button | Close", opens("Leave the test?")],
  ],
  { ignore: [/^radio \| /, /^button \| Back$/] }
);
await extra(
  "test: first question, answered",
  "Enter on a button presses that button and nothing else: on Close it asks before leaving, on Next it moves one question on, not two",
  async () => {
    await answered();
    await page.getByRole("button", { name: "Close" }).focus();
    const ms = await react(
      page,
      () => page.keyboard.press("Enter"),
      P.dialog,
      "Leave the test?"
    );
    await dialog().getByRole("button", { name: "Keep going" }).click();
    await sleep(250);
    must(
      (await counter()).trim() === "1 of 10",
      `Enter on Close also moved the test on, to ${(await counter()).trim()}`
    );
    await page.getByRole("button", { name: "Next", exact: true }).focus();
    await page.keyboard.press("Enter");
    await sleep(350);
    must(
      (await counter()).trim() === "2 of 10",
      `Enter on Next went to ${(await counter()).trim()}`
    );
    return ms;
  }
);
const leaving = async () => {
  await answered();
  await page.getByRole("button", { name: "Close" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "test: leave?",
  leaving,
  [
    [
      "button | Keep going",
      async (el) => {
        const ms = await react(page, () => el.click(), P.noDialog);
        must(
          (await counter()).trim() === "1 of 10" &&
            (await page
              .locator('main [role="radio"]')
              .nth(1)
              .getAttribute("aria-checked")) === "true",
          "the answer or the place was lost"
        );
        return ms;
      },
    ],
    [
      "button | Leave",
      async (el) => {
        const ms = await react(page, () => el.click(), P.page, [
          TESTS,
          "Cell Biology",
        ]);
        // The test that was left is gone: its address has nothing to carry
        // on with, and leads back here to set up a new one.
        await page.goto(BASE + TEST);
        await dialog()
          .getByRole("button", { name: "Start test" })
          .waitFor({ timeout: 8000 });
        must(
          pathOf(page) === TESTS &&
            (await page.getByText("1 of 10").count()) === 0,
          `the abandoned test came back (${pathOf(page)})`
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
const second = async () => {
  await answered();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByText("2 of 10").waitFor();
  await sleep(250);
};
await state(
  page,
  "test: second question",
  second,
  [
    [
      "button | Back",
      async (el) => {
        const ms = await react(page, () => el.click(), P.text, "1 of 10");
        await sleep(250);
        must(
          (await page
            .locator('main [role="radio"]')
            .nth(1)
            .getAttribute("aria-checked")) === "true",
          "the earlier answer was not kept"
        );
        return ms;
      },
    ],
  ],
  { ignore: [/^radio \| /, /^button \| (Close|Skip)$/] }
);
await extra(
  "test: second question",
  "a refresh carries on at the same question with the same answers",
  async () => {
    await second();
    await page.locator('main [role="radio"]').nth(2).click();
    await sleep(200);
    await page.reload();
    await page.getByText("2 of 10").waitFor({ timeout: 10000 });
    await settle(page);
    must(
      (await page
        .locator('main [role="radio"]')
        .nth(2)
        .getAttribute("aria-checked")) === "true",
      "the answer to the question in view was lost"
    );
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByText("1 of 10").waitFor({ timeout: 4000 });
    await sleep(200);
    must(
      (await page
        .locator('main [role="radio"]')
        .nth(1)
        .getAttribute("aria-checked")) === "true",
      "the answer to the first question was lost"
    );
  }
);
const written = async () => {
  await startTest();
  await skip(3);
  await page.getByText("4 of 10").waitFor();
};
await state(
  page,
  "test: a written question",
  written,
  [
    [
      "textarea | Your answer",
      async (el) => {
        must(
          await el.evaluate((e) => e === document.activeElement),
          "the answer box does not have the keyboard"
        );
        await el.pressSequentially("3 Na+ out, 2 K+ in");
        must(
          (await el.inputValue()) === "3 Na+ out, 2 K+ in",
          "typing did not land (the number keys may have been taken)"
        );
        must(
          (await page.getByRole("button", { name: "Next" }).count()) === 1,
          "Next did not appear"
        );
        await page.keyboard.press("Enter");
        await sleep(200);
        must(
          (await counter()).trim() === "4 of 10" &&
            (await el.inputValue()).includes("\n"),
          "Enter left the question instead of starting a new line"
        );
      },
    ],
  ],
  { ignore: [/^button \| (Close|Back|Skip)$/] }
);
const last = async () => {
  await startTest();
  await skip(9);
  await page.getByText("10 of 10").waitFor();
};
await state(
  page,
  "test: last question",
  last,
  [["button | Finish test", opens("Finish with 10 unanswered?")]],
  { ignore: [/^radio \| /, /^button \| (Close|Back)$/] }
);
const finishing = async () => {
  await last();
  await page.getByRole("button", { name: "Finish test" }).click();
  await dialog().waitFor();
  await sleep(250);
};
await state(
  page,
  "test: finish with blanks?",
  finishing,
  [
    [
      "button | Go back to them",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document.querySelectorAll('[role="dialog"]').length === 0 &&
            document.body.innerText.includes("1 of 10")
        );
        return ms;
      },
    ],
    [
      "button | Finish test",
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            /Marking your answers|of 10 correct/.test(document.body.innerText)
        );
        await page
          .getByRole("heading", { name: "0 of 10 correct" })
          .waitFor({ timeout: 6000 });
        await page.waitForFunction(
          () => /attempt=/.test(location.search),
          null,
          { timeout: 4000 }
        );
        must(
          (await page.evaluate(() => Math.round(window.scrollY))) === 0,
          "the results did not start at the top"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "test: finish with blanks?",
  "with one blank it says it, and a full set of answers finishes without asking",
  async () => {
    await startTest();
    for (let q = 0; q < 10; q++) {
      if (q !== 1)
        await answerHere("3 sodium out and 2 potassium in for each ATP");
      await sleep(100);
      if (q < 9) {
        await page.getByRole("button", { name: /^(Next|Skip)$/ }).click();
        await sleep(220);
      }
    }
    await page.getByRole("button", { name: "Finish test" }).click();
    await dialog().waitFor();
    must(
      /Finish with 1 unanswered\?/.test(await dialog().innerText()) &&
        (await dialog()
          .getByRole("button", { name: "Go back to it" })
          .count()) === 1,
      "the wording does not match one blank"
    );
    await dialog().getByRole("button", { name: "Go back to it" }).click();
    await sleep(300);
    must(
      (await counter()).trim() === "2 of 10",
      "it did not go to the blank one"
    );
    await page.locator('main [role="radio"]').first().click();
    await sleep(100);
    for (let q = 1; q < 9; q++) {
      await page.getByRole("button", { name: "Next" }).click();
      await sleep(220);
    }
    await page.getByRole("button", { name: "Finish test" }).click();
    await page
      .getByRole("heading", { name: /of 10 correct/ })
      .waitFor({ timeout: 6000 });
    must((await dialog().count()) === 0, "it asked although nothing was blank");
  }
);

await extra(
  "test: finish with blanks?",
  "Go back to it puts the keyboard where the answer goes: in the box of a written question, and off the buttons of any other",
  async () => {
    const answerAllBut = async (blank) => {
      await startTest();
      for (let q = 0; q < 10; q++) {
        if (q !== blank) await answerHere("3 sodium out, 2 in");
        await sleep(100);
        if (q < 9) {
          await page.getByRole("button", { name: /^(Next|Skip)$/ }).click();
          await sleep(220);
        }
      }
      await page.getByRole("button", { name: "Finish test" }).click();
      await dialog().getByRole("button", { name: "Go back to it" }).click();
      await page.getByText(`${blank + 1} of 10`).waitFor({ timeout: 4000 });
      await sleep(300);
    };
    // The written question left blank.
    await answerAllBut(3);
    must(
      await page
        .getByLabel("Your answer")
        .evaluate((box) => box === document.activeElement),
      "the keyboard is not in the answer box"
    );
    await page.keyboard.type("abc");
    must(
      (await page.getByLabel("Your answer").inputValue()) === "abc",
      "typing after going back did not land in the box"
    );
    // A choice question left blank: a space must not skip it again.
    await answerAllBut(1);
    await page.keyboard.press("Space");
    await sleep(250);
    must(
      (await counter()).trim() === "2 of 10",
      `a space after going back moved to ${(await counter()).trim()}`
    );
    await page.keyboard.press("3");
    await sleep(150);
    must(
      (await page
        .locator('main [role="radio"]')
        .nth(2)
        .getAttribute("aria-checked")) === "true",
      "the number keys do not choose after going back"
    );
  }
);

const results = async () => {
  await startTest();
  await skip(9);
  await page.getByRole("button", { name: "Finish test" }).click();
  await dialog().getByRole("button", { name: "Finish test" }).click();
  await page
    .getByRole("heading", { name: "0 of 10 correct" })
    .waitFor({ timeout: 6000 });
  await page.waitForFunction(() => /attempt=/.test(location.search), null, {
    timeout: 4000,
  });
  await sleep(300);
};
const RESULT_TESTS = (missed, back, backHeading) => [
  ["button | Close", goes(back, backHeading)],
  [
    new RegExp(`^button \\| Turn the ${missed} you missed into cards$`),
    async (el) => {
      const ms = await react(
        page,
        () => el.click(),
        () =>
          [...document.querySelectorAll("main button")].some(
            (b) => b.textContent.trim() === "Added to your cards" && b.disabled
          )
      );
      await page
        .getByText(
          new RegExp(
            `${missed} cards? added\\. They'll show up in your next review\\.`
          )
        )
        .waitFor({ timeout: 4000 });
      return ms;
    },
  ],
  [
    "button | New test",
    async (el) => {
      // Set up in the same dialog, over these results, and the new test
      // takes their place.
      const ms = await react(
        page,
        () => el.click(),
        P.dialog,
        "New practice test"
      );
      await dialog().getByRole("radio", { name: "10", exact: true }).click();
      await dialog().getByRole("button", { name: "Start test" }).click();
      await page.getByText("1 of 10").waitFor({ timeout: 9000 });
      await sleep(300);
      must(
        pathOf(page) === TEST &&
          (await page.locator('[role="dialog"]').count()) === 0 &&
          (await page.getByRole("heading", { name: /correct$/ }).count()) === 0,
        `the new test did not take the place of the results (${pathOf(page)})`
      );
      return ms;
    },
  ],
  ["button | Done", goes(back, backHeading)],
];
await state(
  page,
  "test: results, just finished",
  results,
  RESULT_TESTS(10, TESTS, "Cell Biology"),
  { ignore: [] }
);
await extra(
  "test: results, just finished",
  "the new attempt is listed in the class afterwards with the file it was written from, and its cards are counted",
  async () => {
    await demoAt(page, TESTS);
    const before = await page.evaluate(() => history.state?.idx);
    await page.getByRole("button", { name: "New practice test" }).click();
    await dialog().getByRole("radio", { name: "10", exact: true }).click();
    await dialog().getByRole("button", { name: "Start test" }).click();
    await page.getByText("1 of 10").waitFor({ timeout: 9000 });
    await sleep(300);
    await skip(9);
    await page.getByRole("button", { name: "Finish test" }).click();
    await dialog().getByRole("button", { name: "Finish test" }).click();
    await page
      .getByRole("heading", { name: "0 of 10 correct" })
      .waitFor({ timeout: 6000 });
    await page.waitForFunction(() => /attempt=/.test(location.search), null, {
      timeout: 4000,
    });
    // The results say what the test was written from.
    must(
      (await page
        .locator("main")
        .getByText("Written from Lecture 4 - Membranes and transport.md")
        .count()) === 1,
      "the results do not say which file the test was written from"
    );
    await page.getByRole("button", { name: /^Turn the 10 you missed/ }).click();
    await page.getByRole("button", { name: "Added to your cards" }).waitFor();
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await sleep(300);
    must(
      (await tabCount("Tests")) === 2 && (await tabCount("Cards")) === 26,
      `tests ${await tabCount("Tests")}, cards ${await tabCount("Cards")}`
    );
    // Done steps back to the class: the test is not left behind it in the history.
    must(
      (await page.evaluate(() => history.state?.idx)) === before &&
        pathOf(page) === TESTS,
      `Done added to the history instead of stepping back (${pathOf(page)})`
    );
    // And so does its row in the list.
    const row = page.getByRole("link", { name: /^0 of 10 correct/ });
    must(
      /From Lecture 4 - Membranes and transport\.md/.test(
        await row.innerText()
      ),
      `the new attempt's row says "${(await row.innerText()).replace(/\s+/g, " ")}"`
    );
    // Opened again later, it does not offer to make the same cards a second time.
    await row.click();
    await page
      .getByRole("heading", { name: "0 of 10 correct" })
      .waitFor({ timeout: 5000 });
    await sleep(300);
    const again = page
      .locator("main button")
      .filter({ hasText: /in your cards|you missed/ });
    must(
      (await again.innerText()).trim() === "Already in your cards" &&
        (await again.isDisabled()),
      `opened again, the button says "${(await again.innerText()).trim()}"`
    );
    must(
      (await page
        .locator("main")
        .getByText("Written from Lecture 4 - Membranes and transport.md")
        .count()) === 1,
      "opened again, the attempt no longer says which file it was written from"
    );
  }
);
await extra(
  "test: results, just finished",
  "Done pressed before the attempt has finished saving leaves for the class and stays there, and the attempt is still saved",
  async () => {
    await startTest();
    await skip(9);
    await page.getByRole("button", { name: "Finish test" }).click();
    await dialog().getByRole("button", { name: "Finish test" }).click();
    // As soon as it is there: the save takes a moment longer.
    await page.getByRole("button", { name: "Done" }).click({ timeout: 6000 });
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await sleep(1200);
    must(
      pathOf(page) === TESTS,
      `the results pulled the screen back to ${pathOf(page)}`
    );
    must(
      (await page.getByRole("link", { name: /^0 of 10 correct/ }).count()) ===
        1,
      "the attempt was not saved"
    );
  }
);
const pastAttempt = async () => {
  await demoAt(page, TESTS);
  // The demo's own earlier attempt, which is five questions long.
  await page.getByRole("link", { name: /^4 of 5 correct/ }).click();
  await page.getByRole("heading", { name: "4 of 5 correct" }).waitFor();
  await sleep(350);
};
await state(
  page,
  "test: an earlier attempt, opened from the class",
  pastAttempt,
  RESULT_TESTS(1, TESTS, "Cell Biology"),
  { ignore: [] }
);
const fromProgress = async () => {
  await demoAt(page, "/progress");
  await page.getByRole("link", { name: /^Cell Biology \d+%/ }).click();
  await page.getByRole("heading", { name: "4 of 5 correct" }).waitFor();
  await sleep(350);
};
await state(
  page,
  "test: an earlier attempt, opened from Progress",
  fromProgress,
  [
    ["button | Close", goes("/progress", "Progress")],
    ["button | Done", goes("/progress", "Progress")],
  ],
  { ignore: [/^button \| (Turn the|New test)/] }
);

/* ── Review ───────────────────────────────────────────────────────────── */
const REVIEW = "/review?class=demo-class-bio";
const openReview = async () => {
  await demoAt(page, CLASS);
  await page.getByRole("link", { name: /^Review \d+ cards?$/ }).click();
  await page.getByText("1 of 7").waitFor({ timeout: 5000 });
  await sleep(400);
};
const turned = () =>
  page.evaluate(
    () =>
      document
        .querySelector('main [role="button"] span')
        ?.getAttribute("aria-hidden") === "true"
  );
// The count beside the session's line ("2 of 7"), found by the line it
// follows.
const COUNT = '[aria-label="Session progress"] + span';
const position = () => page.locator(COUNT).innerText();
await state(
  page,
  "review: the question",
  openReview,
  [
    ["button | End session", goes(CLASS, "Cell Biology")],
    [
      /^button \| Question: ?/,
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            document
              .querySelector('main [role="button"] span')
              ?.getAttribute("aria-hidden") === "true" &&
            [...document.querySelectorAll("main button")].some((b) =>
              b.textContent.startsWith("Got it")
            )
        ),
    ],
    [
      "button | Show answer",
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            document
              .querySelector('main [role="button"] span')
              ?.getAttribute("aria-hidden") === "true" &&
            [...document.querySelectorAll("main button")].some((b) =>
              b.textContent.startsWith("Got it")
            )
        ),
    ],
  ],
  { ignore: [] }
);
await extra(
  "review: the question",
  "Space and Enter turn the card, 1 2 3 do nothing yet, Escape ends the session",
  async () => {
    await openReview();
    await page.keyboard.press("3");
    await sleep(150);
    must(
      (await position()).trim() === "1 of 7",
      "a grade key worked before the answer was shown"
    );
    const ms = await react(
      page,
      () => page.keyboard.press("Space"),
      () =>
        document
          .querySelector('main [role="button"] span')
          ?.getAttribute("aria-hidden") === "true"
    );
    await page.keyboard.press("Enter");
    await sleep(300);
    must(!(await turned()), "Enter did not turn it back");
    must(pathOf(page) === REVIEW, `the review is at ${pathOf(page)}`);
    await react(page, () => page.keyboard.press("Escape"), P.page, [
      CLASS,
      "Cell Biology",
    ]);
    return ms;
  }
);
const answerSide = async () => {
  await openReview();
  await page.getByRole("button", { name: "Show answer" }).click();
  await page.getByRole("button", { name: /^Got it/ }).waitFor();
  await sleep(450);
};
const nextCard = (want) => (el) =>
  react(
    page,
    () => el.click(),
    ([count, want]) =>
      document.querySelector(count)?.textContent.trim() === want &&
      [...document.querySelectorAll("main button")].some(
        (b) => b.textContent.trim() === "Show answer"
      ),
    [COUNT, want]
  );
await state(
  page,
  "review: the answer",
  answerSide,
  [
    [
      /^button \| Question: ?/,
      (el) =>
        react(
          page,
          () => el.click(),
          () =>
            [...document.querySelectorAll("main button")].some(
              (b) => b.textContent.trim() === "Show answer"
            )
        ),
    ],
    [/^button \| Forgot in a minute$/, nextCard("2 of 8")],
    [/^button \| Hard /, nextCard("2 of 7")],
    [/^button \| Got it /, nextCard("2 of 7")],
  ],
  { ignore: [/^button \| End session$/] }
);
await extra(
  "review: the answer",
  "the keys 1, 2 and 3 grade the card",
  async () => {
    await answerSide();
    const ms = await react(
      page,
      () => page.keyboard.press("1"),
      (count) => document.querySelector(count)?.textContent.trim() === "2 of 8",
      COUNT
    );
    await page.keyboard.press("Space");
    await sleep(350);
    await page.keyboard.press("2");
    await sleep(250);
    must((await position()).trim() === "3 of 8", "2 did not grade");
    await page.keyboard.press("Space");
    await sleep(350);
    await page.keyboard.press("3");
    await sleep(250);
    must((await position()).trim() === "4 of 8", "3 did not grade");
    return ms;
  }
);
const drag = async (dx) => {
  const box = await page.locator('main [role="button"]').boundingBox();
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x + (dx * i) / 12, y, { steps: 1 });
    await sleep(12);
  }
  await page.mouse.up();
  await sleep(450);
};
await extra(
  "review: the answer",
  "dragging the card right is Got it, left is Forgot, and a small nudge is neither",
  async () => {
    await answerSide();
    await drag(60);
    must(
      (await position()).trim() === "1 of 7" && (await turned()),
      "a small nudge graded or turned the card"
    );
    await drag(220);
    must(
      (await position()).trim() === "2 of 7",
      `after a drag to the right it says ${(await position()).trim()}`
    );
    await page.getByRole("button", { name: "Show answer" }).click();
    await sleep(450);
    await drag(-220);
    must(
      (await position()).trim() === "3 of 8",
      `after a drag to the left it says ${(await position()).trim()}`
    );
  }
);
const finishReview = async () => {
  await openReview();
  for (let i = 0; i < 7; i++) {
    await page.keyboard.press("Space");
    await sleep(120);
    await page.keyboard.press("3");
    await sleep(160);
  }
  await page
    .getByRole("heading", { name: "7 cards reviewed" })
    .waitFor({ timeout: 5000 });
  await sleep(700);
};
await state(
  page,
  "review: finished",
  finishReview,
  [
    ["button | End session", goes(CLASS, "Cell Biology")],
    [
      /^button \| Review your other classes \(\d+\)$/,
      async (el, { name }) => {
        const n = name.match(/\d+/)[0];
        const ms = await react(
          page,
          () => el.click(),
          ([count, want]) =>
            location.pathname + location.search === "/review" &&
            document.querySelector(count)?.textContent.trim() === want,
          [COUNT, `1 of ${n}`]
        );
        // The session is of every class now, and ending it still leads to
        // the class it all started from.
        await page.getByRole("button", { name: "End session" }).click();
        await page
          .getByRole("heading", { name: "Cell Biology" })
          .waitFor({ timeout: 4000 });
        must(
          pathOf(page) === CLASS,
          `leaving the second session went to ${pathOf(page)}`
        );
        return ms;
      },
    ],
    [
      "button | Done",
      async (el) => {
        const ms = await react(page, () => el.click(), P.page, [
          CLASS,
          "Cell Biology",
        ]);
        await sleep(300);
        must(
          (await page.getByRole("link", { name: /^Review \d+/ }).count()) === 0,
          "the class still asks for a review"
        );
        must(
          /1[0-6] of 16 cards remembered/.test(
            await page.locator("main").innerText()
          ),
          "the class does not show what is remembered now"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);
await extra(
  "review: finished",
  "the session is counted: today is marked on Today, and the count beside it has gone down",
  async () => {
    await finishReview();
    await page.getByRole("button", { name: "Done" }).click();
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: /Today/ })
      .first()
      .click();
    await page.locator("main h1").waitFor();
    await sleep(400);
    const said = Number(((await h1(page)).match(/^\d+/) ?? ["-1"])[0]);
    const badge = Number(
      ((
        await page
          .getByRole("navigation", { name: "Main" })
          .getByRole("link", { name: /Today/ })
          .first()
          .innerText()
      ).match(/\d+/) ?? ["-2"])[0]
    );
    must(
      said > 0 && said < 19 && said === badge,
      `Today says "${await h1(page)}" and the count beside Today is ${badge}`
    );
    must(
      /day streak/.test(await page.locator("main").innerText()),
      "no streak is shown after studying"
    );
  }
);
const nothingDue = async () => {
  await demoAt(page, "/library");
  await page.getByRole("button", { name: "New class" }).click();
  await dialog().getByLabel("Name").fill("Astronomy");
  await page.keyboard.press("Enter");
  await page.getByRole("heading", { name: "Astronomy" }).waitFor();
  await settle(page);
  const id = pathOf(page).split("/").pop();
  await page.evaluate((to) => {
    history.pushState(history.state, "", to);
    dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
  }, `/review?class=${id}`);
  await page
    .getByRole("heading", { name: "Nothing to review right now" })
    .waitFor({ timeout: 5000 });
  await sleep(300);
};
await state(
  page,
  "review: nothing to review",
  nothingDue,
  [
    [
      "button | End session",
      async (el) => {
        await el.click();
        await sleep(500);
        must(
          /^\/library\//.test(pathOf(page)) || pathOf(page) === "/today",
          `it went to ${pathOf(page)}`
        );
      },
    ],
    [
      /^button \| Review your other classes \(19\)$/,
      (el) =>
        react(
          page,
          () => el.click(),
          (count) =>
            location.pathname + location.search === "/review" &&
            document.querySelector(count)?.textContent.trim() === "1 of 19",
          COUNT
        ),
    ],
    [
      "button | Back",
      async (el) => {
        await el.click();
        await sleep(500);
        must(
          /^\/library\//.test(pathOf(page)) || pathOf(page) === "/today",
          `it went to ${pathOf(page)}`
        );
      },
    ],
  ],
  { ignore: [] }
);
// Over every class there are more new cards than one session takes, so the end offers to keep going.
const finishAll = async () => {
  await demoAt(page, "/today");
  await page.getByRole("link", { name: "Start review" }).click();
  await page.getByText("1 of 19").waitFor({ timeout: 5000 });
  await sleep(300);
  for (let i = 0; i < 19; i++) {
    await page.keyboard.press("Space");
    await sleep(90);
    await page.keyboard.press("3");
    await sleep(130);
  }
  await page
    .getByRole("heading", { name: "19 cards reviewed" })
    .waitFor({ timeout: 6000 });
  await sleep(700);
};
await state(
  page,
  "review: every class, finished, with more waiting",
  finishAll,
  [
    [
      "button | End session",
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
      /^button \| Keep going \(\d+ more\)$/,
      async (el, { name }) => {
        const n = name.match(/\d+/)[0];
        const ms = await react(
          page,
          () => el.click(),
          ([count, want]) =>
            document.querySelector(count)?.textContent.trim() === want &&
            [...document.querySelectorAll("main button")].some(
              (b) => b.textContent.trim() === "Show answer"
            ),
          [COUNT, `1 of ${n}`]
        );
        for (let i = 0; i < Number(n); i++) {
          await page.keyboard.press("Space");
          await sleep(90);
          await page.keyboard.press("3");
          await sleep(130);
        }
        await page
          .getByRole("heading", { name: `${n} cards reviewed` })
          .waitFor({ timeout: 5000 });
        await sleep(600);
        must(
          (await page.locator("main button").allInnerTexts())
            .map((b) => b.trim())
            .join("|") === "Done",
          "it still offers more when nothing is left"
        );
        await page.getByRole("button", { name: "Done" }).click();
        await page.waitForFunction(() => location.pathname === "/today", null, {
          timeout: 4000,
        });
        await sleep(300);
        must(
          /caught up/.test(await h1(page)),
          `Today says "${await h1(page)}" with nothing left`
        );
        // And the highlighter is drawn across it: everything is in memory.
        await page.waitForFunction(
          () => {
            const mark = document.querySelector("main h1 .hl");
            return (
              !!mark &&
              Number(getComputedStyle(mark).getPropertyValue("--hl")) > 0.99
            );
          },
          null,
          { timeout: 4000 }
        );
        return ms;
      },
    ],
    [
      "button | Done",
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
  { ignore: [] }
);
await extra(
  "review: the question",
  "the review has the screen to itself: the app's width and paper, none of its navigation, and the answer row on screen",
  async () => {
    await openReview();
    await focused("the review");
    const row = await clears("Show answer");
    must(
      row.top >= 0 && row.bottom <= row.floor,
      `Show answer ends at ${row.bottom}px in a window ${row.floor}px high`
    );
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.getByRole("button", { name: /^Got it/ }).waitFor();
    await sleep(450);
    const grades = await clears("Got it");
    must(
      grades.top >= 0 && grades.bottom <= grades.floor,
      `the grades end at ${grades.bottom}px in a window ${grades.floor}px high`
    );
  }
);
await extra(
  "review: the answer",
  "Space and Enter on a button press that button, and leave the card as it is",
  async () => {
    await answerSide();
    // The keyboard on End session: Enter ends it, and does not turn the
    // card back over first.
    await page.getByRole("button", { name: "End session" }).focus();
    await page.keyboard.press("Space");
    await page.getByRole("heading", { name: "Cell Biology" }).waitFor();
    must(
      pathOf(page) === CLASS,
      `Space on End session went to ${pathOf(page)}`
    );
    await answerSide();
    await page.getByRole("button", { name: /^Hard/ }).focus();
    const ms = await react(
      page,
      () => page.keyboard.press("Enter"),
      (count) => document.querySelector(count)?.textContent.trim() === "2 of 7",
      COUNT
    );
    return ms;
  }
);

/* ── Progress, and the demo's Settings and Help ───────────────────────── */
const CLASSES = {
  "Data Structures": "demo-class-cs",
  "Cell Biology": "demo-class-bio",
  Microeconomics: "demo-class-econ",
};
await state(page, "progress", () => demoAt(page, "/progress"), [
  [
    /^link \| (Data Structures|Cell Biology|Microeconomics) \d+ of \d+$/,
    async (el, { name }) => {
      const cls = Object.keys(CLASSES).find((c) => name.startsWith(c));
      const ms = await react(page, () => el.click(), P.page, [
        `/library/${CLASSES[cls]}`,
        cls,
      ]);
      const back = page.locator("main a").first();
      must(
        (await back.innerText()).trim() === "Progress",
        `the way back says ${(await back.innerText()).trim()}`
      );
      await back.click();
      await page
        .getByRole("heading", { name: "Progress" })
        .waitFor({ timeout: 4000 });
      return ms;
    },
    { each: true },
  ],
  [
    /^link \| Cell Biology \d+% /,
    goes(CLASS + "/test?attempt=demo-quiz-bio-1", "4 of 5 correct"),
  ],
]);
const labelShown = () =>
  page.evaluate(
    () =>
      document.querySelector(
        'div[aria-hidden="true"].pointer-events-none.fixed'
      )?.textContent ?? ""
  );
await extra(
  "progress",
  "in Coming up each day's count stands on its own bar, not in a row along the top",
  async () => {
    await demoAt(page, "/progress");
    await page.getByRole("heading", { name: "Coming up" }).waitFor();
    const days = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'section[aria-label="Coming up"] [data-tip]'
        ),
      ].map((day) => {
        const area = day.firstElementChild;
        const count = area.querySelector("span");
        const bar = area.lastElementChild.getBoundingClientRect();
        return {
          said: count ? Number(count.textContent) : 0,
          // From the foot of the number to the top of its bar.
          gap: count
            ? Math.round(bar.top - count.getBoundingClientRect().bottom)
            : null,
          bar: Math.round(bar.height),
        };
      })
    );
    const counted = days.filter((d) => d.said > 0);
    must(
      days.length === 7 && counted.length > 0,
      `seven days are expected, some with cards: ${JSON.stringify(days)}`
    );
    must(
      counted.every((d) => d.gap >= 0 && d.gap <= 10),
      `a count is not on its bar: ${JSON.stringify(counted)}`
    );
    const most = Math.max(...counted.map((d) => d.said));
    must(
      counted.every((d) => d.said === most || d.bar < 80) &&
        days.every((d) => d.said > 0 || d.gap === null),
      `the bars do not follow the counts: ${JSON.stringify(days)}`
    );
  }
);
await extra(
  "progress",
  "a day on the calendar and a column of the week ahead say what they are the moment they are pointed at",
  async () => {
    await demoAt(page, "/progress");
    // A tap on a phone, the pointer anywhere else.
    const point = async (target) => {
      await target.scrollIntoViewIfNeeded();
      if (PHONE) await target.tap();
      else await target.hover();
      await sleep(150);
      return labelShown();
    };
    const day = await point(page.locator("main [data-tip]").nth(30));
    must(
      /: (you studied|no study)$/.test(day),
      `a day on the calendar says "${day}"`
    );
    const ahead = await point(
      page.locator('section[aria-label="Coming up"] [data-tip]').first()
    );
    must(
      /due later today|due on /.test(ahead),
      `a column of the week ahead says "${ahead}"`
    );
  }
);
await extra(
  "today",
  "every letter of the week says what its day is when pointed at, the days still to come too",
  async () => {
    // The days still to come said nothing and kept the plain arrow: two
    // letters of the seven that did not answer looked broken.
    await demoAt(page, "/today");
    const letters = page.locator('section[aria-label="This week"] li');
    must(
      (await letters.count()) === 7,
      `the week has ${await letters.count()} letters`
    );
    // Monday is 0. (This runs in the same time zone as the browser.)
    const today = (new Date().getDay() + 6) % 7;
    for (let i = 0; i < 7; i++) {
      const letter = letters.nth(i);
      await letter.scrollIntoViewIfNeeded();
      if (PHONE) await letter.tap();
      else await letter.hover();
      await sleep(150);
      const said = await labelShown();
      const cursor = await letter.evaluate((el) => getComputedStyle(el).cursor);
      const wanted =
        i > today
          ? /^[A-Z][a-z]+day: still to come$/
          : i === today
            ? /^Today: (you studied|no study)$/
            : /^[A-Z][a-z]+day: (you studied|no study)$/;
      must(
        wanted.test(said) && cursor === "pointer",
        `letter ${i + 1} of the week says "${said}" under a ${cursor} cursor`
      );
    }
  }
);
await extra(
  "progress",
  "no button shows a label under the pointer",
  async () => {
    // Icon buttons had one for a while. A plus, an arrow, a bin and a cross
    // say what they do; the label was noise.
    for (const address of [
      CLASS + "?tab=materials",
      CLASS + "?tab=tests",
      "/ask",
    ]) {
      await demoAt(page, address, {
        wait: address === "/ask" ? "textarea" : "h1",
      });
      must(
        (await page.locator("button[data-tip], button[title]").count()) === 0,
        `a button on ${address} carries a label to show`
      );
    }
    if (PHONE) return;
    await page.getByRole("button", { name: "Send" }).hover();
    await sleep(150);
    must((await labelShown()) === "", `Send shows "${await labelShown()}"`);
    await page
      .getByRole("button", { name: "Add material or change how Lumi answers" })
      .hover();
    await sleep(150);
    must((await labelShown()) === "", `the + shows "${await labelShown()}"`);
  }
);
await extra(
  "the look",
  "one typeface: cards, the review card and a test question are set in the same face as everything else",
  async () => {
    const face = (selector) =>
      page.evaluate((s) => {
        const el = document.querySelector(s);
        return el
          ? getComputedStyle(el).fontFamily.split(",")[0].replace(/"/g, "")
          : "(nothing there)";
      }, selector);
    await demoAt(page, CLASS);
    const body = await face("body");
    const card = await face('[role="tabpanel"] ul li span.read');
    await demoAt(page, "/review", { wait: '[role="button"]' });
    const review = await face('[role="button"] > span');
    await startTest();
    const question = await face("main h1");
    // (They were in a serif, which beside everything else read as another
    // app's text.)
    must(
      card === body && review === body && question === body,
      `the app is in ${body}; a card ${card}, the review card ${review}, a question ${question}`
    );
    const fetched = await page.evaluate(() =>
      [...document.fonts]
        .filter((f) => f.status === "loaded")
        .map((f) => f.family.replace(/"/g, ""))
    );
    must(
      !fetched.some((f) => /Literata/.test(f)),
      `a second typeface is still fetched: ${[...new Set(fetched)].join(", ")}`
    );
  }
);
await extra(
  "the look",
  "no text box has a resize grip, nothing draws a scrollbar, and a mark with something to say shows the hand",
  async () => {
    await demoAt(page, CLASS);
    await page.getByRole("button", { name: "Write a card" }).click();
    await dialog().locator("textarea").first().waitFor();
    const grips = await page.evaluate(() =>
      [...document.querySelectorAll("textarea")].map(
        (t) => getComputedStyle(t).resize
      )
    );
    must(
      grips.length === 2 && grips.every((g) => g === "none"),
      `the boxes of Write a card can be resized: ${grips.join(", ")}`
    );
    await page.keyboard.press("Escape");
    await demoAt(page, "/ask", { wait: "textarea" });
    const drawn = await page.evaluate(() =>
      [...document.querySelectorAll("html, body, main, main *")]
        .filter((el) => {
          const style = getComputedStyle(el);
          return (
            /(auto|scroll)/.test(style.overflowY + style.overflowX) &&
            style.scrollbarWidth !== "none"
          );
        })
        .map((el) => el.tagName.toLowerCase())
    );
    must(
      drawn.length === 0,
      `these would draw a scrollbar: ${drawn.join(", ")}`
    );
    await demoAt(page, "/today");
    const cursors = await page.evaluate(() =>
      [...document.querySelectorAll("main [data-tip]")].map(
        (el) => getComputedStyle(el).cursor
      )
    );
    must(
      cursors.length > 0 && cursors.every((c) => c === "pointer"),
      `the week's letters show ${[...new Set(cursors)].join(", ")}`
    );
  }
);
await extra(
  "review: the answer",
  "the line at the top records how each card went, the pile thins as it goes, and the summary keeps the line",
  async () => {
    // Microeconomics has three cards waiting in the demo.
    await demoAt(page, "/review?class=demo-class-econ", {
      wait: '[role="button"]',
    });
    const marks = () =>
      page
        .locator('[role="progressbar"] [data-mark]')
        .evaluateAll((els) => els.map((el) => el.getAttribute("data-mark")));
    const pile = () => page.locator("[data-pile]").count();
    const answer = async (key) => {
      await page.keyboard.press("Space");
      await sleep(280);
      await page.keyboard.press(key);
      await sleep(420);
    };
    must((await marks()).length === 0, "the line starts with something on it");
    must(
      (await pile()) === 2,
      `with two cards to come the pile shows ${await pile()}`
    );
    await answer("3");
    must(
      (await pile()) === 1,
      `with one card to come the pile shows ${await pile()}`
    );
    await answer("2");
    must(
      (await pile()) === 0,
      `on the last card the pile shows ${await pile()}`
    );
    // Forgotten: it is put back in, so there is one more to come.
    await answer("1");
    must(
      JSON.stringify(await marks()) ===
        JSON.stringify(["good", "hard", "again"]),
      `the line reads ${JSON.stringify(await marks())}`
    );
    const colors = await page
      .locator('[role="progressbar"] [data-mark]')
      .evaluateAll((els) =>
        els.map((el) => getComputedStyle(el).backgroundColor)
      );
    must(
      new Set(colors).size === 3,
      `the three answers are drawn in ${new Set(colors).size} colors: ${colors.join(" | ")}`
    );
    await answer("3");
    await page
      .getByRole("heading", { name: "4 cards reviewed" })
      .waitFor({ timeout: 5000 });
    await sleep(700);
    const kept = await page
      .locator("main [data-mark]")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-mark")));
    must(
      JSON.stringify(kept) ===
        JSON.stringify(["good", "hard", "again", "good"]),
      `the summary's line reads ${JSON.stringify(kept)}`
    );
    await page
      .getByText("You got 2, found 1 hard and forgot 1.")
      .waitFor({ timeout: 3000 });
  }
);
await extra(
  "today",
  "leaving the demo and starting it again, with no page loaded in between, starts from the sample data as new",
  async () => {
    await demoAt(page, "/library");
    await page.evaluate(() => {
      window.__here = true;
    });
    // Something is changed: a class is added.
    await page
      .getByRole("button", { name: /New class/ })
      .first()
      .click();
    await dialog().getByLabel("Name").fill("Left behind");
    await dialog().getByRole("button", { name: "Create class" }).click();
    await page
      .getByRole("heading", { name: "Left behind" })
      .waitFor({ timeout: 6000 });
    // Out to the sign-in page, and in again from there.
    await page
      .getByRole("button", { name: /^Sign in/ })
      .first()
      .click();
    await page.getByRole("heading", { name: "Sign in" }).waitFor();
    await page
      .getByRole("link", { name: "Look around the demo instead" })
      .click();
    await page.locator("main h1").first().waitFor({ timeout: 6000 });
    await sleep(500);
    must(
      await page.evaluate(() => window.__here === true),
      "the page was loaded afresh somewhere on the way"
    );
    const names = await page
      .locator('main a[href^="/library/"]')
      .allInnerTexts();
    must(
      names.length === 3 && !names.some((n) => n.includes("Left behind")),
      `the second visit shows: ${names.map((n) => n.split("\n")[0]).join(", ")}`
    );
  }
);
await extra(
  "today",
  "the note that this is the demo sits in the page, and the foot of the navigation stays on screen",
  async () => {
    // It was a bar across the top of the window. That pushed the whole
    // frame down by its own height, and the account's name at the foot of
    // the navigation off the bottom of the screen.
    await demoAt(page, "/today");
    const seen = await page.evaluate(() => {
      const note = [...document.querySelectorAll("p")].find((p) =>
        p.textContent.includes("You're in the demo")
      );
      const box = note?.closest("div")?.getBoundingClientRect();
      const main = document.querySelector("main")?.getBoundingClientRect();
      const foot = [...document.querySelectorAll("aside button")].at(-1);
      const footBox = foot?.getBoundingClientRect();
      return {
        note: box ? { left: box.left, right: box.right, top: box.top } : null,
        main: main ? { left: main.left, right: main.right } : null,
        foot:
          footBox && footBox.height > 0
            ? { bottom: footBox.bottom, text: foot.textContent.trim() }
            : null,
        tall: window.innerHeight,
        scrolled: window.scrollY,
      };
    });
    must(!!seen.note && !!seen.main, "the note is not on the page");
    must(
      seen.note.left >= seen.main.left - 1 &&
        seen.note.right <= seen.main.right + 1,
      `the note runs from ${seen.note.left} to ${seen.note.right}, and the page from ${seen.main.left} to ${seen.main.right}`
    );
    // The navigation's foot is only there on a wide screen.
    if (!PHONE) {
      must(
        !!seen.foot && seen.scrolled === 0 && seen.foot.bottom <= seen.tall,
        `the foot of the navigation ("${seen.foot?.text}") ends at ${seen.foot?.bottom} on a screen ${seen.tall} tall`
      );
    }
  }
);
await extra(
  "today",
  "each sentence under the headline is kept whole, so a line only ever breaks between two of them",
  async () => {
    // With the greeting in front, the line grew past its old measure and
    // left "About" at the end of one line and "5 minutes." on the next,
    // beside room for both.
    await demoAt(page, "/today");
    const seen = await page.evaluate(() => {
      const lead = document.querySelector("main h1 + p");
      const line = parseFloat(getComputedStyle(lead).lineHeight);
      return [...lead.querySelectorAll("span")].map((s) => ({
        text: s.textContent.trim(),
        lines: Math.round(s.getBoundingClientRect().height / line),
        fits: s.scrollWidth <= lead.clientWidth,
      }));
    });
    must(seen.length >= 2, `the line has ${seen.length} sentences marked`);
    const broken = seen.filter((s) => s.fits && s.lines > 1);
    must(
      broken.length === 0,
      `broken inside a sentence: ${broken.map((s) => s.text).join(" | ")}`
    );
  }
);
await extra(
  "settings",
  "the demo has one theme button, light and dark, kept in this browser, and no list of themes",
  async () => {
    await demoAt(page, "/settings");
    const theme = () =>
      page.evaluate(() => document.documentElement.getAttribute("data-theme"));
    must(
      (await page.getByRole("radio").count()) === 0,
      "the demo's Settings still offers a list of themes or voices"
    );
    await page
      .getByRole("button", { name: "Switch to the dark theme" })
      .click();
    await sleep(450);
    must(
      (await theme()) === "dark",
      `after the button the theme is ${await theme()}`
    );
    await page.reload();
    await page.getByRole("heading", { name: "Settings" }).waitFor();
    must((await theme()) === "dark", "dark was not kept over a reload");
    await page
      .getByRole("button", { name: "Switch to the light theme" })
      .click();
    await sleep(450);
    must(
      (await theme()) === null,
      `back to light the theme is ${await theme()}`
    );
  }
);
await extra(
  "today",
  "it says good morning, afternoon or evening before what is due, and a class name re-inks under the pointer",
  async () => {
    await demoAt(page, "/today");
    // The words as written, not as laid out: where the line breaks between
    // two sentences, Safari's engine leaves the space between them out of
    // the text it reports for the screen.
    const lead = (await page.locator("main h1 + p").first().textContent())
      .replace(/\s+/g, " ")
      .trim();
    must(
      /^Good (morning|afternoon|evening)\. \d+ due and \d+ new\. About \d+ minutes?\.$/.test(
        lead
      ),
      `under the headline it says "${lead}"`
    );
    // Only where there is a pointer that hovers.
    if (PHONE) return;
    const name = page.locator('main a[href^="/library/"] .hl').first();
    const ink = () =>
      name.evaluate((el) => getComputedStyle(el).getPropertyValue("--hl-ink"));
    await page.mouse.move(2, 2);
    await sleep(250);
    const before = await ink();
    await name.hover();
    await sleep(300);
    const under = await ink();
    must(
      before !== under,
      `the highlight is ${before} with and without the pointer on it`
    );
  }
);
await state(
  page,
  "settings (demo)",
  () => demoAt(page, "/settings"),
  [
    [
      /^button \| Sign in( #2)?$/,
      async (el) => {
        // A mark on the page: gone if leaving loaded the page afresh.
        await page.evaluate(() => {
          window.__here = true;
        });
        const ms = await reactNav(
          page,
          () => el.click(),
          async () =>
            pathOf(page) === "/login" &&
            (await h1(page)) === "Sign in" &&
            (await page.evaluate(() => sessionStorage.getItem("lumi:demo"))) ===
              null
        );
        must(
          await page.evaluate(() => window.__here === true),
          "going to sign in from the demo loaded the page afresh"
        );
        return ms;
      },
      { each: true },
    ],
    [
      "button | Leave the demo",
      async (el) => {
        await page.evaluate(() => {
          window.__here = true;
        });
        const ms = await reactNav(
          page,
          () => el.click(),
          async () =>
            pathOf(page) === "/" && /Study what you're/.test(await h1(page))
        );
        must(
          await page.evaluate(() => window.__here === true),
          "leaving the demo loaded the page afresh"
        );
        return ms;
      },
    ],
  ],
  {
    ignore: SHELL.filter((re) => !/Sign in/.test(re.source)).concat([
      /^button \| Sign in to use your own notes$/,
    ]),
  }
);
await state(page, "help (demo)", () => demoAt(page, "/support"), [
  [
    /^link \| support@studywithlumi\.com$/,
    async (el) => {
      must(
        (await el.getAttribute("href")) === "mailto:support@studywithlumi.com",
        "wrong address"
      );
      must(
        /Sending messages is off in the demo/.test(
          await page.locator("main").innerText()
        ),
        "it does not say why there is no form"
      );
    },
  ],
  legalTests(page, "/support", "Help and feedback"),
]);

/* ── Dead ends inside the app ─────────────────────────────────────────── */
await state(
  page,
  "no such page (in the app)",
  () => demoAt(page, "/nothing/here"),
  [
    [
      "link | Lumi AI, home",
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
  { ignore: [] }
);
await state(
  page,
  "a class that is not there",
  () => demoAt(page, "/library/not-a-class"),
  [["link | Go to the library", goes("/library", "Library")]]
);
await state(
  page,
  "a test for a class that is not there",
  () => demoAt(page, "/library/not-a-class/test"),
  [
    ["button | Close", goes("/library", "Library")],
    ["link | Go to the library", goes("/library", "Library")],
  ],
  { ignore: [] }
);
await state(page, "admin, without being one", () => demoAt(page, "/admin"), [
  [
    "link | Go to Today",
    (el) =>
      react(
        page,
        () => el.click(),
        () =>
          location.pathname === "/today" && !!document.querySelector("main h1")
      ),
  ],
]);

errors.length && console.log("page errors:", [...new Set(errors)].slice(0, 8));
await browser.close();
process.exit(summarize("demo: materials, tests, review, progress") ? 1 : 0);
