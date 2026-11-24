/**
 * Staff app against the real database (Phase 13): the Today snapshot never carries codes;
 * access codes unlock only after "on my way" and every reveal is audited; the offline sync
 * applies each queued op once (replays return the stored result), last write wins, photos
 * register once per op id, check-out is blocked on missing photos, issues open an Incident +
 * Ticket, and outsiders can't touch the visit.
 */
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { ROLE_PERMISSIONS } from "@/server/auth/permissions";
import { encrypt } from "@/server/crypto";
import { db } from "@/server/db";
import { LOCAL_UPLOAD_DIR } from "@/server/integrations/storage";
import { torontoMinuteToUtc, torontoYmd } from "@/server/services/pricing-time";
import { deleteBillingFor } from "@/test/billing-cleanup";

import { onMyWay, revealAccessForStaff, tickTask } from "./field";
import { replyToStaff, sendToOffice } from "./messages";
import { applyBatch } from "./sync";
import { recordInspection } from "./team";
import { getStaffToday } from "./today";

const tag = `app${Date.now()}`;
const HOME = { lat: 43.6629, lng: -79.3305 };
let maria: { userId: string; staffId: string };
let ana: { userId: string; staffId: string };
let outsider: { userId: string };
let jobId: string;
let propertyId: string;
const keys: string[] = [];

async function uploaded() {
  const key = `jobs/${jobId}/photos/${randomUUID()}.jpg`;
  const file = path.join(LOCAL_UPLOAD_DIR, key);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(
    file,
    Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(400, 1)]),
  );
  keys.push(key);
  return key;
}
const op = (
  kind: string,
  payload: Record<string, unknown> = {},
  id = `${tag}${randomUUID().replace(/-/g, "").slice(0, 16)}`,
) => ({ id, kind, jobId, at: new Date().toISOString(), payload });

beforeAll(async () => {
  const [m, a, o] = await Promise.all([
    db.staff.findFirstOrThrow({
      where: { firstName: "Maria", lastName: "Santos" },
      select: { id: true, userId: true },
    }),
    db.staff.findFirstOrThrow({
      where: { firstName: "Ana", lastName: "Popescu" },
      select: { id: true, userId: true },
    }),
    db.staff.findFirstOrThrow({
      where: { firstName: "Li", lastName: "Wei" },
      select: { userId: true },
    }),
  ]);
  maria = { userId: m.userId, staffId: m.id };
  ana = { userId: a.userId, staffId: a.id };
  outsider = { userId: o.userId };
  const client = await db.client.findFirstOrThrow({
    where: {
      status: "ACTIVE",
      type: "RESIDENTIAL",
      deletedAt: null,
      contacts: { some: { isPrimary: true, phone: { not: null } } },
    },
    select: { id: true },
  });
  const service = await db.service.findFirstOrThrow({
    where: { slug: "regular-cleaning" },
    select: { id: true },
  });
  propertyId = (
    await db.property.create({
      data: {
        clientId: client.id,
        label: tag,
        line1: `1 ${tag} St`,
        city: "Sudbury",
        postalCode: "P3A 1A1",
        fsa: "P3A",
        latitude: HOME.lat,
        longitude: HOME.lng,
        entryMethod: "LOCKBOX",
        accessCodeEnc: encrypt("9911", "Property.accessCode"),
      },
    })
  ).id;
  const today = torontoYmd(new Date());
  const start = torontoMinuteToUtc(today, 12 * 60);
  jobId = (
    await db.job.create({
      data: {
        clientId: client.id,
        propertyId,
        serviceId: service.id,
        status: "SCHEDULED",
        serviceDate: new Date(`${today}T00:00:00Z`),
        windowStart: start,
        windowEnd: new Date(start.getTime() + 7_200_000),
        estimatedMinutes: 120,
        teamSize: 2,
        subtotalCents: 10000,
        taxCents: 1300,
        totalCents: 11300,
        pricingSnapshot: { source: tag },
        assignments: {
          create: [
            { staffId: maria.staffId, role: "LEAD", publishedAt: new Date() },
            { staffId: ana.staffId, role: "CLEANER", publishedAt: new Date() },
          ],
        },
      },
    })
  ).id;
});

