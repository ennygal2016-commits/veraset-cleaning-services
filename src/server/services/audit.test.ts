import { describe, expect, it, vi } from "vitest";

import { logAudit, redact } from "./audit";

describe("redact", () => {
  it("removes secrets at any depth and keeps everything else", () => {
    const out = redact({
      email: "owner@brightnest.test",
      passwordHash: "$argon2id$…",
      twoFactorSecretEnc: "v1.abc",
      twoFactorBackupCodes: ["a", "b"],
      property: { line1: "24 Logan Ave", accessCodeEnc: "v1.xyz" },
      sessionToken: "tok",
      updatedAt: new Date("2026-11-11T15:00:00Z"),
      count: 3,
      nothing: null,
    });
    expect(out).toEqual({
      email: "owner@brightnest.test",
      passwordHash: "[redacted]",
      twoFactorSecretEnc: "[redacted]",
      twoFactorBackupCodes: "[redacted]",
      property: { line1: "24 Logan Ave", accessCodeEnc: "[redacted]" },
      sessionToken: "[redacted]",
      updatedAt: "2026-11-11T15:00:00.000Z",
      count: 3,
      nothing: null,
    });
  });

  it("leaves a null secret as null (shows it was empty, not hidden)", () => {
    expect(redact({ accessCodeEnc: null })).toEqual({ accessCodeEnc: null });
  });
});

describe("logAudit", () => {
  it("writes actor, action, entity, redacted snapshots and request info", async () => {
    const create = vi.fn().mockResolvedValue({});
    await logAudit(
      {
        actor: { id: "u1" },
        action: "UPDATE",
        entity: "Staff",
        entityId: "s1",
        before: { phone: "1", sinEnc: "v1.a" },
        after: { phone: "2", sinEnc: "v1.b" },
        ip: "10.0.0.1",
        userAgent: "test",
      },
      { auditLog: { create } } as never,
    );
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        actorId: "u1",
        actorType: "USER",
        action: "UPDATE",
        entityType: "Staff",
        entityId: "s1",
        before: { phone: "1", sinEnc: "[redacted]" },
        after: { phone: "2", sinEnc: "[redacted]" },
        ipAddress: "10.0.0.1",
      }),
    });
  });

  it("records system actors and anonymous visitors", async () => {
    const create = vi.fn().mockResolvedValue({});
    await logAudit({ actor: "system", action: "CREATE", entity: "Seed" }, {
      auditLog: { create },
    } as never);
    await logAudit(
      { actor: null, action: "LOGIN_FAILED", entity: "User", reason: "unknown email" },
      { auditLog: { create } } as never,
    );
    expect(create.mock.calls[0]![0].data).toMatchObject({ actorType: "SYSTEM", actorId: null });
    expect(create.mock.calls[1]![0].data).toMatchObject({
      actorType: "USER",
      actorId: null,
      reason: "unknown email",
    });
  });

  it("never throws when the write fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const create = vi.fn().mockRejectedValue(new Error("db down"));
    await expect(
      logAudit({ actor: null, action: "LOGIN", entity: "User" }, { auditLog: { create } } as never),
    ).resolves.toBeUndefined();
    spy.mockRestore();
  });
});
