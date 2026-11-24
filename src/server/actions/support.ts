"use server";

/** Support inbox + quality actions: permission gate, request context, then support/* and quality/* services (zod-validated there). */
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requestContext } from "@/server/auth/request-context";
import { requirePermission } from "@/server/auth/current-user";
import type { FileInput } from "@/server/services/leads";
import {
  archiveTemplate,
  customiseForProperty,
  resetPropertyChecklist,
  saveTemplate,
  type templateSchema,
} from "@/server/services/quality/checklists";
import { createIncident, updateIncident } from "@/server/services/quality/incidents";
import { createInspection } from "@/server/services/quality/inspections";
import {
  deleteCannedReply,
  saveCannedReply,
  saveSlaPolicy,
} from "@/server/services/support/policy";
import {
  bookRecleanFromTicket,
  logCall,
  offerCredit,
  replyToTicket,
  updateTicket,
  type callSchema,
  type replySchema,
  type updateSchema,
} from "@/server/services/support/tickets";
import { uuidArg } from "@/lib/validation/args";

async function files(fd: FormData, key: string): Promise<FileInput[]> {
  const list = fd
    .getAll(key)
    .filter(
      (v): v is File => typeof v === "object" && v !== null && "arrayBuffer" in v && v.size > 0,
    );
  return Promise.all(
    list.map(async (f) => ({
      name: f.name,
      size: f.size,
      bytes: new Uint8Array(await f.arrayBuffer()),
    })),
  );
}
const str = (fd: FormData, k: string) =>
  typeof fd.get(k) === "string" ? (fd.get(k) as string) : "";

async function agent() {
  const user = await requirePermission("support.edit");
  return { user, ctx: await requestContext() };
}
async function quality() {
  const user = await requirePermission("quality.edit");
  return { user, ctx: await requestContext() };
}
const inbox = <R extends { ok: boolean }>(r: R) => {
  if (r.ok) revalidatePath("/admin/support");
  return r;
};
const qc = <R extends { ok: boolean }>(r: R) => {
  if (r.ok) revalidatePath("/admin/quality", "layout");
  return r;
};

export async function replyAction(input: z.input<typeof replySchema>) {
  const { user, ctx } = await agent();
  return inbox(await replyToTicket(user, input, ctx));
}
export async function updateTicketAction(input: z.input<typeof updateSchema>) {
  const { user, ctx } = await agent();
  return inbox(await updateTicket(user, input, ctx));
}
export async function bookRecleanAction(
  ticketId: string,
  input: { date: string; overrideReason?: string },
) {
  const { user, ctx } = await agent();
  const p = z
    .object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
      overrideReason: z.string().trim().max(300).optional(),
    })
    .safeParse(input);
  if (!p.success) return { ok: false as const, error: p.error.issues[0]?.message ?? "Pick a date" };
  const r = await bookRecleanFromTicket(user, String(ticketId), p.data, ctx);
  if (r.ok) revalidatePath("/admin/schedule");
  return inbox(r);
}
export async function offerCreditAction(ticketId: string, amountCents: number, reason: string) {
  const { user, ctx } = await agent();
  const p = z
    .object({
      amountCents: z.number().int().positive("Enter an amount").max(100_000),
      reason: z.string().trim().min(3, "Give a reason").max(200),
    })
    .safeParse({ amountCents, reason });
  if (!p.success)
    return { ok: false as const, error: p.error.issues[0]?.message ?? "Check the credit" };
  return inbox(await offerCredit(user, String(ticketId), p.data.amountCents, p.data.reason, ctx));
}
export async function logCallAction(input: z.input<typeof callSchema>) {
  const { user, ctx } = await agent();
  return inbox(await logCall(user, input, ctx));
}

// ── Settings (SLA + canned replies) ─────────────────────────────────────────────────────────────
export async function saveSlaAction(raw: unknown) {
  const user = await requirePermission("settings.manage");
  const r = await saveSlaPolicy(user, raw);
  if (r.ok) revalidatePath("/admin/settings/support");
  return r;
}
export async function saveCannedAction(raw: unknown) {
  const { user } = await agent();
  const r = await saveCannedReply(user, raw);
  if (r.ok) revalidatePath("/admin/settings/support");
  return r;
}
export async function deleteCannedAction(id: string) {
  const { user } = await agent();
  const r = await deleteCannedReply(user, String(id));
  if (r.ok) revalidatePath("/admin/settings/support");
  return r;
}

// ── Quality ─────────────────────────────────────────────────────────────────────────────────────
export async function saveChecklistAction(input: z.input<typeof templateSchema>) {
  const { user, ctx } = await quality();
  return qc(await saveTemplate(user, input, ctx));
}
export async function archiveChecklistAction(id: string) {
  const { user, ctx } = await quality();
  return qc(await archiveTemplate(user, uuidArg(id), ctx));
}
export async function customiseChecklistAction(propertyId: string) {
  const { user, ctx } = await quality();
  const r = await customiseForProperty(user, uuidArg(propertyId), ctx);
  if (r.ok) revalidatePath("/admin/clients", "layout");
  return qc(r);
}
export async function resetChecklistAction(propertyId: string) {
  const { user, ctx } = await quality();
  const r = await resetPropertyChecklist(user, uuidArg(propertyId), ctx);
  if (r.ok) revalidatePath("/admin/clients", "layout");
  return qc(r);
}
export async function createInspectionAction(fd: FormData) {
  const { user, ctx } = await quality();
  let results: unknown = [];
  try {
    results = JSON.parse(str(fd, "results") || "[]");
  } catch {
    return { ok: false as const, error: "Check the tasks." };
  }
  const score = str(fd, "score");
  return qc(
    await createInspection(
      user,
      {
        jobId: str(fd, "jobId"),
        results: results as never,
        score: score === "" ? undefined : Number(score),
        notes: str(fd, "notes"),
      },
      await files(fd, "photos"),
      ctx,
    ),
  );
}
export async function createIncidentAction(fd: FormData) {
  const { user, ctx } = await quality();
  const r = await createIncident(
    user,
    {
      type: str(fd, "type") as "DAMAGE",
      description: str(fd, "description"),
      occurredOn: str(fd, "occurredOn"),
      jobId: str(fd, "jobId"),
      ticketId: str(fd, "ticketId"),
      estimatedCost: str(fd, "estimatedCost"),
    },
    await files(fd, "photos"),
    ctx,
  );
  if (r.ok) revalidatePath("/admin/support");
  return qc(r);
}
export async function updateIncidentAction(id: string, fd: FormData) {
  const { user, ctx } = await quality();
  return qc(
    await updateIncident(
      user,
      String(id),
      {
        status: str(fd, "status") as "OPEN",
        claimStatus: str(fd, "claimStatus") as "NOT_FILED",
        insurer: str(fd, "insurer"),
        insuranceClaimNumber: str(fd, "insuranceClaimNumber"),
        estimatedCost: str(fd, "estimatedCost"),
        settledCost: str(fd, "settledCost"),
        resolution: str(fd, "resolution"),
      },
      await files(fd, "photos"),
      ctx,
    ),
  );
}
