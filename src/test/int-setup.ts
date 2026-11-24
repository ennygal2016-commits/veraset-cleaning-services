// Integration tests talk to the real local database: load DATABASE_URL etc. from .env.
try {
  process.loadEnvFile(".env");
} catch {
  /* CI provides env directly */
}
process.env.EMAIL_PROVIDER ??= "console";
