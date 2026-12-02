// Every control on the screens a signed-out visitor can reach.
import {
  BASE,
  ENGINE,
  P,
  open,
  state,
  extra,
  react,
  reactNav,
  must,
  pathOf,
  settle,
  sleep,
  summarize,
  freshStart,
  themeButton,
} from "./lib.js";

const STUB =
  "<!doctype html><title>stub</title><p>Stand-in page for the test.</p>";
/** Anything that would leave the app (Google, the database's sign-in address,
 *  the portfolio) is answered here, so the test contacts nobody. */
async function fence(context) {
  await context.route(
    (url) => !url.href.startsWith(BASE),
    (route) =>
      route.fulfill({ status: 200, contentType: "text/html", body: STUB })
  );
}
async function signedOutAt(page, address, wait = "h1") {
  await freshStart(page);
  await page.goto(BASE + address);
  if (wait) await page.locator(wait).first().waitFor({ timeout: 10000 });
  await settle(page);
}
const goes =
  (address, heading) =>
  (el, { page }) =>
    react(page, () => el.click(), P.page, [address, heading]);
const entersDemo = async (el, { page }) => {
  // A mark left on the page itself. It is gone if the page was loaded
  // afresh, which is how the demo used to start: a blank window, then the
  // app building itself again, where every other press in the app is a move.
  await page.evaluate(() => {
    window.__here = true;
  });
  const ms = await reactNav(
    page,
    () => el.click(),
    async () =>
      pathOf(page) === "/today" &&
      (await page.getByText("You're in the demo").count()) > 0
  );
  must(
    await page.evaluate(() => window.__here === true),
    "starting the demo loaded the page afresh"
  );
  // And it is the sample data, there from the first drawing of Today: no
  // empty Today on the way. (A loading frame before Today is drawn is not
  // an empty Today, and Safari's engine is quick enough to land on one.)
  await page.locator("main h1").first().waitFor({ timeout: 4000 });
  must(
    (await page.locator('main a[href^="/library/"]').count()) === 3,
    "the demo opened without its three classes"
  );
  return ms;
};
const hrefIs = (want) => async (el) => {
  const href = await el.getAttribute("href");
  must(href === want, `href is ${href}`);
};

const { browser, context, page, errors } = await open();
await fence(context);

/* ── The landing page ─────────────────────────────────────────────────── */
const SAMPLE_FRONTS = [
  "What does the sodium-potassium pump move for each ATP?",
  "When is demand called elastic?",
  "What is quicksort's average running time?",
];
const cardFace = () =>
  page.evaluate(() => {
    const c = document.querySelector('main [role="button"]');
    return {
      flipped: c?.querySelector("span")?.getAttribute("aria-hidden") === "true",
      text: c?.innerText ?? "",
    };
  });

await state(
  page,
  "landing",
  () => signedOutAt(page, "/"),
  [
    ["link | Try the demo", entersDemo],
    ["link | Sign in", goes("/login", "Sign in")],
    ["button | Switch to the dark theme", themeButton(page)],
    [
      /^link \| Start free with Google/,
      goes("/login", "Sign in"),
      { each: true },
    ],
    [/^link \| Try the demo first/, entersDemo, { each: true }],
    [
      /^button \| Question: ?/,
      async (el) => {
        const ms = await react(
          page,
          () => el.click(),
          () =>
            document
              .querySelector('main [role="button"] span')
              ?.getAttribute("aria-hidden") === "true" &&
            document.body.innerText.includes("Got it")
        );
        must((await cardFace()).flipped, "the card did not turn over");
        await el.click();
        await sleep(250);
        must(
          !(await cardFace()).flipped,
          "a second press did not turn it back"
        );
        return ms;
      },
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
            ["Forgot", "Hard", "Got it"].every((t) =>
              [...document.querySelectorAll("button")].some(
                (b) => b.textContent.trim() === t
              )
            )
        ),
    ],
    [
      "link | Phanidhar Akula",
      async (el) => {
        must(
          (await el.getAttribute("href")) === "https://phanidhar.dev",
          "wrong address"
        );
        must(
          (await el.getAttribute("target")) === "_blank" &&
            /noopener/.test((await el.getAttribute("rel")) ?? ""),
          "does not open safely in a new tab"
        );
        const [popup] = await Promise.all([
          context.waitForEvent("page", { timeout: 5000 }),
          el.click(),
        ]);
        await popup.waitForLoadState("domcontentloaded").catch(() => {});
        must(
          /^https:\/\/phanidhar\.dev\/?$/.test(popup.url()),
          `the new tab went to ${popup.url()}`
        );
        must(pathOf(page) === "/", "the landing page itself moved");
        await popup.close();
      },
    ],
    ["link | Privacy", goes("/privacy", "Privacy Policy")],
    ["link | Terms", goes("/terms", "Terms of Service")],
    ["link | Contact", hrefIs("mailto:support@studywithlumi.com")],
  ],
  { ignore: [] }
);

