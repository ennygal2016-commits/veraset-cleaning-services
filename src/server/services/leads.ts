/**
 * Website quote requests → Lead (PRD §4, §7.2). Spam checks, service-zone check, photo upload,
 * attribution, consent record, office email and audit entry.
 */
import { randomUUID } from "node:crypto";
import type { Permission } from "@/server/auth/permissions";
import { notifyStaff, type NotificationEntity } from "@/server/services/notifications";
import { notifyNewLead } from "@/server/services/notify/office-events";

import type { LeadSource, PropertyType } from "@prisma/client";

import { parseAttribution } from "@/lib/leads";
import { findZone, normalizePostal } from "@/lib/postal";
import { isResidentialType, quoteSchema, type QuoteInput } from "@/lib/validation/public-forms";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { putPrivateObject } from "@/server/integrations/storage";
import { verifyTurnstile } from "@/server/integrations/turnstile";
import { checkUpload } from "@/server/integrations/uploads";

import { logAudit } from "./audit";
import { publicFormLimiter } from "./public-form-limits";
import { getSiteSettings } from "./content/site";
import { leadSlaDueAt } from "./crm/sla";

export const CONSENT_WORDING = "You can contact me by email or phone about this request.";
export const MAX_PHOTOS = 5;

type Ctx = { ip: string; userAgent: string | null; attributionCookie?: string | null };
export type FileInput = { name: string; size: number; bytes: Uint8Array };

export type QuoteResult =
  | { ok: true; leadId: string | null; waitlisted: boolean }
  | {
      ok: false;
      error?: string;
      fieldErrors?: Record<string, string>;
      outsideArea?: { postalCode: string };
    };

