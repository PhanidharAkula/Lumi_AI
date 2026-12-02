// The screens shown when something breaks, and their buttons: a screen that
// fails to draw, a screen whose code cannot be fetched (an update, or no
// connection). The first needs the dev server, where one screen's code can be
// swapped for a broken one; the others run on the built app.
import {
  P,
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
  summarize,
} from "./lib.js";
const DEV = process.env.DEV || "http://localhost:5173";
const BUILT = process.env.BASE || "http://localhost:4175";
const BROKEN = (name) =>
  `export default function ${name}() { throw new Error("made to fail by the test"); }`;

/* ── A screen that fails to draw (dev server) ─────────────────────────── */
{
  const { browser, context, page } = await open();
  const demoAt = async (address) => {
    if (!page.url().startsWith(DEV)) await page.goto(DEV + "/privacy");
    await page.evaluate(() => {
      window.name = "__fresh:demo";
    });
    await page.goto(DEV + address);
    await page.locator("h1").first().waitFor({ timeout: 15000 });
    await settle(page);
  };
  let breakProgress = true;
  await context.route("**/src/features/progress/Progress.tsx*", (route) =>
    breakProgress
      ? route.fulfill({
          status: 200,
          contentType: "application/javascript",
          body: BROKEN("Progress"),
        })
      : route.continue()
  );
  const brokenPage = async () => {
    breakProgress = true;
    await demoAt("/progress");
    must(
      (await h1(page)) === "This screen hit a problem",
      `the page says "${await h1(page)}"`
    );
  };
  await state(
    page,
    "a screen that failed to draw (inside the app)",
    brokenPage,
    [
      [
        "button | Reload",
        async (el) => {
          must(
            /Reloading usually fixes it\. Your cards and progress are safe\./.test(
              await page.locator("main").innerText()
            ),
            "it does not say what to do"
          );
          breakProgress = false;
          return reactNav(
            page,
            () => el.click(),
            async () => (await h1(page)) === "Progress"
          );
        },
      ],
    ]
  );
  await extra(
    "a screen that failed to draw (inside the app)",
    "the rest of the app still works around it",
    async () => {
      await brokenPage();
      must(
        (await page
          .getByRole("button", { name: "Go to the start" })
          .count()) === 0,
        "it offers to leave when the navigation is right there"
      );
      const ms = await react(
        page,
        () =>
          page
            .getByRole("navigation", { name: "Main" })
            .getByRole("link", { name: "Library" })
            .first()
            .click(),
        P.page,
        ["/library", "Library"]
      );
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Progress" })
        .first()
        .click();
      await sleep(500);
      must(
        (await h1(page)) === "This screen hit a problem",
        "going back to the broken screen did not show the message again"
      );
      return ms;
    }
  );

  let breakMissing = true;
  await context.route("**/src/features/marketing/NotFound.tsx*", (route) =>
    breakMissing
      ? route.fulfill({
          status: 200,
          contentType: "application/javascript",
          body: BROKEN("NotFound"),
        })
      : route.continue()
  );
  const brokenWhole = async () => {
    breakMissing = true;
    if (!page.url().startsWith(DEV)) await page.goto(DEV + "/privacy");
    await page.evaluate(() => {
      window.name = "__fresh";
    });
    await page.goto(DEV + "/nothing/here");
    await page.locator("h1").first().waitFor({ timeout: 15000 });
    await settle(page);
    must(
      (await h1(page)) === "This screen hit a problem",
      `the page says "${await h1(page)}"`
    );
  };
  await state(
    page,
    "a screen that failed to draw (the whole page)",
    brokenWhole,
    [
      [
        "button | Reload",
        async (el) => {
          breakMissing = false;
          return reactNav(
            page,
            () => el.click(),
            async () => (await h1(page)) === "There's no page here"
          );
        },
      ],
      [
        "button | Go to the start",
        (el) =>
          reactNav(
            page,
            () => el.click(),
            async () =>
              pathOf(page) === "/" && /Study what you're/.test(await h1(page))
          ),
      ],
    ],
    { ignore: [] }
  );
  await browser.close();
}

/* ── A screen whose code cannot be fetched (built app) ────────────────── */
// Each case gets a browser of its own: once a screen's code has been fetched,
// Safari's engine keeps it, and a later "it cannot be fetched" would not hold.
async function builtCase(run) {
  const { browser, context, page } = await open();
  const demoAt = async (address) => {
    if (!page.url().startsWith(BUILT)) await page.goto(BUILT + "/privacy");
    await page.evaluate(() => {
      window.name = "__fresh:demo";
    });
    await page.goto(BUILT + address);
    await page.locator("h1").first().waitFor({ timeout: 15000 });
    await settle(page);
  };
  const open_ = (label) =>
    page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: label })
      .first()
      .click();
  try {
    await run({ context, page, demoAt, go: open_ });
  } finally {
    await context.setOffline(false).catch(() => {});
    await browser.close();
  }
}

