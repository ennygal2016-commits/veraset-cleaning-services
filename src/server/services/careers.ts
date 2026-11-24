/**
 * Careers form → hiring pipeline (PRD §7.6): an invited User (no password, no roles) with a Staff
 * record in status APPLICANT / stage APPLIED, the form answers, and the résumé as a staff document.
 */
import { randomUUID } from "node:crypto";

import type { Prisma } from "@prisma/client";

import { parseAttribution } from "@/lib/leads";
import { applicationSchema, type ApplicationInput } from "@/lib/validation/public-forms";
import { db } from "@/server/db";
import { putPrivateObject } from "@/server/integrations/storage";
import { verifyTurnstile } from "@/server/integrations/turnstile";
import { checkUpload } from "@/server/integrations/uploads";

import { logAudit } from "./audit";
import { notifyOffice, type FileInput } from "./leads";
import { publicFormLimiter } from "./public-form-limits";

type Ctx = { ip: string; userAgent: string | null; attributionCookie?: string | null };
export type ApplicationResult =
  { ok: true } | { ok: false; error?: string; fieldErrors?: Record<string, string> };

export async function submitApplication(
  input: ApplicationInput,
  resume: FileInput | null,
  ctx: Ctx,
): Promise<ApplicationResult> {
  const parsed = applicationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  }
  const d = parsed.data;
  if (d.website) return { ok: true }; // honeypot

  if (!(await publicFormLimiter().consume(`apply|${ctx.ip}`)).allowed) {
    return {
      ok: false,
      error:
        "We've received several applications from your connection. Please try again in an hour.",
    };
  }
  if (!(await verifyTurnstile(d.turnstileToken, ctx.ip)).ok)
    return { ok: false, error: "We couldn't confirm you're human. Please try again." };
  if (!resume) return { ok: false, fieldErrors: { resume: "Attach your résumé (PDF or Word)" } };
  const check = checkUpload("resume", resume);
  if (!check.ok) return { ok: false, fieldErrors: { resume: check.error } };

  const email = d.email.toLowerCase();
  const application: Prisma.InputJsonValue = {
    role: d.role,
    city: d.city,
    availability: d.availability,
    experience: d.experience ?? null,
    eligibleToWork: true,
    submittedAt: new Date().toISOString(),
  };

  const existing = await db.user.findUnique({ where: { email }, include: { staff: true } });
  // Current or former staff applying again: don't touch their record; the office follows up.
  if (existing?.staff && existing.staff.status !== "APPLICANT") {
    await notifyOffice(`Application from existing staff member: ${d.firstName} ${d.lastName}`, [
      email,
      `Role: ${d.role}`,
    ]);
    return { ok: true };
  }

  const key = `applicants/${new Date().getUTCFullYear()}/${randomUUID()}/resume.${check.ext}`;
  await putPrivateObject(key, resume.bytes, check.contentType);

  const staff = await db.$transaction(async (tx) => {
    const user =
      existing ??
      (await tx.user.create({
        data: { email, name: `${d.firstName} ${d.lastName}`, phone: d.phone, status: "INVITED" },
      }));
    const profile = {
      firstName: d.firstName,
      lastName: d.lastName,
      phone: d.phone,
      languages: d.languages
        ? d.languages
            .split(/[,/]/)
            .map((l) => l.trim())
            .filter(Boolean)
        : [],
      hasVehicle: d.hasVehicle,
      application,
    };
    const s = existing?.staff
      ? await tx.staff.update({
          where: { id: existing.staff.id },
          data: { ...profile, hiringStage: "APPLIED" },
        })
      : await tx.staff.create({
          data: { ...profile, userId: user.id, status: "APPLICANT", hiringStage: "APPLIED" },
        });
    await tx.staffDocument.create({
      data: { staffId: s.id, type: "RESUME", name: resume.name.slice(0, 200), storageKey: key },
    });
    return s;
  });

  await db.consentRecord.create({
    data: {
      type: "CONTACT_REQUEST",
      action: "GRANTED",
      email,
      phone: d.phone,
      source: "careers-form",
      wording: "You can contact me about my application.",
      ipAddress: ctx.ip,
      userAgent: ctx.userAgent?.slice(0, 500),
    },
  });
  // Hiring pipeline lead (separate board), with the same attribution as sales leads.
  const a = parseAttribution(ctx.attributionCookie);
  const lead = await db.lead.create({
    data: {
      pipeline: "HIRING",
      source: "CAREERS_FORM",
      firstName: d.firstName,
      lastName: d.lastName,
      email,
      phone: d.phone,
      city: d.city,
      staffId: staff.id,
      message: `${d.role} · ${d.availability.join(", ")}${d.experience ? ` · ${d.experience.slice(0, 300)}` : ""}`,
      consentToContact: true,
      ipAddress: ctx.ip,
      utmSource: a.utm_source,
      utmMedium: a.utm_medium,
      utmCampaign: a.utm_campaign,
      utmTerm: a.utm_term,
      utmContent: a.utm_content,
      landingPage: a.landing,
      referrerUrl: a.referrer,
      activities: { create: { type: "NOTE", body: `Applied for ${d.role} via the careers page` } },
    },
  });
  await logAudit({
    actor: null,
    action: "CREATE",
    entity: "Lead",
    entityId: lead.id,
    after: { pipeline: "HIRING", staffId: staff.id },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await logAudit({
    actor: null,
    action: "CREATE",
    entity: "Staff",
    entityId: staff.id,
    after: { status: "APPLICANT", role: d.role },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });
  await notifyOffice(
    `New job application: ${d.firstName} ${d.lastName} (${d.role})`,
    [
      `${d.firstName} ${d.lastName} — ${email} — ${d.phone}`,
      `Lives in ${d.city}. Available: ${d.availability.join(", ")}. Vehicle: ${d.hasVehicle ? "yes" : "no"}.`,
      d.languages ? `Languages: ${d.languages}` : "",
      d.experience ? `Experience: ${d.experience}` : "",
      "Résumé attached to the applicant record.",
    ],
    { permission: "staff.view", entity: { type: "Staff", id: staff.id } },
  );
  return { ok: true };
}
