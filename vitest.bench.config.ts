import { defineConfig } from "vitest/config";

// The editor benchmark's validation (npm run bench:editor:validate): runs the
// P1 harness against the slow and fast stub editors in a real browser. Kept
// out of vite.config.ts so the jsdom unit run never needs a browser.
export default defineConfig({
  test: {
    name: "bench-validate",
    environment: "node",
    include: ["bench/editor/validation/**/*.test.ts"],
    testTimeout: 180_000,
    hookTimeout: 60_000,
  },
});