await extra(
  "landing",
  "the sample card turns with Enter and with Space",
  async () => {
    await signedOutAt(page, "/");
    await page.locator('main [role="button"]').focus();
    const ms = await react(
      page,
      () => page.keyboard.press("Enter"),
      () =>
        document
          .querySelector('main [role="button"] span')
          ?.getAttribute("aria-hidden") === "true"
    );
    await page.locator('main [role="button"]').focus();
    const before = await page.evaluate(() => Math.round(window.scrollY));
    await page.keyboard.press("Space");
    await sleep(250);
    must(!(await cardFace()).flipped, "Space did not turn it back");
    must(
      (await page.evaluate(() => Math.round(window.scrollY))) === before,
      "Space scrolled the page as well"
    );
    return ms;
  }
);

const AFTER = {
  Forgot: "No problem. Lumi shows it again in a minute.",
  Hard: "Lumi brings it back tomorrow.",
  "Got it": "Lumi brings it back in 3 days, then 9, then about a month.",
};
await state(
  page,
  "landing: sample card turned over",
  async () => {
    await signedOutAt(page, "/");
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.getByRole("button", { name: "Got it" }).waitFor();
    await sleep(350);
  },
  ["Forgot", "Hard", "Got it"].map((label) => [
    `button | ${label}`,
    async (el) => {
      const ms = await react(
        page,
        () => el.click(),
        ([note, next]) =>
          document.body.innerText.includes(note) &&
          document
            .querySelector('main [role="button"]')
            ?.innerText.includes(next) &&
          [...document.querySelectorAll("button")].some(
            (b) => b.textContent.trim() === "Show answer"
          ),
        [AFTER[label], SAMPLE_FRONTS[1]]
      );
      await sleep(300);
      must(
        !(await cardFace()).flipped,
        "the next card arrived already turned over"
      );
      return ms;
    },
  ]),
  {
    ignore: [
      /^link \| /,
      /^button \| Question: ?/,
      /^button \| Switch to the (light|dark) theme$/,
    ],
  }
);

await extra("landing", "the three sample cards come round again", async () => {
  await signedOutAt(page, "/");
  const seen = [];
  for (let i = 0; i < 4; i++) {
    const text = (await cardFace()).text;
    seen.push(SAMPLE_FRONTS.findIndex((f) => text.includes(f)));
    await page.getByRole("button", { name: "Show answer" }).click();
    await page.getByRole("button", { name: "Got it" }).click();
    await sleep(350);
  }
  must(seen.join() === "0,1,2,0", `order was ${seen.join()}`);
});

/* ── Sign in ──────────────────────────────────────────────────────────── */
await state(
  page,
  "sign in",
  () => signedOutAt(page, "/login"),
  [
    ["link | Lumi AI, home", goes("/", "Study what you're")],
    ["button | Switch to the dark theme", themeButton(page)],
    [
      "button | Continue with Google",
      async (el) => {
        const ms = await reactNav(
          page,
          () => el.click(),
          async () => /\/auth\/v1\/authorize/.test(page.url())
        );
        const url = new URL(page.url());
        must(
          url.searchParams.get("provider") === "google",
          `provider is ${url.searchParams.get("provider")}`
        );
        must(
          url.searchParams.get("redirect_to") === `${BASE}/auth/callback`,
          `it would come back to ${url.searchParams.get("redirect_to")}`
        );
        // Under the runner the app is built against a made-up database, and
        // this is where that shows: the sign-in goes there, not anywhere real.
        const made = process.env.E2E_SUPABASE_URL;
        must(
          !made || url.origin === new URL(made).origin,
          `the sign-in went to ${url.origin}, not the made-up database`
        );
        return ms;
      },
    ],
    ["link | Look around the demo instead", entersDemo],
    [
      "link | Privacy",
      async (el) => {
        const ms = await react(page, () => el.click(), P.page, [
          "/privacy",
          "Privacy Policy",
        ]);
        must(
          (await page.getByRole("link", { name: "Sign in" }).count()) === 1,
          "the way back does not say Sign in"
        );
        return ms;
      },
    ],
    [
      "link | Terms",
      async (el) => {
        const ms = await react(page, () => el.click(), P.page, [
          "/terms",
          "Terms of Service",
        ]);
        must(
          (await page.getByRole("link", { name: "Sign in" }).count()) === 1,
          "the way back does not say Sign in"
        );
        return ms;
      },
    ],
  ],
  { ignore: [] }
);

