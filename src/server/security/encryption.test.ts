/**
 * Phase 21: sensitive data stays encrypted at rest, is decrypted only where a reveal is audited,
 * and never reaches client bundles. Static checks over the schema and the source tree.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const ROOT = path.resolve(__dirname, "../../..");
const walk = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const rel = (p: string) => path.relative(ROOT, p).replace(/\\/g, "/");
const SRC = walk(path.join(ROOT, "src")).filter(
  (f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f),
);

describe("encryption at rest", () => {
  const schema = walk(path.join(ROOT, "prisma/schema"))
    .map((f) => readFileSync(f, "utf8"))
    .join("\n");
  const fields = [...schema.matchAll(/^\s+(\w+)\s+(String|Bytes)\??/gm)].map((m) => m[1]!);

  it("every sensitive column is an *Enc (or one-way *Hash) column", () => {
    const sensitive =
      /^(sin|bank(Account|Transit|Institution|Number)?|access(Code|Notes)|alarmCode|twoFactorSecret|accessToken|refreshToken|secret)$/i;
    expect(fields.filter((f) => sensitive.test(f))).toEqual([]);
    for (const f of [
      "sinEnc",
      "bankAccountEnc",
      "accessCodeEnc",
      "alarmCodeEnc",
      "accessNotesEnc",
      "twoFactorSecretEnc",
      "accessTokenEnc",
      "refreshTokenEnc",
      "secretEnc",
    ])
      expect(fields).toContain(f);
  });

  it("decryption only happens in the audited reveal paths and integrations", () => {
    const allowed = [
      "src/server/crypto.ts",
      "src/server/services/auth.ts", // TOTP secret, to verify a code (never returned)
      "src/server/services/accounting/qbo-connection.ts", // QuickBooks OAuth tokens, server-to-server
      "src/server/services/notify/webhooks-out.ts", // signing secret, server-to-server
      "src/server/services/clients/contacts.ts", // revealAccess: property.access.reveal + REVEAL audit
      "src/server/services/staff/profile.ts", // revealSensitive: staff.sensitive.reveal + REVEAL audit
      "src/server/services/staff-app/field.ts", // revealAccessForStaff: job day + REVEAL audit
    ];
    const users = SRC.filter((f) => /\bdecrypt(Optional)?\(/.test(readFileSync(f, "utf8"))).map(
      rel,
    );
    expect(users.sort()).toEqual(allowed.sort());
    for (const f of [
      "src/server/services/clients/contacts.ts",
      "src/server/services/staff/profile.ts",
      "src/server/services/staff-app/field.ts",
    ]) {
      expect(readFileSync(path.join(ROOT, f), "utf8")).toMatch(/action: "REVEAL"/);
    }
  });

  it("decrypted values are never logged", () => {
    for (const f of SRC.filter((f) => /\bdecrypt(Optional)?\(/.test(readFileSync(f, "utf8")))) {
      const lines = readFileSync(f, "utf8").split("\n");
      const bad = lines.filter(
        (l) =>
          /console\.\w+\(/.test(l) &&
          /(plain|decrypt|secret|token|code|sin|bank)/i.test(l.replace(/\.message/g, "")) &&
          !/\(err as Error\)|e\.message|\[redacted\]/.test(l),
      );
      expect({ file: rel(f), bad }).toEqual({ file: rel(f), bad: [] });
    }
  });
});

describe("client bundles", () => {
  const clientFiles = SRC.filter((f) => /^\s*["']use client["']/.test(readFileSync(f, "utf8")));
  it("client components never import server code, env or the cipher", () => {
    const offenders = clientFiles.flatMap((f) => {
      const src = readFileSync(f, "utf8");
      return [
        ...src.matchAll(
          /^import (?!type\b)[^;]*from "(@\/server\/(?!actions\/|auth\/actions)[^"]*|@\/env|node:crypto|@\/server\/crypto)"/gm,
        ),
      ].map((m) => `${rel(f)} → ${m[1]}`);
    });
    expect(offenders).toEqual([]);
  });
  it("src/lib (shared with client code) never imports server code or env", () => {
    const libFiles = SRC.filter((f) => rel(f).startsWith("src/lib/"));
    const offenders = libFiles.flatMap((f) =>
      [
        ...readFileSync(f, "utf8").matchAll(
          /^import (?!type\s)[^;]*from "(@\/server\/[^"]*|@\/env)"/gm,
        ),
      ].map((m) => `${rel(f)} → ${m[1]}`),
    );
    expect(offenders).toEqual([]);
  });
  // crypto.ts itself has no "server-only" marker because the seed and e2e helpers import it under
  // plain tsx; the import rules above keep it out of client bundles, and it needs node:crypto.
  it("services that decrypt are server-only", () => {
    for (const f of [
      "src/server/services/auth.ts",
      "src/server/services/staff/profile.ts",
      "src/server/services/clients/contacts.ts",
    ]) {
      const src = readFileSync(path.join(ROOT, f), "utf8");
      const serverOnly = src.includes('import "server-only"') || /from "@\/server\/db/.test(src);
      expect({ f, serverOnly }).toEqual({ f, serverOnly: true });
    }
  });
});
