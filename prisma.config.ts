import { defineConfig } from "prisma/config";

// Prisma skips its own .env loading when a config file exists; load it here (if present).
try {
  process.loadEnvFile(".env");
} catch {
  // No .env (CI, production) — rely on real environment variables.
}

export default defineConfig({
  schema: "prisma/schema",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
});