await extra(
  "sign in",
  "a page that asked for sign-in is remembered for afterwards",
  async () => {
    await signedOutAt(page, "/library/abc?tab=tests");
    must(pathOf(page) === "/login", `landed on ${pathOf(page)}`);
    must(
      (await page.evaluate(() => sessionStorage.getItem("lumi:return-to"))) ===
        "/library/abc?tab=tests",
      "the place to return to was not kept"
    );
  }
);

/* ── Privacy and Terms ────────────────────────────────────────────────── */
for (const [name, address, heading] of [
  ["privacy", "/privacy", "Privacy Policy"],
  ["terms", "/terms", "Terms of Service"],
]) {
  await state(
    page,
    `${name} (opened directly)`,
    () => signedOutAt(page, address),
    [
      ["link | Lumi AI, home", goes("/", "Study what you're")],
      ["link | Home", goes("/", "Study what you're")],
      [
        /^link \| support@studywithlumi\.com/,
        hrefIs("mailto:support@studywithlumi.com"),
        { each: true },
      ],
      ...(name === "terms"
        ? [["link | Privacy Policy", goes("/privacy", "Privacy Policy")]]
        : []),
    ],
    { ignore: [] }
  );
  await state(
    page,
    `${name} (opened from sign in)`,
    async () => {
      await signedOutAt(page, "/login");
      await page
        .getByRole("link", { name: name === "privacy" ? "Privacy" : "Terms" })
        .click();
      await page.getByRole("heading", { name: heading }).waitFor();
      await settle(page);
    },
    [["link | Sign in", goes("/login", "Sign in")]],
    {
      ignore: [
        /^link \| Lumi AI, home$/,
        /^link \| support@/,
        /^link \| Privacy Policy$/,
      ],
    }
  );
  await extra(
    `${name} (opened from sign in)`,
    "after a refresh the way back still says Sign in, and the page starts at the top",
    async () => {
      await signedOutAt(page, "/login");
      await page
        .getByRole("link", { name: name === "privacy" ? "Privacy" : "Terms" })
        .click();
      await page.getByRole("heading", { name: heading }).waitFor();
      await page.evaluate(() => window.scrollTo(0, 900));
      await sleep(150);
      await page.reload();
      await page.getByRole("heading", { name: heading }).waitFor();
      await sleep(400);
      must(
        (await page.getByRole("link", { name: "Sign in" }).count()) === 1,
        "the way back changed"
      );
      must(
        (await page.evaluate(() => Math.round(window.scrollY))) === 0,
        "it did not start at the top"
      );
    }
  );
}

/* ── No such page, and a sign-in that did not finish ──────────────────── */
await state(
  page,
  "no such page (signed out)",
  () => signedOutAt(page, "/nothing/here"),
  [
    ["link | Lumi AI, home", goes("/", "Study what you're")],
    ["link | Go to the home page", goes("/", "Study what you're")],
  ],
  { ignore: [] }
);

await extra(
  "sign in",
  "the addresses people guess at for it lead to it, with no other page first",
  async () => {
    for (const address of [
      "/signin",
      "/sign-in",
      "/log-in",
      "/signup",
      "/sign-up",
      "/register",
    ]) {
      await signedOutAt(page, address);
      const heading = (await page.locator("h1").first().innerText()).trim();
      must(
        pathOf(page) === "/login" && heading === "Sign in",
        `${address} opened ${pathOf(page)}: "${heading}"`
      );
    }
  }
);

await state(
  page,
  "sign-in did not finish",
  () => signedOutAt(page, "/auth/callback?error=access_denied"),
  [["link | Back to sign in", goes("/login", "Sign in")]],
  { ignore: [] }
);

await browser.close();

