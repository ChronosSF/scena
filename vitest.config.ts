import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["packages/*/test/**/*.test.ts", "apps/*/test/**/*.test.ts"],
    environment: "node",
    // On Windows a third as many test files at once as there are processors, as the browser checks run
    // (tools/side-by-side.ts, AT_ONCE): at Vitest's own number, one less than the processors, a test there
    // took up to seven times as long as alone, and some ran out of their five seconds; at a third the whole
    // run takes no longer. Elsewhere, CI included, Vitest's own number.
    ...(process.platform === "win32" && { maxWorkers: Math.max(1, Math.floor(availableParallelism() / 3)) }),
  },
});