afterAll(async () => {
  // Never run deleteMany with an undefined id (Prisma would treat it as "no filter").
  if (!jobId || !propertyId) return void (await db.$disconnect());
  await deleteBillingFor({ jobIds: [jobId] });
  await db.timeEntry.deleteMany({ where: { jobId } });
  await db.incident.deleteMany({ where: { jobId } });
  await db.ticket.deleteMany({ where: { jobId } });
  await db.inspection.deleteMany({ where: { jobId } });
  await db.job.deleteMany({ where: { id: jobId } });
  await db.property.deleteMany({ where: { id: propertyId } });
  await db.syncOp.deleteMany({ where: { id: { startsWith: tag } } });
  await db.staffMessage.deleteMany({ where: { body: { contains: tag } } });
  await rm(path.join(LOCAL_UPLOAD_DIR, "jobs", jobId), { recursive: true, force: true });
  await db.$disconnect();
});

describe("staff app", () => {
  it("Today includes the visit with its checklist, never the access code", async () => {
    const t = await getStaffToday(maria.userId);
    const job = t!.jobs.find((j) => j.id === jobId)!;
    expect(job).toBeTruthy();
    expect(job.tasks.length).toBeGreaterThan(3);
    expect(job.tasks.some((x) => x.requiresPhoto)).toBe(true);
    expect(job.hasAccessDetails).toBe(true);
    expect(JSON.stringify(t)).not.toContain("9911");
  });

  it("access codes unlock after on my way, only for the crew, and every reveal is audited", async () => {
    expect(await revealAccessForStaff(maria.userId, jobId)).toMatchObject({
      ok: false,
      error: expect.stringContaining("on my way"),
    });
    expect(await onMyWay(outsider.userId, jobId, { etaMinutes: 15 })).toMatchObject({ ok: false });
    expect(await onMyWay(maria.userId, jobId, { etaMinutes: 15 })).toMatchObject({ ok: true });
    expect((await db.job.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("EN_ROUTE");
    expect(await revealAccessForStaff(outsider.userId, jobId)).toMatchObject({ ok: false });
    expect(await revealAccessForStaff(ana.userId, jobId)).toMatchObject({
      ok: true,
      accessCode: "9911",
    });
    const audits = await db.auditLog.findMany({
      where: { action: "REVEAL", entityType: "Property", entityId: propertyId },
    });
    expect(audits).toHaveLength(1);
    expect(audits[0]!.actorId).toBe(ana.userId);
    expect(JSON.stringify(audits[0]!.after)).not.toContain("9911");
  });

  it("sync applies ops once, in order; replays return the stored result; last write wins", async () => {
    const t = (await getStaffToday(maria.userId))!.jobs.find((j) => j.id === jobId)!;
    const [a, b] = t.tasks;
    const checkin = op("checkin", { gps: HOME });
    const tick = op("tick", { taskId: a!.id, status: "DONE" });
    const first = await applyBatch(maria.userId, [
      checkin,
      tick,
      op("tick", { taskId: b!.id, status: "DONE" }),
      op("tick", { taskId: b!.id, status: "PENDING" }),
    ]);
    expect(first.map((r) => r.ok)).toEqual([true, true, true, true]);
    const replay = await applyBatch(maria.userId, [checkin, tick]);
    expect(replay.map((r) => r.ok)).toEqual([true, true]);
    expect(await db.timeEntry.count({ where: { jobId, staffId: maria.staffId } })).toBe(1);
    const rows = await db.jobChecklistResult.findMany({ where: { id: { in: [a!.id, b!.id] } } });
    expect(rows.find((r) => r.id === a!.id)!.status).toBe("DONE");
    expect(rows.find((r) => r.id === b!.id)!.status).toBe("PENDING"); // later write wins
    expect((await db.job.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("IN_PROGRESS");
    // Another user can't replay someone else's op id.
    expect((await applyBatch(ana.userId, [tick]))[0]).toMatchObject({ ok: false });
  });

  it("outsiders can't tick; a check-in far away needs a reason", async () => {
    const task = await db.jobChecklistResult.findFirstOrThrow({ where: { jobId } });
    expect(
      await tickTask(outsider.userId, jobId, { taskId: task.id, status: "DONE" }),
    ).toMatchObject({ ok: false });
    const [far] = await applyBatch(ana.userId, [
      op("checkin", { gps: { lat: HOME.lat + 0.01, lng: HOME.lng } }),
    ]);
    expect(far).toMatchObject({ ok: false, error: expect.stringContaining("Add a reason") });
    const [ok] = await applyBatch(ana.userId, [
      op("checkin", {
        gps: { lat: HOME.lat + 0.01, lng: HOME.lng },
        reason: "Parked around the corner",
      }),
    ]);
    expect(ok!.ok).toBe(true);
    expect(
      (await db.timeEntry.findFirstOrThrow({ where: { jobId, staffId: ana.staffId } }))
        .geofenceReason,
    ).toBe("Parked around the corner");
  });

  it("photos register once per op; check-out waits for required photos", async () => {
    const photoTask = await db.jobChecklistResult.findFirstOrThrow({
      where: { jobId, item: { requiresPhoto: true } },
    });
    await applyBatch(maria.userId, [op("tick", { taskId: photoTask.id, status: "DONE" })]);
    const [blocked] = await applyBatch(maria.userId, [op("checkout", { gps: HOME })]);
    expect(blocked).toMatchObject({ ok: false, error: expect.stringContaining("before photo") });
    const before = op("photo", { key: await uploaded(), kind: "BEFORE" });
    const results = await applyBatch(maria.userId, [
      before,
      before,
      op("photo", { key: await uploaded(), kind: "AFTER" }),
      op("photo", { key: await uploaded(), kind: "OTHER", taskId: photoTask.id }),
    ]);
    expect(results.map((r) => r.ok)).toEqual([true, true, true, true]);
    expect(await db.jobPhoto.count({ where: { jobId } })).toBe(3);
    const [bad] = await applyBatch(maria.userId, [
      op("photo", { key: `jobs/${randomUUID()}/photos/${randomUUID()}.jpg`, kind: "AFTER" }),
    ]);
    expect(bad).toMatchObject({ ok: false, error: "Invalid photo key." });
    const [out] = await applyBatch(maria.userId, [op("checkout", { gps: HOME })]);
    expect(out!.ok).toBe(true);
    expect((await db.job.findUniqueOrThrow({ where: { id: jobId } })).status).toBe("IN_PROGRESS"); // Ana is still on site
    const [anaOut] = await applyBatch(ana.userId, [op("checkout", { gps: HOME })]);
    expect(anaOut!.ok).toBe(true);
    expect(["COMPLETED", "INVOICED"]).toContain(
      (await db.job.findUniqueOrThrow({ where: { id: jobId } })).status,
    ); // invoiced on completion (Phase 14)
  });

  it("an issue opens an Incident + STAFF_APP Ticket with its photos", async () => {
    const photo = op("photo", { key: await uploaded(), kind: "DAMAGE" });
    const [p, issue] = await applyBatch(ana.userId, [
      photo,
      op("issue", {
        kind: "damage",
        description: `Chipped vase in the hallway ${tag}`,
        photoOpIds: [photo.id],
      }),
    ]);
    expect(p!.ok && issue!.ok).toBe(true);
    const incident = await db.incident.findFirstOrThrow({
      where: { jobId },
      include: { ticket: true, photos: true },
    });
    expect(incident.type).toBe("DAMAGE");
    expect(incident.ticket).toMatchObject({
      channel: "STAFF_APP",
      type: "DAMAGE",
      staffId: ana.staffId,
    });
    expect(incident.photos).toHaveLength(1);
  });

  it("team lead inspections; cleaners can't", async () => {
    const tasks = await db.jobChecklistResult.findMany({ where: { jobId }, take: 3 });
    const lead = { id: maria.userId, permissions: new Set(ROLE_PERMISSIONS.TEAM_LEAD) };
    const cleaner = { id: ana.userId, permissions: new Set(ROLE_PERMISSIONS.CLEANER) };
    const results = tasks.map((t, i) => ({ taskId: t.id, pass: i !== 0 }));
    expect(await recordInspection(cleaner, jobId, { results })).toMatchObject({ ok: false });
    expect(await recordInspection(lead, jobId, { results })).toMatchObject({ ok: true, score: 67 });
  });

  it("chat: cleaner → office and back", async () => {
    expect((await sendToOffice(ana.userId, `Running low on glass cleaner ${tag}`)).ok).toBe(true);
    const office = await db.user.findFirstOrThrow({
      where: { roles: { some: { role: { key: "OFFICE_MANAGER" } } } },
    });
    expect(
      (
        await replyToStaff(
          { id: office.id, permissions: new Set(ROLE_PERMISSIONS.OFFICE_MANAGER) },
          ana.staffId,
          `On its way ${tag}`,
        )
      ).ok,
    ).toBe(true);
    expect(
      await replyToStaff(
        { id: ana.userId, permissions: new Set(ROLE_PERMISSIONS.CLEANER) },
        ana.staffId,
        "x",
      ),
    ).toMatchObject({ ok: false });
    expect(
      await db.staffMessage.count({ where: { staffId: ana.staffId, body: { contains: tag } } }),
    ).toBe(2);
  });
});
