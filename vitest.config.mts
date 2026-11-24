import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [react()],
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["src/**/*.int.test.ts", "node_modules/**"],
    setupFiles: ["./src/test/setup.ts"],
    env: { SKIP_ENV_VALIDATION: "1" },
    coverage: { provider: "v8", include: ["src/server/**", "src/lib/**"] },
  },
  resolve: {
    tsconfigPaths: true,
    alias: {
      "server-only": fileURLToPath(new URL("./src/test/server-only-stub.ts", import.meta.url)),
    },
  },
});