export async function submitQuoteRequest(
  input: QuoteInput,
  photos: FileInput[],
  ctx: Ctx,
): Promise<QuoteResult> {
  const parsed = quoteSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  }
  const data = parsed.data;

  // Honeypot filled: pretend success so bots learn nothing; store nothing.
  if (data.website) return { ok: true, leadId: null, waitlisted: false };

  if (!(await publicFormLimiter().consume(`quote|${ctx.ip}`)).allowed) {
    return {
      ok: false,
      error:
        "We've received several requests from your connection. Please call us or try again in an hour.",
    };
  }
  const turnstile = await verifyTurnstile(data.turnstileToken, ctx.ip);
  if (!turnstile.ok)
    return { ok: false, error: "We couldn't confirm you're human. Please try again." };

  const service = await db.service.findFirst({
    where: { slug: data.serviceSlug, active: true, deletedAt: null },
  });
  if (!service) return { ok: false, fieldErrors: { serviceSlug: "Choose a service" } };

  const postalCode = normalizePostal(data.postalCode)!;
  const zones = await db.serviceZone.findMany({
    where: { active: true, deletedAt: null },
    select: { id: true, fsaPrefixes: true, active: true },
  });
  const zone = findZone(postalCode, zones);
  if (!zone && !data.joinWaitlist) return { ok: false, outsideArea: { postalCode } };

  if (photos.length > MAX_PHOTOS)
    return { ok: false, fieldErrors: { photos: `Up to ${MAX_PHOTOS} photos` } };
  const checked = photos.map((p) => ({ p, check: checkUpload("photo", p) }));
  const bad = checked.find((c) => !c.check.ok);
  if (bad && !bad.check.ok)
    return { ok: false, fieldErrors: { photos: `${bad.p.name}: ${bad.check.error}` } };

  const leadId = randomUUID();
  const photoKeys: string[] = [];
  for (const [i, { p, check }] of checked.entries()) {
    if (!check.ok) continue;
    const key = `leads/${new Date().getUTCFullYear()}/${leadId}/photo-${i + 1}.${check.ext}`;
    await putPrivateObject(key, p.bytes, check.contentType);
    photoKeys.push(key);
  }

  const attribution = parseAttribution(ctx.attributionCookie);
  const [firstName, ...rest] = data.name.split(/\s+/);
  const residential = isResidentialType(data.propertyType);
  const source: LeadSource = zone ? "WEBSITE_FORM" : "WAITLIST";
  const now = new Date();

  const lead = await db.lead.create({
    data: {
      id: leadId,
      status: zone ? "NEW" : "WAITLIST",
      source,
      firstName: firstName!,
      lastName: rest.join(" ") || null,
      email: data.email.toLowerCase(),
      phone: data.phone,
      propertyType: data.propertyType as PropertyType,
      serviceId: service.id,
      frequency: data.frequency as "ONE_TIME" | "WEEKLY" | "BIWEEKLY" | "MONTHLY",
      postalCode,
      sqft: data.sqft,
      bedrooms: residential ? data.bedrooms : null,
      bathrooms: residential ? data.bathrooms : null,
      preferredDate: data.preferredDate ? new Date(`${data.preferredDate}T00:00:00Z`) : null,
      message: data.message || null,
      consentToContact: true,
      photoKeys,
      ipAddress: ctx.ip,
      utmSource: attribution.utm_source,
      utmMedium: attribution.utm_medium,
      utmCampaign: attribution.utm_campaign,
      utmTerm: attribution.utm_term,
      utmContent: attribution.utm_content,
      landingPage: attribution.landing,
      referrerUrl: attribution.referrer,
      slaDueAt: zone ? await leadSlaDueAt(now) : null,
      activities: {
        create: {
          type: "NOTE",
          body: zone
            ? "Quote request from the website"
            : `Waitlist: ${postalCode} is outside current service zones`,
        },
      },
    },
  });
  await db.consentRecord.create({
    data: {
      type: "CONTACT_REQUEST",
      action: "GRANTED",
      email: lead.email,
      phone: lead.phone,
      source: "quote-form",
      wording: CONSENT_WORDING,
      ipAddress: ctx.ip,
      userAgent: ctx.userAgent?.slice(0, 500),
    },
  });
  await logAudit({
    actor: null,
    action: "CREATE",
    entity: "Lead",
    entityId: lead.id,
    after: { source, service: service.slug, postalCode, photos: photoKeys.length },
    ip: ctx.ip,
    userAgent: ctx.userAgent,
  });

  await notifyNewLead({
    id: lead.id,
    name: data.name,
    service: `${service.name}${zone ? "" : " (waitlist: outside service zones)"}`,
    email: data.email,
    phone: data.phone,
    source: attribution.utm_source
      ? `Website form · ${attribution.utm_source}/${attribution.utm_medium ?? "-"}`
      : "Website form",
    message: [
      `${data.frequency.toLowerCase().replace("_", "-")}, ${data.propertyType.toLowerCase()}, ${postalCode}`,
      residential
        ? `${data.bedrooms} bed / ${data.bathrooms} bath${data.sqft ? `, ~${data.sqft} sq ft` : ""}`
        : data.sqft
          ? `~${data.sqft} sq ft`
          : "",
      data.preferredDate ? `Preferred date: ${data.preferredDate}` : "",
      data.message ?? "",
      photoKeys.length ? `${photoKeys.length} photo(s) attached` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  });

  return { ok: true, leadId: lead.id, waitlisted: !zone };
}

/** Office notifications must never fail the visitor's submission. */
/**
 * Email the office and, when `inApp` is given, drop a notification in the admin bell of everyone
 * holding that permission (linked to the entity).
 */
export async function notifyOffice(
  subject: string,
  lines: string[],
  inApp?: { permission: Permission; entity?: NotificationEntity },
) {
  if (inApp)
    await notifyStaff({
      permission: inApp.permission,
      title: subject,
      body: lines.filter(Boolean).join(" · "),
      entity: inApp.entity,
    });
  try {
    const { officeEmail } = await getSiteSettings();
    if (!officeEmail) return;
    const text = lines.filter(Boolean).join("\n");
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">${lines
      .filter(Boolean)
      .map(
        (l) =>
          `<p style="margin:0 0 6px">${l.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`)}</p>`,
      )
      .join("")}</div>`;
    await sendEmail({ to: officeEmail, subject, text, html, tag: "office-notification" });
  } catch (err) {
    console.error("[leads] office email failed:", (err as Error).message);
  }
}
