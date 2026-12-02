import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const root = path.dirname(fileURLToPath(import.meta.url));

// Unit tests cover the logic that has no screen: the memory model, the
// request budget, parsing what the model writes, and usage metering. They run
// in plain Node, so none of them may import a module that needs a browser.
export default defineConfig({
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
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
  },
});
