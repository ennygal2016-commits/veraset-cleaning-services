import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

/**
 * Integration tests against the local Postgres (pnpm test:int). They create their own rows and
 * clean up after themselves; never point this at production.
 */
export default defineConfig({
  // JSX in services (React email layout, react-pdf documents)
  plugins: [react()],
  test: {
    environment: "node",
    include: ["src/**/*.int.test.ts"],
    setupFiles: ["./src/test/int-setup.ts"],
    env: { SKIP_ENV_VALIDATION: "1" },
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      "server-only": fileURLToPath(new URL("./src/test/server-only-stub.ts", import.meta.url)),
    },
  },
});
