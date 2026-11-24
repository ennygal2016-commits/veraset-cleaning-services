/**
 * Phase 20 against the real database. "Done when": changing the bi-weekly discount in Settings
 * changes the next booking quote, and the change is in the audit log with before/after values.
 * Also: scheduled price changes, settings saves (changed fields only), append-only audit rows,
 * owner lock-out guards, custom roles, invites, and zone deactivation. Seed data is restored.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { pct } from "@/lib/money";
import { db } from "@/server/db";

vi.mock("@/server/services/content/cache", async (orig) => ({
  ...(await orig<typeof import("@/server/services/content/cache")>()),
  revalidatePublic: vi.fn(async () => {}),
}));

const { changeRule, cancelVersion, simulate } = await import("./pricing-rules");
const { saveSetting, readSetting } = await import("./store");
const { saveRole, setUserRoles, setUserActive, inviteUser, deleteRole } = await import("./access");
const { setZoneActive } = await import("./zones");
const { quote } = await import("@/server/services/pricing");
const { loadUserById } = await import("@/server/auth/session");
const { listAudit } = await import("./audit-log");

const tag = `set${Date.now()}`;
let owner: { id: string };
let rule: { id: string; versions: { id: string; validTo: Date | null }[] };
const createdVersionIds: string[] = [];
const createdUsers: string[] = [];
let originalCancellation: unknown;

/** A bi-weekly regular clean three weeks out at 10:00 Toronto. */
function input(daysAhead = 21) {
  const day = new Date(Date.now() + daysAhead * 86_400_000).toISOString().slice(0, 10);
  return {
    serviceSlug: "regular-cleaning",
    propertyType: "HOUSE" as const,
    sizeBand: "SQFT_1000_1499" as const,
    bedrooms: 2,
    bathrooms: 1,
    frequency: "BIWEEKLY" as const,
    windowStart: new Date(`${day}T15:00:00Z`),
  };
}
const discountLine = (q: Awaited<ReturnType<typeof quote>>) =>
  q.quote.lines.find((l) => l.kind === "discount" && l.key === "discount.biweekly");

beforeAll(async () => {
  const o = await db.user.findFirst({
    where: { status: "ACTIVE", roles: { some: { role: { key: "OWNER" } } } },
    select: { id: true },
  });
  owner = o!;
  const r = await db.pricingRule.findUnique({
    where: { key: "discount.biweekly" },
    include: { versions: true },
  });
  rule = r!;
  originalCancellation = (await db.setting.findUnique({ where: { key: "policy.cancellation" } }))
    ?.value;
});

afterAll(async () => {
  // Restore the seed pricing: drop the versions this test added, re-open the originals.
  if (createdVersionIds.length)
    await db.pricingRuleVersion.deleteMany({ where: { id: { in: createdVersionIds } } });
  for (const v of rule.versions)
    await db.pricingRuleVersion.update({ where: { id: v.id }, data: { validTo: v.validTo } });
  if (originalCancellation)
    await db.setting.update({
      where: { key: "policy.cancellation" },
      data: { value: originalCancellation as object },
    });
  await db.serviceZone.updateMany({ where: { code: "SUD-N" }, data: { active: true } });
  if (createdUsers.length) await db.user.deleteMany({ where: { id: { in: createdUsers } } });
  await db.role.deleteMany({
    where: { key: { startsWith: `INT_${tag.toUpperCase()}` }, users: { none: {} } },
  });
  await db.$disconnect();
});

describe("pricing rules", () => {
  it("changing the bi-weekly discount changes the next quote, audited with before/after", async () => {
    const before = await quote(input());
    const base = before.quote.subtotalCents + before.quote.surchargeCents;
    expect(discountLine(before)?.amountCents).toBe(-pct(base, 1000));

    const r = await changeRule(owner, rule.id, { amount: "15", note: `${tag} done-when` });
    expect(r.ok).toBe(true);
    if (r.ok && r.id) createdVersionIds.push(r.id);

    const after = await quote(input());
    expect(discountLine(after)?.amountCents).toBe(-pct(base, 1500));
    expect(after.quote.totalCents).toBeLessThan(before.quote.totalCents);
    // The simulator runs the same engine.
    const sim = await simulate(input());
    expect(sim.ok && sim.quote.totalCents).toBe(after.quote.totalCents);

    const audit = await db.auditLog.findFirst({
      where: { entityType: "PricingRule", entityId: rule.id, reason: `${tag} done-when` },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.actorId).toBe(owner.id);
    expect(audit?.before).toMatchObject({
      rule: "discount.biweekly",
      amount: 1000,
      display: "10%",
      version: 1,
    });
    expect(audit?.after).toMatchObject({
      rule: "discount.biweekly",
      amount: 1500,
      display: "15%",
      version: 2,
    });
    const viewer = await listAudit({ entity: "PricingRule", entityId: rule.id, page: 1 });
    expect(viewer.rows[0]?.changes).toEqual(
      expect.arrayContaining([
        { path: "amount", before: 1000, after: 1500 },
        { path: "display", before: "10%", after: "15%" },
      ]),
    );
  });

  it("a scheduled change applies only from its date and can be cancelled", async () => {
    const effective = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10);
    const r = await changeRule(owner, rule.id, { amount: "20", effective });
    expect(r.ok).toBe(true);
    if (r.ok && r.id) createdVersionIds.push(r.id);
    expect(discountLine(await quote(input(21)))?.label).toBeDefined();
    const near = await quote(input(21));
    const far = await quote(input(60));
    expect(-discountLine(near)!.amountCents).toBe(
      pct(near.quote.subtotalCents + near.quote.surchargeCents, 1500),
    );
    expect(-discountLine(far)!.amountCents).toBe(
      pct(far.quote.subtotalCents + far.quote.surchargeCents, 2000),
    );
    expect((await changeRule(owner, rule.id, { amount: "12" })).ok).toBe(false); // a change is already scheduled
    expect((await cancelVersion(owner, (r as { id: string }).id)).ok).toBe(true);
    createdVersionIds.pop();
    const farAgain = await quote(input(60));
    expect(-discountLine(farAgain)!.amountCents).toBe(
      pct(farAgain.quote.subtotalCents + farAgain.quote.surchargeCents, 1500),
    );
  });
});

