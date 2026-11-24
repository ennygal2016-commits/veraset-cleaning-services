"use server";

/**
 * CRM server actions (thin): permission gate + request context, then the crm/* services, which
 * validate with zod and write the audit log. Pages are dynamic, so a path revalidation refreshes them.
 */
import { revalidatePath, revalidateTag } from "next/cache";

import { requestContext } from "@/server/auth/request-context";
import { requirePermission } from "@/server/auth/current-user";
import {
  addTask,
  assignOwner,
  completeTask,
  createLead,
  logActivity,
  moveLead,
  type activitySchema,
  type newLeadSchema,
  type taskSchema,
} from "@/server/services/crm/lead-actions";
import { updateLeadDetails, type LeadDetailsInput } from "@/server/services/crm/lead-edit";
import { sendLeadMessage, type messageSchema } from "@/server/services/crm/lead-messages";
import {
  createDraft,
  reviseQuote,
  saveQuote,
  type QuoteEditorInput,
} from "@/server/services/crm/quotes";
import { sendQuote } from "@/server/services/crm/quote-send";
import { bookWalkthrough, type walkthroughSchema } from "@/server/services/crm/walkthrough";
import { DASHBOARD_TAG } from "@/server/services/dashboard";
import type { z } from "zod";

async function editor() {
  return { user: await requirePermission("leads.edit"), ctx: await requestContext() };
}
function refresh() {
  revalidatePath("/admin/leads", "layout");
  revalidateTag(DASHBOARD_TAG);
}
const done = <R extends { ok: boolean }>(r: R) => {
  if (r.ok) refresh();
  return r;
};

export async function moveLeadAction(leadId: string, to: string, lostReason?: string | null) {
  const { user, ctx } = await editor();
  return done(
    await moveLead(user, String(leadId), String(to), lostReason ? String(lostReason) : null, ctx),
  );
}
export async function assignOwnerAction(leadId: string, ownerId: string | null) {
  const { user, ctx } = await editor();
  return done(await assignOwner(user, String(leadId), ownerId ? String(ownerId) : null, ctx));
}
export async function logActivityAction(leadId: string, input: z.input<typeof activitySchema>) {
  const { user, ctx } = await editor();
  return done(await logActivity(user, String(leadId), input, ctx));
}
export async function addTaskAction(leadId: string, input: z.input<typeof taskSchema>) {
  const { user, ctx } = await editor();
  return done(await addTask(user, String(leadId), input, ctx));
}
export async function completeTaskAction(taskId: string, isDone: boolean) {
  const { user, ctx } = await editor();
  return done(await completeTask(user, String(taskId), Boolean(isDone), ctx));
}
export async function createLeadAction(input: z.input<typeof newLeadSchema>) {
  const { user, ctx } = await editor();
  return done(await createLead(user, input, ctx));
}
export async function updateLeadAction(leadId: string, input: LeadDetailsInput) {
  const { user, ctx } = await editor();
  return done(await updateLeadDetails(user, String(leadId), input, ctx));
}
export async function sendLeadMessageAction(leadId: string, input: z.input<typeof messageSchema>) {
  const { user, ctx } = await editor();
  return done(await sendLeadMessage(user, String(leadId), input, ctx));
}
export async function bookWalkthroughAction(
  leadId: string,
  input: z.input<typeof walkthroughSchema>,
) {
  const { user, ctx } = await editor();
  return done(await bookWalkthrough(user, String(leadId), input, ctx));
}

// ── Quotes ──
export async function createQuoteAction(args: {
  leadId?: string | null;
  clientId?: string | null;
  templateId?: string | null;
}) {
  const { user, ctx } = await editor();
  return done(
    await createDraft(
      user,
      {
        leadId: args.leadId ? String(args.leadId) : null,
        clientId: args.clientId ? String(args.clientId) : null,
        templateId: args.templateId ? String(args.templateId) : null,
      },
      ctx,
    ),
  );
}
export async function saveQuoteAction(quoteId: string, input: QuoteEditorInput) {
  const { user, ctx } = await editor();
  return done(await saveQuote(user, String(quoteId), input, ctx));
}
export async function sendQuoteAction(quoteId: string) {
  const { user, ctx } = await editor();
  return done(await sendQuote(user, String(quoteId), ctx));
}
export async function reviseQuoteAction(quoteId: string) {
  const { user, ctx } = await editor();
  return done(await reviseQuote(user, String(quoteId), ctx));
}
