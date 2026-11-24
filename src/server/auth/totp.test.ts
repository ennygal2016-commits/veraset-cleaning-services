import { describe, expect, it } from "vitest";

import {
  consumeBackupCode,
  currentTotp,
  formatSecret,
  generateBackupCodes,
  hashBackupCode,
  isBackupCodeShape,
  newTotpSecret,
  totpQrDataUrl,
  totpUri,
  verifyTotp,
} from "./totp";

const T = Date.UTC(2026, 10, 11, 15, 0, 10); // fixed clock, 10 s into a 30 s window

describe("TOTP", () => {
  const secret = newTotpSecret();

  it("generates base32 secrets of at least 160 bits", () => {
    expect(secret).toMatch(/^[A-Z2-7]{32,}$/);
  });

  it("builds an otpauth URI with issuer and account", () => {
    const uri = totpUri(secret, "owner@brightnest.test");
    expect(uri).toMatch(/^otpauth:\/\/totp\//);
    expect(uri).toContain("issuer=Brightnest");
    expect(decodeURIComponent(uri)).toContain("owner@brightnest.test");
  });

  it("renders a PNG QR code", async () => {
    expect(await totpQrDataUrl(totpUri(secret, "a@b.test"))).toMatch(/^data:image\/png;base64,/);
  });

  it("accepts the current code (with spaces) and returns its time step", async () => {
    const code = await currentTotp(secret, T);
    const result = await verifyTotp(secret, `${code.slice(0, 3)} ${code.slice(3)}`, null, T);
    expect(result).toEqual({ valid: true, timeStep: Math.floor(T / 1000 / 30) });
  });

  it("tolerates one step of clock drift but not two", async () => {
    const previous = await currentTotp(secret, T - 30_000);
    const old = await currentTotp(secret, T - 90_000);
    expect((await verifyTotp(secret, previous, null, T)).valid).toBe(true);
    expect((await verifyTotp(secret, old, null, T)).valid).toBe(false);
  });

  it("rejects replay of an already-used code", async () => {
    const code = await currentTotp(secret, T);
    const first = await verifyTotp(secret, code, null, T);
    expect(first.valid).toBe(true);
    const replay = await verifyTotp(secret, code, first.valid ? first.timeStep : null, T + 5_000);
    expect(replay.valid).toBe(false);
  });

  it("rejects malformed and wrong codes", async () => {
    expect((await verifyTotp(secret, "12345", null, T)).valid).toBe(false);
    expect((await verifyTotp(secret, "abcdef", null, T)).valid).toBe(false);
    const code = await currentTotp(secret, T);
    const wrong = String((Number(code) + 1) % 1_000_000).padStart(6, "0");
    expect((await verifyTotp(secret, wrong, null, T)).valid).toBe(false);
  });

  it("formats secrets in groups of four", () => {
    expect(formatSecret("ABCDEFGHIJKL")).toBe("ABCD EFGH IJKL");
  });
});

describe("backup codes", () => {
  it("generates 10 unique, readable codes", () => {
    const codes = generateBackupCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) expect(c).toMatch(/^[a-hj-km-np-z2-9]{4}-[a-hj-km-np-z2-9]{4}$/);
  });

  it("consumes a code exactly once, ignoring case and separators", () => {
    const codes = generateBackupCodes(3);
    const stored = codes.map(hashBackupCode);
    const remaining = consumeBackupCode(stored, codes[1]!.toUpperCase().replace("-", " "));
    expect(remaining).toHaveLength(2);
    expect(consumeBackupCode(remaining!, codes[1]!)).toBeNull();
    expect(consumeBackupCode(stored, "zzzz-zzzz")).toBeNull();
  });

  it("tells backup codes from TOTP codes", () => {
    expect(isBackupCodeShape("k7m4-x9qp")).toBe(true);
    expect(isBackupCodeShape("123456")).toBe(false);
  });
});
