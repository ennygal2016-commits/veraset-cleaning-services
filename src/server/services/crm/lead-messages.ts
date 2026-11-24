/**
 * Email / SMS to a lead from MessageTemplate rows (key "lead.*"). Templates are rendered for the
 * lead server-side; the office can edit before sending. Each send is logged on the timeline.
 */
import "server-only";

import { z } from "zod";

import { env } from "@/env";
import { renderTemplate } from "@/lib/templates";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { sendSms, toE164 } from "@/server/integrations/sms";
import { logAudit } from "@/server/services/audit";

import { firstResponse, type ActionResult } from "./lead-actions";

type Actor = Pick<AuthUser, "id" | "permissions"> & { name?: string | null };
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

const esc = (s: string) => s.replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Templates for the composer, already filled in for this lead. */
export async function leadTemplates(leadId: string, sender: { name?: string | null }) {
  const [lead, rows, company] = await Promise.all([
    db.lead.findUnique({ where: { id: leadId }, include: { service: { select: { name: true } } } }),
    db.messageTemplate.findMany({
      where: { key: { startsWith: "lead." }, enabled: true, channel: { in: ["EMAIL", "SMS"] } },
      orderBy: [{ name: "asc" }],
    }),
    db.setting.findUnique({ where: { key: "company.profile" } }),
  ]);
  if (!lead) return [];
  const c = (company?.value ?? {}) as { name?: string; phone?: string };
  const vars = {
    lead: {
      firstName: lead.firstName,
      name: [lead.firstName, lead.lastName].filter(Boolean).join(" "),
      company: lead.companyName ?? "",
      postalCode: lead.postalCode ?? "",
    },
    service: { name: lead.service?.name ?? "cleaning" },
    owner: {
      name: sender.name ?? "The Brightnest team",
      firstName: sender.name?.split(" ")[0] ?? "The Brightnest team",
    },
    company: { name: c.name ?? "Brightnest Cleaning", phone: c.phone ?? "" },
    bookUrl: new URL("/book", env.NEXT_PUBLIC_APP_URL).toString(),
  };
  return rows.map((t) => ({
    id: t.id,
    key: t.key,
    name: t.name,
    channel: t.channel as "EMAIL" | "SMS",
    subject: t.subject ? renderTemplate(t.subject, vars) : "",
    body: renderTemplate(t.body, vars),
  }));
}
export type LeadTemplate = Awaited<ReturnType<typeof leadTemplates>>[number];

export const messageSchema = z.discriminatedUnion("channel", [
  z.object({
    channel: z.literal("EMAIL"),
    templateId: z.uuid().optional(),
    subject: z.string().trim().min(2, "Add a subject").max(200),
    body: z.string().trim().min(2, "Write a message").max(5000),
  }),
  z.object({
    channel: z.literal("SMS"),
    templateId: z.uuid().optional(),
    body: z.string().trim().min(2, "Write a message").max(480, "Keep texts under 480 characters"),
  }),
]);

export async function sendLeadMessage(
  user: Actor,
  leadId: string,
  raw: z.input<typeof messageSchema>,
  ctx: Ctx = {},
): Promise<ActionResult> {
  if (!can(user, "leads.edit") || !z.uuid().safeParse(leadId).success)
    return { ok: false, error: "You don't have permission to message leads." };
  const parsed = messageSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the message.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const m = parsed.data;
  const lead = await db.lead.findFirst({ where: { id: leadId, deletedAt: null } });
  if (!lead) return { ok: false, error: "Lead not found." };
  const now = ctx.now ?? new Date();

  if (m.channel === "EMAIL") {
    if (!lead.email) return { ok: false, error: "This lead has no email address." };
    await sendEmail({
      to: lead.email,
      subject: m.subject,
      text: m.body,
      html: `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;color:#0B2230">${m.body
        .split(/\n{2,}/)
        .map((p) => `<p style="margin:0 0 12px">${esc(p).replace(/\n/g, "<br>")}</p>`)
        .join("")}</div>`,
      tag: "lead-message",
    });
  } else {
    const to = lead.phone ? toE164(lead.phone) : null;
    if (!to) return { ok: false, error: "This lead has no mobile number." };
    await sendSms({ to, body: m.body, tag: "lead-message" });
  }

  await db.$transaction(async (tx) => {
    const act = await tx.leadActivity.create({
      data: {
        leadId: lead.id,
        type: m.channel,
        actorId: user.id,
        occurredAt: now,
        body: m.channel === "EMAIL" ? `${m.subject}\n\n${m.body}` : m.body,
        metadata: {
          templateId: m.templateId ?? null,
          to: m.channel === "EMAIL" ? lead.email : lead.phone,
        },
      },
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        ...firstResponse(lead, now),
        ...(lead.status === "NEW" ? { status: "CONTACTED" } : {}),
        ...(!lead.ownerId ? { ownerId: user.id } : {}),
      },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "CREATE",
        entity: "LeadActivity",
        entityId: act.id,
        after: { leadId: lead.id, channel: m.channel, templateId: m.templateId ?? null },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
  });
  return { ok: true };
}