await builtCase(async ({ context, page, demoAt, go }) => {
  let blocked = true;
  await context.route("**/assets/Progress-*.js", (route) =>
    blocked ? route.abort() : route.continue()
  );
  const failed = async () => {
    blocked = true;
    await demoAt("/library");
    await go("Progress");
    await page.waitForFunction(
      () =>
        document.querySelector("h1")?.textContent.trim() ===
        "This screen didn't load",
      null,
      { timeout: 15000 }
    );
    await settle(page);
  };
  await state(page, "a screen whose code could not be fetched", failed, [
    [
      "button | Reload",
      async (el) => {
        must(
          pathOf(page) === "/progress",
          `it is at ${pathOf(page)}, not where the person was going`
        );
        must(
          /Check your connection, then reload\. Your cards and progress are safe\./.test(
            await page.locator("main").innerText()
          ),
          "it does not say what to do"
        );
        blocked = false;
        return reactNav(
          page,
          () => el.click(),
          async () => (await h1(page)) === "Progress"
        );
      },
    ],
  ]);
});
await builtCase(async ({ context, page, demoAt, go }) => {
  await context.route("**/assets/Progress-*.js", (route) => route.abort());
  await extra(
    "a screen whose code could not be fetched",
    "with no newer version out, the app does not reload itself",
    async () => {
      await demoAt("/library");
      let loads = 0;
      page.on("load", () => {
        loads += 1;
      });
      await go("Progress");
      await page.waitForFunction(
        () =>
          document.querySelector("h1")?.textContent.trim() ===
          "This screen didn't load",
        null,
        { timeout: 15000 }
      );
      await sleep(700);
      must(loads === 0, "it reloaded although nothing newer is out");
    }
  );
});
await builtCase(async ({ context, page, demoAt, go }) => {
  let blocked = true;
  let released = true;
  await context.route("**/assets/Progress-*.js", (route) =>
    blocked ? route.abort() : route.continue()
  );
  // The server now hands out a page that names a different main script: a release has happened.
  // (Once the app has asked, the "release" is in place: the screen's code can be fetched again.)
  await context.route(
    (url) => url.pathname === "/",
    (route) => {
      if (!released || route.request().isNavigationRequest())
        return route.continue();
      released = false;
      blocked = false;
      return route.fulfill({
        status: 200,
        contentType: "text/html",
        body: '<!doctype html><script type="module" src="/assets/index-a-later-release.js"></script>',
      });
    }
  );
  await extra(
    "a screen whose code could not be fetched",
    "when a newer version is out, the app reloads itself onto it and carries on to the screen",
    async () => {
      await demoAt("/library");
      let loads = 0;
      page.on("load", () => {
        loads += 1;
      });
      await go("Progress");
      await page.waitForFunction(
        () =>
          location.pathname === "/progress" &&
          document.querySelector("main h1")?.textContent.trim() === "Progress",
        null,
        { timeout: 15000 }
      );
      await sleep(300);
      must(loads === 1, `it reloaded ${loads} times`);
    }
  );
});
await builtCase(async ({ context, page, demoAt }) => {
  // The screen's code never arrives; the person goes somewhere else meanwhile.
  await context.route("**/assets/Settings-*.js", () => {});
  await extra(
    "a screen whose code could not be fetched",
    "leaving while a screen is still loading is not cancelled by a reload",
    async () => {
      await demoAt("/library");
      await page.getByRole("button", { name: "Demo", exact: true }).click();
      await page.getByRole("menuitem", { name: "Settings" }).click();
      await sleep(300);
      await page.goto(BUILT + "/privacy");
      await page
        .getByRole("heading", { name: "Privacy Policy" })
        .waitFor({ timeout: 8000 });
      await sleep(900);
      must(pathOf(page) === "/privacy", `it ended up at ${pathOf(page)}`);
    }
  );
});
await builtCase(async ({ context, page, demoAt, go }) => {
  let blocked = true;
  await context.route("**/assets/Progress-*.js", (route) =>
    blocked ? route.abort() : route.continue()
  );
  const offline = async () => {
    await context.setOffline(false);
    blocked = true;
    await demoAt("/library");
    await context.setOffline(true);
    await go("Progress");
    await page.waitForFunction(
      () =>
        document.querySelector("h1")?.textContent.trim() === "You're offline",
      null,
      { timeout: 15000 }
    );
    await settle(page);
  };
  await state(page, "no connection when a screen was opened", offline, [
    [
      "button | Try again",
      async (el) => {
        must(
          /Reconnect, then try again\. Your cards and progress are safe\./.test(
            await page.locator("main").innerText()
          ),
          "it does not say what to do"
        );
        blocked = false;
        await context.setOffline(false);
        return reactNav(
          page,
          () => el.click(),
          async () => (await h1(page)) === "Progress"
        );
      },
    ],
  ]);
});
/* ── Something outside every screen fails to draw (dev server) ────────── */
{
  const { browser, page } = await open();
  await extra(
    "a failure outside every screen",
    "it leaves a screen to act on, not a blank page",
    async () => {
      // Each screen catches its own failures and leaves the rest of the app
      // standing. What sits outside every screen (who is signed in, the line
      // of messages at the foot of the page, the labels under the pointer)
      // had nothing around it: one mistake there emptied the window, with
      // nothing left to press.
      await page.goto(DEV + "/privacy");
      await page.evaluate(() => {
        window.name = "__fresh:demo";
      });
      await page.goto(DEV + "/today");
      await page.locator("main h1").first().waitFor({ timeout: 15000 });
      await settle(page);
      // The line of messages is handed something that is not text: the
      // kind of mistake one line of code can make.
      await page.evaluate(async () => {
        const messages = await import("/src/ui/Toast.tsx");
        messages.toast({ not: "text" });
      });
      await page
        .getByRole("button", { name: "Reload" })
        .waitFor({ timeout: 5000 });
      must(
        (await h1(page)) === "This screen hit a problem",
        `the page says "${await h1(page)}"`
      );
      // And Reload brings the app back.
      await page.getByRole("button", { name: "Reload" }).click();
      await page.waitForFunction(
        () =>
          location.pathname === "/today" &&
          !!document.querySelector("main h1") &&
          document.querySelector("h1").innerText !==
            "This screen hit a problem",
        null,
        { timeout: 15000 }
      );
    }
  );
  await browser.close();
}
process.exit(summarize("when something breaks") ? 1 : 0);
