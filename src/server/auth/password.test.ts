import { hash } from "@node-rs/argon2";
import { describe, expect, it } from "vitest";

import { hashPassword, needsRehash, verifyPassword } from "./password";

describe("argon2id password hashing", () => {
  it("verifies the right password and rejects the wrong one", async () => {
    const stored = await hashPassword("Brightnest-dev-2026!");
    expect(stored).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
    expect(await verifyPassword("Brightnest-dev-2026!", stored)).toBe(true);
    expect(await verifyPassword("brightnest-dev-2026!", stored)).toBe(false);
  });

  it("salts every hash", async () => {
    expect(await hashPassword("same-password-123")).not.toBe(
      await hashPassword("same-password-123"),
    );
  });

  it("treats Unicode-equivalent input the same (NFKC)", async () => {
    const stored = await hashPassword("Ｃafé-password-1"); // full-width C, composed é
    expect(await verifyPassword("Café-password-1", stored)).toBe(true);
  });

  it("returns false (never throws) for missing or non-argon2 hashes", async () => {
    expect(await verifyPassword("anything-long", null)).toBe(false);
    expect(await verifyPassword("anything-long", "scrypt$32768$8$1$a$b")).toBe(false);
    expect(await verifyPassword("anything-long", "$argon2id$garbage")).toBe(false);
  });

  it("enforces the minimum length", async () => {
    await expect(hashPassword("short")).rejects.toThrow(/at least 10/);
  });

  it("flags weaker parameters for rehash", async () => {
    const weak = await hash("some-password", { memoryCost: 4096, timeCost: 1, parallelism: 1 });
    expect(needsRehash(weak)).toBe(true);
    expect(needsRehash(await hashPassword("some-password"))).toBe(false);
  });
});