describe("settings store and audit log", () => {
  it("saves validated values and audits only the changed fields", async () => {
    const bad = await saveSetting(owner, "policy.cancellation", {
      windowHours: -1,
      feeBps: 5000,
      minFeeCents: 0,
    });
    expect(bad.ok).toBe(false);
    const ok = await saveSetting(
      owner,
      "policy.cancellation",
      { windowHours: 24, feeBps: 5000, minFeeCents: 5000 },
      { reason: tag },
    );
    expect(ok).toEqual({ ok: true, changed: 1 });
    expect((await readSetting("policy.cancellation")).windowHours).toBe(24);
    const row = await db.auditLog.findFirst({
      where: { entityType: "Setting", entityId: "policy.cancellation", reason: tag },
    });
    expect(row?.before).toEqual({ windowHours: 48 });
    expect(row?.after).toEqual({ windowHours: 24 });
    const again = await saveSetting(
      owner,
      "policy.cancellation",
      { windowHours: 24, feeBps: 5000, minFeeCents: 5000 },
      { reason: tag },
    );
    expect(again).toEqual({ ok: true, changed: 0 });
    expect(await db.auditLog.count({ where: { entityType: "Setting", reason: tag } })).toBe(1);
  });

  it("audit rows are append-only", async () => {
    const row = await db.auditLog.findFirstOrThrow({
      where: { entityType: "Setting", reason: tag },
    });
    await expect(
      db.auditLog.update({ where: { id: row.id }, data: { reason: "tampered" } }),
    ).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
    await expect(
      db.$executeRaw`UPDATE "AuditLog" SET "after" = '{}' WHERE id = ${row.id}::uuid`,
    ).rejects.toThrow(/append-only/);
  });
});

describe("users and roles", () => {
  it("custom role grants apply immediately; the last owner can't be removed", async () => {
    const role = await saveRole(owner, null, {
      name: `Int ${tag} bookkeeper`,
      description: "",
      requires2fa: true,
      permissions: ["admin.access", "invoices.view", "reports.financial"],
    });
    expect(role.ok).toBe(true);
    const inv = await inviteUser(owner, {
      name: "Int Bookkeeper",
      email: `${tag}@example.com`,
      roleKeys: [
        (await db.role.findUniqueOrThrow({ where: { id: (role as { id: string }).id } })).key,
      ],
    });
    expect(inv.ok).toBe(true);
    const userId = (inv as { id: string }).id;
    createdUsers.push(userId);
    const u = await db.user.findUniqueOrThrow({ where: { id: userId } });
    expect(u.status).toBe("INVITED");
    expect(await loadUserById(userId)).toBeNull(); // can't sign in until the password is set
    await db.user.update({ where: { id: userId }, data: { status: "ACTIVE" } });
    const loaded = await loadUserById(userId);
    expect([...loaded!.permissions].sort()).toEqual([
      "admin.access",
      "invoices.view",
      "reports.financial",
    ]);
    expect(loaded!.requires2fa).toBe(true);

    // Owners can't demote themselves; the only owner can't be deactivated by someone else either.
    expect((await setUserRoles(owner, owner.id, ["FINANCE"])).ok).toBe(false);
    expect((await setUserActive(owner, owner.id, false)).ok).toBe(false);
    const owners = await db.user.count({
      where: { status: "ACTIVE", deletedAt: null, roles: { some: { role: { key: "OWNER" } } } },
    });
    if (owners === 1) expect((await setUserActive({ id: userId }, owner.id, false)).ok).toBe(false);

    // Deactivate the bookkeeper: sessions end, role can't be deleted while held.
    expect((await setUserActive(owner, userId, false)).ok).toBe(true);
    expect((await deleteRole(owner, (role as { id: string }).id)).ok).toBe(false);
    expect(
      await db.auditLog.count({
        where: { entityType: "User", entityId: userId, actorId: owner.id },
      }),
    ).toBeGreaterThanOrEqual(2);
  });
});

describe("zones", () => {
  it("a deactivated zone stops online quotes for its postal codes at once", async () => {
    const zone = await db.serviceZone.findFirstOrThrow({ where: { code: "SUD-N" } });
    expect((await quote({ ...input(), postalCode: "P3A 1A1" })).zone?.code).toBe("SUD-N");
    expect((await setZoneActive(owner, zone.id, false)).ok).toBe(true);
    expect((await quote({ ...input(), postalCode: "P3A 1A1" })).zone).toBeNull();
    expect((await setZoneActive(owner, zone.id, true)).ok).toBe(true);
    const a = await db.auditLog.findFirst({
      where: { entityType: "ServiceZone", entityId: zone.id },
      orderBy: { createdAt: "desc" },
    });
    expect(a?.after).toEqual({ active: true });
  });
});