/* ── Sign in, inside another app's browser ────────────────────────────── */
const IOS_IN_APP =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 390.0.0.28.85 (iPhone15,2; iOS 18_5; en_US; en; scale=3.00; 1179x2556)";
{
  const w = await open({ ua: IOS_IN_APP });
  await fence(w.context);
  await state(
    w.page,
    "sign in, inside Instagram's browser (iPhone)",
    () => signedOutAt(w.page, "/login"),
    [
      [
        "link | Lumi AI, home",
        (el) =>
          react(w.page, () => el.click(), P.page, ["/", "Study what you're"]),
      ],
      [
        "button | Copy the link",
        async (el) => {
          const ms = await react(
            w.page,
            () => el.click(),
            () =>
              [...document.querySelectorAll("button")].some(
                (b) => b.textContent.trim() === "Link copied"
              )
          );
          const copied = await w.page.evaluate(
            () => window.__copied.at(-1)?.["text/plain"]
          );
          must(copied === `${BASE}/login`, `copied "${copied}"`);
          await sleep(2300);
          must(
            (await w.page
              .getByRole("button", { name: "Copy the link" })
              .count()) === 1,
            "the button never went back to Copy the link"
          );
          return ms;
        },
      ],
      [
        "link | Or look around the demo here",
        (el) =>
          reactNav(
            w.page,
            () => el.click(),
            async () =>
              pathOf(w.page) === "/today" &&
              (await w.page.getByText("You're in the demo").count()) > 0
          ),
      ],
    ],
    { ignore: [] }
  );
  await extra(
    "sign in, inside Instagram's browser (iPhone)",
    "the screen says how to get out, and names the app",
    async () => {
      await signedOutAt(w.page, "/login");
      const text = await w.page.locator("main").innerText();
      must(
        /Instagram's built-in browser/.test(text) &&
          /Open in Safari/.test(text),
        text.slice(0, 160)
      );
      must(
        (await w.page.getByRole("button", { name: /Google/ }).count()) === 0,
        "the Google button is still offered"
      );
    }
  );
  w.errors.length && console.log("page errors:", w.errors.slice(0, 5));
  await w.browser.close();
}

// An Android in-app browser is always Chrome's engine, so this part is for Chrome only.
if (ENGINE === "chrome") {
  const ANDROID_IN_APP =
    "Mozilla/5.0 (Linux; Android 15; Pixel 8 Build/AP3A.241105.007; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.135 Mobile Safari/537.36 Instagram 390.0.0.28.85 Android";
  const w = await open({ ua: ANDROID_IN_APP });
  await fence(w.context);
  // Note where the page is sent, and stop it going (there is no Chrome to hand over to here).
  await w.context.addInitScript(() => {
    window.__sent = [];
    window.navigation?.addEventListener("navigate", (e) => {
      if (!e.destination.url.startsWith("http")) {
        window.__sent.push(e.destination.url);
        e.preventDefault();
      }
    });
  });
  await state(
    w.page,
    "sign in, inside Instagram's browser (Android)",
    () => signedOutAt(w.page, "/login"),
    [
      [
        "button | Open in Chrome",
        async (el) => {
          await el.click();
          await sleep(300);
          const sent = await w.page.evaluate(() => window.__sent);
          const host = new URL(BASE).host;
          must(
            sent.length === 1 &&
              sent[0] ===
                `intent://${host}/login#Intent;scheme=https;package=com.android.chrome;end`,
            `sent to ${JSON.stringify(sent)}`
          );
        },
      ],
      [
        "button | Copy the link",
        async (el) => {
          const ms = await react(
            w.page,
            () => el.click(),
            () =>
              [...document.querySelectorAll("button")].some(
                (b) => b.textContent.trim() === "Link copied"
              )
          );
          must(
            (await w.page.evaluate(
              () => window.__copied.at(-1)?.["text/plain"]
            )) === `${BASE}/login`,
            "copied the wrong thing"
          );
          return ms;
        },
      ],
      [
        "link | Or look around the demo here",
        (el) =>
          reactNav(
            w.page,
            () => el.click(),
            async () =>
              pathOf(w.page) === "/today" &&
              (await w.page.getByText("You're in the demo").count()) > 0
          ),
      ],
    ],
    { ignore: [/^link \| Lumi AI, home$/] }
  );
  await w.browser.close();
}

errors.length && console.log("page errors:", [...new Set(errors)].slice(0, 8));
process.exit(summarize("signed-out screens") ? 1 : 0);
