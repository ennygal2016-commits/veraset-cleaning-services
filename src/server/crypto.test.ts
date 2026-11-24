import { randomBytes } from "node:crypto";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  createFieldCipher,
  decrypt,
  decryptOptional,
  DecryptionError,
  encrypt,
  encryptOptional,
  mask,
} from "./crypto";

const key = randomBytes(32).toString("base64");
const cipher = createFieldCipher(key);

describe("createFieldCipher", () => {
  it("round-trips UTF-8 text", () => {
    for (const value of ["1234#", "Lockbox 4471 — side gate", "é ü 中文 🔑", ""]) {
      expect(cipher.decrypt(cipher.encrypt(value))).toBe(value);
    }
  });

  it("uses the v1 format and never contains the plaintext", () => {
    const out = cipher.encrypt("046 454 286");
    expect(out).toMatch(/^v1\.[A-Za-z0-9+/]+=*$/);
    expect(out).not.toContain("046");
  });

  it("produces a different ciphertext each time (random IV)", () => {
    expect(cipher.encrypt("same")).not.toBe(cipher.encrypt("same"));
  });

  it("binds the context: decrypting under another context fails", () => {
    const out = cipher.encrypt("9911", "Property.alarmCode");
    expect(cipher.decrypt(out, "Property.alarmCode")).toBe("9911");
    expect(() => cipher.decrypt(out, "Staff.sin")).toThrow(DecryptionError);
    expect(() => cipher.decrypt(out)).toThrow(DecryptionError);
  });

  it("detects tampering", () => {
    const out = cipher.encrypt("Concierge code 5521");
    const raw = Buffer.from(out.slice(3), "base64");
    raw[raw.length - 1] = raw[raw.length - 1]! ^ 0x01;
    expect(() => cipher.decrypt(`v1.${raw.toString("base64")}`)).toThrow(DecryptionError);
  });

  it("fails with the wrong key", () => {
    const other = createFieldCipher(randomBytes(32).toString("base64"));
    expect(() => other.decrypt(cipher.encrypt("secret"))).toThrow(DecryptionError);
  });

  it("rejects unknown formats and truncated payloads", () => {
    expect(() => cipher.decrypt("plain-text")).toThrow(DecryptionError);
    expect(() => cipher.decrypt("v2.AAAA")).toThrow(DecryptionError);
    expect(() => cipher.decrypt("v1.AAAA")).toThrow(DecryptionError);
  });

  it("rejects keys that are not 32 bytes", () => {
    expect(() => createFieldCipher(randomBytes(16).toString("base64"))).toThrow(/32 bytes/);
  });
});

describe("env-keyed helpers", () => {
  const original = process.env.ENCRYPTION_KEY;
  beforeEach(() => {
    process.env.ENCRYPTION_KEY = key;
  });
  afterEach(() => {
    process.env.ENCRYPTION_KEY = original;
  });

  it("encrypt/decrypt use ENCRYPTION_KEY", () => {
    expect(cipher.decrypt(encrypt("123-456-789"))).toBe("123-456-789");
    expect(decrypt(cipher.encrypt("x", "ctx"), "ctx")).toBe("x");
  });

  it("optional helpers pass null and empty values through", () => {
    expect(encryptOptional(null)).toBeNull();
    expect(encryptOptional("")).toBeNull();
    expect(decryptOptional(null)).toBeNull();
    expect(decryptOptional(encryptOptional("7"))).toBe("7");
  });
});

describe("mask", () => {
  it("keeps only the last characters", () => {
    expect(mask("046454286")).toBe("•••••4286");
    expect(mask("12", 4)).toBe("12");
  });
});
