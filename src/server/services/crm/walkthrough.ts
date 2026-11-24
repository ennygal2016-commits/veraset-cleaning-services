/**
 * Site walkthroughs (PRD §5): a calendar entry assigned to a team member. Refuses double-booking
 * the assignee (other walkthroughs or job assignments), moves the lead to "Walkthrough booked",
 * and emails the assignee (and optionally the lead) an .ics invite.
 */
import "server-only";

import { z } from "zod";

import { buildIcs } from "@/lib/ics";
import { can, type AuthUser } from "@/server/auth/can";
import { db } from "@/server/db";
import { sendEmail } from "@/server/integrations/email";
import { logAudit } from "@/server/services/audit";
import { notifyUser } from "@/server/services/notifications";
import { formatWindow, torontoMinuteToUtc } from "@/server/services/pricing-time";

import type { ActionResult } from "./lead-actions";

type Actor = Pick<AuthUser, "id" | "permissions">;
type Ctx = { ip?: string | null; userAgent?: string | null; now?: Date };

export const walkthroughSchema = z.object({
  assigneeId: z.uuid({ message: "Choose who will visit" }),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time"),
  durationMinutes: z.coerce.number().int().min(15).max(240).default(45),
  address: z.string().trim().min(5, "Enter the site address").max(300),
  notes: z.string().trim().max(1000).optional(),
  emailLead: z.boolean().default(true),
});

const OPEN_STAGES = ["NEW", "CONTACTED"];

export async function bookWalkthrough(
  user: Actor,
  leadId: string,
  raw: z.input<typeof walkthroughSchema>,
  ctx: Ctx = {},
): Promise<ActionResult<{ walkthroughId: string }>> {
  if (!can(user, "leads.edit") || !z.uuid().safeParse(leadId).success)
    return { ok: false, error: "You don't have permission to book walkthroughs." };
  const parsed = walkthroughSchema.safeParse(raw);
  if (!parsed.success)
    return {
      ok: false,
      error: "Check the walkthrough details.",
      fieldErrors: Object.fromEntries(
        parsed.error.issues.map((i) => [String(i.path[0]), i.message]),
      ),
    };
  const d = parsed.data;
  const now = ctx.now ?? new Date();
  const [h, m] = d.time.split(":").map(Number) as [number, number];
  const startsAt = torontoMinuteToUtc(d.date, h * 60 + m);
  const endsAt = new Date(startsAt.getTime() + d.durationMinutes * 60_000);
  if (startsAt <= now)
    return {
      ok: false,
      error: "Pick a time in the future.",
      fieldErrors: { date: "Pick a time in the future" },
    };

  const [lead, assignee] = await Promise.all([
    db.lead.findFirst({ where: { id: leadId, deletedAt: null } }),
    db.user.findFirst({
      where: { id: d.assigneeId, status: "ACTIVE", deletedAt: null },
      include: { staff: { select: { id: true } } },
    }),
  ]);
  if (!lead) return { ok: false, error: "Lead not found." };
  if (!assignee)
    return {
      ok: false,
      error: "Choose an active team member.",
      fieldErrors: { assigneeId: "Choose an active team member" },
    };

  const clash = await db.walkthrough.findFirst({
    where: {
      assigneeId: assignee.id,
      status: "SCHEDULED",
      deletedAt: null,
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
    },
  });
  const jobClash = assignee.staff
    ? await db.assignment.findFirst({
        where: {
          staffId: assignee.staff.id,
          status: { not: "DECLINED" },
          job: {
            status: { notIn: ["CANCELLED", "NO_ACCESS", "COMPLETED"] },
            windowStart: { lt: endsAt },
            windowEnd: { gt: startsAt },
          },
        },
        select: { id: true },
      })
    : null;
  if (clash || jobClash)
    return {
      ok: false,
      error: `${assignee.name ?? "They"} already ${clash ? "has a walkthrough" : "is on a job"} at that time.`,
      fieldErrors: { time: "Clashes with their calendar" },
    };

  const wt = await db.$transaction(async (tx) => {
    const w = await tx.walkthrough.create({
      data: {
        leadId: lead.id,
        assigneeId: assignee.id,
        startsAt,
        endsAt,
        address: d.address,
        notes: d.notes || null,
        createdById: user.id,
      },
    });
    await tx.lead.update({
      where: { id: lead.id },
      data: {
        ...(OPEN_STAGES.includes(lead.status) ? { status: "WALKTHROUGH_BOOKED" } : {}),
        ...(lead.firstRespondedAt ? {} : { firstRespondedAt: now }),
        ...(lead.addressLine1 ? {} : { addressLine1: d.address.split(",")[0]!.trim() }),
        ...(!lead.ownerId ? { ownerId: user.id } : {}),
      },
    });
    await tx.leadActivity.create({
      data: {
        leadId: lead.id,
        type: "MEETING",
        actorId: user.id,
        occurredAt: now,
        body: `Walkthrough booked ${formatWindow(startsAt, endsAt)} on ${d.date} with ${assignee.name ?? "a team member"} at ${d.address}`,
        metadata: { walkthroughId: w.id },
      },
    });
    await logAudit(
      {
        actor: { id: user.id },
        action: "CREATE",
        entity: "Walkthrough",
        entityId: w.id,
        after: { leadId: lead.id, assigneeId: assignee.id, startsAt, endsAt },
        ip: ctx.ip,
        userAgent: ctx.userAgent,
      },
      tx,
    );
    return w;
  });

  const who = lead.companyName ?? [lead.firstName, lead.lastName].filter(Boolean).join(" ");
  const ics = buildIcs({
    uid: `walkthrough-${wt.id}@brightnest`,
    start: startsAt,
    end: endsAt,
    summary: `Walkthrough: ${who}`,
    location: d.address,
    description: d.notes ?? undefined,
    now,
  });
  const day = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(startsAt);
  const slot = `${day}, ${formatWindow(startsAt, endsAt)}`;
  await notifyUser(assignee.id, {
    title: `Walkthrough: ${who}`,
    body: `${slot} · ${d.address}`,
    entity: { type: "Lead", id: lead.id },
  });
  try {
    await sendEmail({
      to: assignee.email,
      subject: `Walkthrough booked: ${who}, ${slot}`,
      text: `${slot}\n${d.address}${d.notes ? `\n\n${d.notes}` : ""}`,
      html: `<p style="font-family:Arial,sans-serif;font-size:15px">${slot}<br>${d.address}</p>`,
      tag: "walkthrough",
      attachments: [{ filename: "walkthrough.ics", content: ics, contentType: "text/calendar" }],
    });
    if (d.emailLead && lead.email) {
      await sendEmail({
        to: lead.email,
        subject: `Your Brightnest walkthrough: ${slot}`,
        text: `Hi ${lead.firstName}, we'll visit ${d.address} on ${slot} to see the space and prepare your quote. It takes about ${d.durationMinutes} minutes. Reply to this email to change the time.`,
        html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">Hi ${lead.firstName.replace(/[<>&"]/g, "")}, we'll visit <strong>${d.address.replace(/[<>&"]/g, "")}</strong> on <strong>${slot}</strong> to see the space and prepare your quote. It takes about ${d.durationMinutes} minutes. Reply to this email to change the time.</p>`,
        tag: "walkthrough-client",
        attachments: [{ filename: "walkthrough.ics", content: ics, contentType: "text/calendar" }],
      });
    }
  } catch (err) {
    console.error("[walkthrough] email failed:", (err as Error).message);
  }
  return { ok: true, walkthroughId: wt.id };
}
