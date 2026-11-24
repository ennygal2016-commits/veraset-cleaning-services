/**
 * Message templates: `{{lead.firstName}}`-style placeholders (pure). Unknown placeholders render
 * empty so a half-filled template never shows raw braces to a client.
 */
export function renderTemplate(body: string, vars: Record<string, unknown>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, path: string) => {
    const value = path
      .split(".")
      .reduce<unknown>(
        (o, k) => (o && typeof o === "object" ? (o as Record<string, unknown>)[k] : undefined),
        vars,
      );
    return value === undefined || value === null ? "" : String(value);
  });
}

/** Placeholders a template uses (for the composer's "fills in" hint). */
export const placeholdersIn = (body: string) => [
  ...new Set([...body.matchAll(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g)].map((m) => m[1]!)),
];
