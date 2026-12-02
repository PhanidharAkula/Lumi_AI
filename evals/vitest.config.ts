import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// The evals run the app's own AI code against the real model, so they need
// the API key from .env and they cost money. They are kept out of `npm test`
// (which touches no network) and run with `npm run eval`.
const env = loadEnv("", root, "");

export default defineConfig({
  root,
  resolve: {
    alias: {
      "@": path.resolve(root, "src"),
      "@app": path.resolve(root, "src/app"),
      "@features": path.resolve(root, "src/features"),
      "@shared": path.resolve(root, "src/shared"),
      "@ui": path.resolve(root, "src/ui"),
      "@data": path.resolve(root, "src/data"),
    },
  },
  test: {
    environment: "node",
    include: ["evals/**/*.eval.ts"],
    testTimeout: 600_000,
    hookTimeout: 600_000,
    fileParallelism: false,
    env: {
      LUMI_API_KEY: process.env.LUMI_API_KEY || env.LUMI_API_KEY || "",
      // The models come from api/_models.ts. A run can replace the model for
      // every call with EVAL_MODEL (see evals/lib/bench.ts).
    },
  },
});
