"use server";

/** Clients module server actions: permission gate + request context, then clients/* services. */
import { revalidatePath } from "next/cache";

import { requestContext } from "@/server/auth/request-context";
import { requirePermission } from "@/server/auth/current-user";
import {
  saveContact,
  removeContact,
  revealAccess,
  saveProperty,
  type ContactInput,
  type PropertyAdminInput,
} from "@/server/services/clients/contacts";
import {
  addNote,
  bulkTag,
  createClient,
  deleteFile,
  sendClientSms,
  setPreference,
  updateClient,
  updateNote,
  uploadFile,
  type ClientInput,
} from "@/server/services/clients/edit";
import { commitImport, dryRunImport, type ImportInput } from "@/server/services/clients/import";
import { duplicateCandidates, mergeClients } from "@/server/services/clients/merge";
import { anonymiseClient } from "@/server/services/clients/privacy";
import { deleteView, saveView } from "@/server/services/saved-views";
import { textArg, uuidArg } from "@/lib/validation/args";
import { logAudit } from "@/server/services/audit";

async function editor() {
  return { user: await requirePermission("clients.edit"), ctx: await requestContext() };
}
const refresh = (clientId?: string) => {
  revalidatePath("/admin/clients");
  if (clientId) revalidatePath(`/admin/clients/${clientId}`, "layout");
};
const done = <R extends { ok: boolean }>(r: R, clientId?: string) => {
  if (r.ok) refresh(clientId);
  return r;
};

export async function createClientAction(input: ClientInput) {
  const { user, ctx } = await editor();
  return done(await createClient(user, input, ctx));
}
export async function updateClientAction(id: string, input: ClientInput) {
  const { user, ctx } = await editor();
  return done(await updateClient(user, String(id), input, ctx), String(id));
}
export async function bulkTagAction(input: {
  clientIds: string[];
  tag: string;
  mode: "add" | "remove";
}) {
  const { user, ctx } = await editor();
  return done(await bulkTag(user, input, ctx));
}
export async function addNoteAction(clientId: string, body: string) {
  const { user, ctx } = await editor();
  return done(await addNote(user, String(clientId), String(body), ctx), String(clientId));
}
export async function updateNoteAction(
  clientId: string,
  noteId: string,
  patch: { pinned?: boolean; delete?: boolean },
) {
  const { user, ctx } = await editor();
  return done(
    await updateNote(
      user,
      String(noteId),
      { pinned: Boolean(patch.pinned), delete: Boolean(patch.delete) },
      ctx,
    ),
    String(clientId),
  );
}
export async function uploadFileAction(clientId: string, fd: FormData) {
  const { user, ctx } = await editor();
  const f = fd.get("file");
  if (!(f instanceof File) || !f.size) return { ok: false as const, error: "Choose a file." };
  return done(
    await uploadFile(
      user,
      String(clientId),
      { name: f.name, type: f.type, bytes: new Uint8Array(await f.arrayBuffer()) },
      ctx,
    ),
    String(clientId),
  );
}
export async function deleteFileAction(clientId: string, fileId: string) {
  const { user, ctx } = await editor();
  return done(await deleteFile(user, String(fileId), ctx), String(clientId));
}
export async function sendSmsAction(clientId: string, body: string) {
  const { user, ctx } = await editor();
  const r = await sendClientSms(user, uuidArg(clientId), textArg(body, 480), ctx);
  if (r.ok)
    await logAudit({
      actor: user,
      action: "CREATE",
      entity: "TicketMessage",
      entityId: "ticketId" in r ? String(r.ticketId) : null,
      after: { clientId: uuidArg(clientId), channel: "SMS" },
      ip: ctx.ip,
      userAgent: ctx.userAgent,
    });
  return done(r, uuidArg(clientId));
}
export async function setPreferenceAction(
  clientId: string,
  input: Parameters<typeof setPreference>[2],
) {
  const { user, ctx } = await editor();
  return done(await setPreference(user, String(clientId), input, ctx), String(clientId));
}
export async function saveContactAction(
  clientId: string,
  contactId: string | null,
  input: ContactInput,
) {
  const { user, ctx } = await editor();
  return done(
    await saveContact(user, String(clientId), contactId ? String(contactId) : null, input, ctx),
    String(clientId),
  );
}
export async function removeContactAction(clientId: string, contactId: string) {
  const { user, ctx } = await editor();
  return done(
    await removeContact(user, String(clientId), String(contactId), ctx),
    String(clientId),
  );
}
export async function savePropertyAction(
  clientId: string,
  propertyId: string | null,
  input: PropertyAdminInput,
) {
  const { user, ctx } = await editor();
  return done(
    await saveProperty(user, String(clientId), propertyId ? String(propertyId) : null, input, ctx),
    String(clientId),
  );
}
/** No revalidation: the values are shown once, in place. */
export async function revealAccessAction(propertyId: string) {
  const user = await requirePermission("property.access.reveal");
  return revealAccess(user, String(propertyId), await requestContext());
}
export async function duplicatesAction(clientId: string) {
  await requirePermission("clients.view");
  return duplicateCandidates(uuidArg(clientId));
}
export async function mergeAction(survivorId: string, duplicateId: string) {
  const { user, ctx } = await editor();
  const r = await mergeClients(user, String(survivorId), String(duplicateId), ctx);
  if (r.ok) refresh(String(survivorId));
  return r;
}
export async function anonymiseAction(
  clientId: string,
  input: { confirmName: string; privacyRequestId?: string; reason: string },
) {
  const { user, ctx } = await editor();
  return done(await anonymiseClient(user, String(clientId), input, ctx), String(clientId));
}
export async function importDryRunAction(input: ImportInput) {
  const user = await requirePermission("clients.export");
  return dryRunImport(user, input);
}
export async function importCommitAction(input: ImportInput) {
  const user = await requirePermission("clients.export");
  return done(await commitImport(user, input, await requestContext()));
}
export async function saveViewAction(input: { name: string; query: string; shared: boolean }) {
  const user = await requirePermission("clients.view");
  const r = await saveView(user.id, {
    name: textArg(input?.name, 60),
    query: textArg(input?.query, 2000),
    shared: input?.shared === true,
    module: "clients",
  });
  if (r.ok)
    await logAudit({
      actor: user,
      action: "CREATE",
      entity: "SavedView",
      after: { name: textArg(input?.name, 60), shared: input?.shared === true },
    });
  if (r.ok) revalidatePath("/admin/clients");
  return r;
}
export async function deleteViewAction(id: string) {
  const user = await requirePermission("clients.view");
  const r = await deleteView(user.id, uuidArg(id));
  if (r.ok)
    await logAudit({ actor: user, action: "DELETE", entity: "SavedView", entityId: uuidArg(id) });
  if (r.ok) revalidatePath("/admin/clients");
  return r;
}
