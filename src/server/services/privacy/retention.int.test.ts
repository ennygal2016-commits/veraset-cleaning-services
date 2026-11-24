/**
 * Phase 21 retention against the real database: old job photos are deleted (file + row) unless
 * an open incident needs them, old message log rows and abandoned-booking leads go, recent data
 * stays, and the run is audited. The real "retention" setting is restored afterwards.
 */
import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { REMOVED } from "@/lib/privacy/retention";
import { db } from "@/server/db";
import { LOCAL_UPLOAD_DIR } from "@/server/integrations/storage";

import { runRetention } from "./retention";

const tag = `ret${Date.now()}`;
const old = new Date(Date.now() - 400 * 86_400_000);
let original: unknown;
const ids = {
  photos: [] as string[],
  incident: "",
  notification: [] as string[],
  lead: [] as string[],
};

beforeAll(async () => {
  original = (await db.setting.findUnique({ where: { key: "retention" } }))?.value ?? null;
  // Only this test's categories are active: nothing else in the dev database is touched.
  await db.setting.upsert({
    where: { key: "retention" },
    create: {
      key: "retention",
      value: {
        jobPhotosMonths: 12,
        messageLogMonths: 12,
        webhookPayloadDays: 0,
        abandonedLeadMonths: 12,
        chatTranscriptMonths: 0,
        auditLogYears: 0,
      },
    },
    update: {
      value: {
        jobPhotosMonths: 12,
        messageLogMonths: 12,
        webhookPayloadDays: 0,
        abandonedLeadMonths: 12,
        chatTranscriptMonths: 0,
        auditLogYears: 0,
      },
    },
  });
});

afterAll(async () => {
  if (original)
    await db.setting.update({ where: { key: "retention" }, data: { value: original as object } });
  else await db.setting.deleteMany({ where: { key: "retention" } });
  if (ids.photos.length) await db.jobPhoto.deleteMany({ where: { id: { in: ids.photos } } });
  if (ids.incident) await db.incident.deleteMany({ where: { id: ids.incident } });
  if (ids.notification.length)
    await db.notification.deleteMany({ where: { id: { in: ids.notification } } });
  if (ids.lead.length) await db.lead.deleteMany({ where: { id: { in: ids.lead } } });
  await db.$disconnect();
});

describe("data retention", () => {
  it("deletes expired personal data and keeps what is still needed", async () => {
    // The dev database may already hold old seed photos/notifications; only our rows are asserted.
    const job = await db.job.findFirstOrThrow({ where: { deletedAt: null }, select: { id: true } });
    const key = `jobs/${job.id}/photos/${tag}.jpg`;
    await mkdir(path.dirname(path.join(LOCAL_UPLOAD_DIR, key)), { recursive: true });
    await writeFile(path.join(LOCAL_UPLOAD_DIR, key), new Uint8Array([0xff, 0xd8, 0xff]));
    const incident = await db.incident.create({
      data: {
        type: "DAMAGE",
        jobId: job.id,
        description: `${tag} open claim`,
        status: "OPEN",
        occurredAt: old,
      },
    });
    ids.incident = incident.id;
    const oldPhoto = await db.jobPhoto.create({
      data: { jobId: job.id, kind: "AFTER", storageKey: key, createdAt: old },
    });
    const heldPhoto = await db.jobPhoto.create({
      data: {
        jobId: job.id,
        kind: "AFTER",
        storageKey: `jobs/${job.id}/photos/${tag}-held.jpg`,
        incidentId: incident.id,
        createdAt: old,
      },
    });
    const newPhoto = await db.jobPhoto.create({
      data: { jobId: job.id, kind: "AFTER", storageKey: `jobs/${job.id}/photos/${tag}-new.jpg` },
    });
    ids.photos.push(oldPhoto.id, heldPhoto.id, newPhoto.id);
    const n1 = await db.notification.create({
      data: {
        channel: "EMAIL",
        status: "SENT",
        toAddress: `${tag}@example.com`,
        subject: "Old",
        body: "Hi",
        createdAt: old,
      },
    });
    const n2 = await db.notification.create({
      data: {
        channel: "EMAIL",
        status: "SENT",
        toAddress: `${tag}@example.com`,
        subject: "New",
        body: "Hi",
      },
    });
    ids.notification.push(n1.id, n2.id);
    const l1 = await db.lead.create({
      data: {
        source: "BOOKING_ABANDONED",
        firstName: "Abandoned",
        email: `${tag}@example.com`,
        phone: "+14165550100",
        createdAt: old,
      },
    });
    const l2 = await db.lead.create({
      data: {
        source: "WEBSITE_FORM",
        firstName: "Kept",
        email: `${tag}-kept@example.com`,
        createdAt: old,
      },
    });
    ids.lead.push(l1.id, l2.id);

    const { counts } = await runRetention();

    expect(await db.jobPhoto.findUnique({ where: { id: oldPhoto.id } })).toBeNull();
    await expect(stat(path.join(LOCAL_UPLOAD_DIR, key))).rejects.toThrow();
    expect(await db.jobPhoto.findUnique({ where: { id: heldPhoto.id } })).not.toBeNull();
    expect(await db.jobPhoto.findUnique({ where: { id: newPhoto.id } })).not.toBeNull();
    expect(await db.notification.findUnique({ where: { id: n1.id } })).toBeNull();
    expect(await db.notification.findUnique({ where: { id: n2.id } })).not.toBeNull();
    const wiped = await db.lead.findUniqueOrThrow({ where: { id: l1.id } });
    expect(wiped).toMatchObject({ firstName: REMOVED, email: null, phone: null });
    expect(wiped.deletedAt).not.toBeNull();
    expect((await db.lead.findUniqueOrThrow({ where: { id: l2.id } })).email).toBe(
      `${tag}-kept@example.com`,
    );
    expect(counts.jobPhotos).toBeGreaterThanOrEqual(1);
    expect(counts.auditLog).toBe(0); // 0 years = keep forever

    const audit = await db.auditLog.findFirst({
      where: { entityType: "Retention" },
      orderBy: { createdAt: "desc" },
    });
    expect(audit?.actorType).toBe("WORKER");
    expect(audit?.after).toMatchObject({
      jobPhotos: counts.jobPhotos,
      messageLog: counts.messageLog,
    });
  });
});
