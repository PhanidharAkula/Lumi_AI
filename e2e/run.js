/**
 * The control tests: every button, link, field, switch and menu on every
 * screen, pressed in a real browser, with a check that the right thing
 * happened and a note of how long the screen took to answer.
 *
 *   npm run e2e                        everything, four ways
 *   npm run e2e -- --engine webkit     Safari's engine only (or chrome)
 *   npm run e2e -- --size phone        phone size only (or desktop)
 *   npm run e2e -- --only demo-ask     one file (comma-separated for more)
 *   npm run e2e -- --serial            one browser at a time
 *
 * This builds a copy of the app that points at a made-up database, serves
 * it, and runs each file in Chrome and in WebKit (Safari's engine), at
 * desktop and at phone size. Nothing real is contacted: the signed-out and
 * demo screens need no server, and for the screens that need an account the
 * tests play the database, the file storage and the app's own API themselves
 * (mock.js). The AI key is blanked for the run, so it cannot spend anything.
 *
 * It needs Chrome on this machine, and WebKit once:
 *   npx playwright-core install webkit
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import playwright from "playwright-core";
import { build, createServer, preview } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, "..");
const results = path.join(here, ".results");

/** In the order they are run. The last one also needs the dev server, where
 *  one screen's code can be swapped for a broken one. */
const FILES = [
  "signed-out",
  "demo-library",
  "demo-study",
  "demo-ask",
  "signed-in",
  "when-things-break",
];
const NEEDS_DEV = "when-things-break";
/** No such project. Every request to it is answered by the tests. */
const DATABASE = "https://lumi-control-tests.supabase.co";

/* ── What was asked for ──────────────────────────────────────────────── */

const args = process.argv.slice(2);
function chosen(name, all) {
  const at = args.indexOf(`--${name}`);
  if (at === -1 || args[at + 1] === "all") return all;
  const wanted = (args[at + 1] ?? "").split(",").filter(Boolean);
  const unknown = wanted.filter((w) => !all.includes(w));
  if (wanted.length === 0 || unknown.length) {
    console.error(
      `--${name} takes ${all.join(", ")}${unknown.length ? ` (not ${unknown.join(", ")})` : ""}`
    );
    process.exit(2);
  }
  return wanted;
}
const engines = chosen("engine", ["chrome", "webkit"]);
const sizes = chosen("size", ["desktop", "phone"]);
const files = chosen("only", FILES);
const serial = args.includes("--serial");

/* ── The browsers have to be there before anything is built ──────────── */

for (const engine of engines) {
  try {
    const browser =
      engine === "webkit"
        ? await playwright.webkit.launch()
        : await playwright.chromium
            .launch({ channel: "chrome" })
            .catch(() => playwright.chromium.launch());
    await browser.close();
  } catch {
    console.error(
      engine === "webkit"
        ? "WebKit is not installed. Run: npx playwright-core install webkit"
        : "Chrome was not found. Install Chrome, or run: npx playwright-core install chromium"
    );
    process.exit(2);
  }
}

/* ── A copy of the app that cannot reach anything real ───────────────── */

// Set before Vite reads its settings: what is already in the environment
// wins over the .env file.
process.env.VITE_SUPABASE_URL = DATABASE;
process.env.VITE_SUPABASE_ANON_KEY = "made-up-key-for-the-control-tests";
process.env.LUMI_API_KEY = "";

const scratch = fs.mkdtempSync(path.join(os.tmpdir(), "lumi-e2e-"));
const built = path.join(scratch, "app");
const portOf = (server) => server.httpServer.address().port;

console.log("Building the app for the tests");
await build({
  root,
  logLevel: "error",
  build: { outDir: built, emptyOutDir: true },
});
const served = await preview({
  root,
  logLevel: "error",
  build: { outDir: built },
  preview: { port: 4175, strictPort: false },
});
const base = `http://localhost:${portOf(served)}`;

let dev = null;
if (files.includes(NEEDS_DEV)) {
  dev = await createServer({
    root,
    logLevel: "error",
    // Its own cache, so a dev server already running is left alone.
    cacheDir: path.join(scratch, "vite"),
    server: { port: 5273, strictPort: false },
  });
  await dev.listen();
}
const devUrl = dev ? `http://localhost:${portOf(dev)}` : "";

/* ── Running them ────────────────────────────────────────────────────── */

fs.rmSync(results, { recursive: true, force: true });
fs.mkdirSync(results, { recursive: true });

const children = new Set();
const outcomes = [];

function run(file, engine, size) {
  const log = path.join(results, `${engine}-${size}-${file}.log`);
  return new Promise((resolve) => {
    const out = fs.openSync(log, "w");
    const child = spawn(process.execPath, [path.join(here, `${file}.js`)], {
      cwd: root,
      stdio: ["ignore", out, out],
      env: {
        ...process.env,
        BASE: base,
        DEV: devUrl,
        ENGINE: engine,
        PHONE: size === "phone" ? "1" : "",
        E2E_SUPABASE_URL: DATABASE,
      },
    });
    children.add(child);
    child.on("close", (code) => {
      children.delete(child);
      fs.closeSync(out);
      const lines = fs.readFileSync(log, "utf8").split("\n");
      const outcome = {
        file,
        engine,
        size,
        log,
        passed: lines.filter((l) => l.startsWith("ok ")).length,
        failed: lines.filter((l) => l.startsWith("FAIL")),
        // A file that stopped before its summary did not finish.
        crashed: code !== 0 && !lines.some((l) => l.startsWith("===")),
      };
      outcomes.push(outcome);
      const bad = outcome.failed.length + (outcome.crashed ? 1 : 0);
      console.log(
        `${bad ? "FAIL" : "ok  "} ${engine} ${size}  ${file}  ${outcome.passed} passed${bad ? `, ${outcome.failed.length} failed${outcome.crashed ? ", stopped early" : ""}` : ""}`
      );
      resolve();
    });
  });
}

async function shutDown() {
  for (const child of children) child.kill();
  await served.close?.();
  await dev?.close();
  fs.rmSync(scratch, { recursive: true, force: true });
}
process.on("SIGINT", () => void shutDown().then(() => process.exit(130)));

const combos = engines.flatMap((engine) => sizes.map((size) => [engine, size]));
console.log(
  `Running ${files.length} ${files.length === 1 ? "file" : "files"} in ${combos.map((c) => c.join(" ")).join(", ")}`
);
const oneWay = async ([engine, size]) => {
  for (const file of files) await run(file, engine, size);
};
if (serial) for (const combo of combos) await oneWay(combo);
else await Promise.all(combos.map(oneWay));

await shutDown();

/* ── What happened ───────────────────────────────────────────────────── */

const passed = outcomes.reduce((sum, o) => sum + o.passed, 0);
const failures = outcomes.filter((o) => o.failed.length || o.crashed);
console.log(
  `\n${passed} checks passed, ${outcomes.reduce((sum, o) => sum + o.failed.length, 0)} failed`
);
for (const o of failures) {
  console.log(`\n${o.engine} ${o.size}, ${o.file} (${o.log})`);
  if (o.crashed) console.log("  stopped before it finished: see the log");
  for (const line of o.failed) console.log(`  ${line}`);
}
process.exit(failures.length ? 1 : 0);
