import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Every route in api/ is served by the dev server as well (vite.config.js,
 * lumi-dev-api). Vercel serves each file on its own; the dev server only the
 * ones on its list. api/support.ts was left off it, and a message sent from
 * Help in development never reached the support inbox (the browser tests
 * answer /api themselves, so they could not see it).
 */
describe("the dev server's API routes", () => {
  it("serves every route in api/", () => {
    const root = path.join(__dirname, "..");
    const routes = readdirSync(path.join(root, "api"))
      .filter((f) => f.endsWith(".ts") && !f.startsWith("_"))
      .map((f) => f.replace(/\.ts$/, ""))
      .sort();
    const config = readFileSync(path.join(root, "vite.config.js"), "utf8");
    const listed = /\^\\\/api\\\/\(([a-z|]+)\)/.exec(config)?.[1]?.split("|");
    expect(listed?.sort()).toEqual(routes);
  });
});
