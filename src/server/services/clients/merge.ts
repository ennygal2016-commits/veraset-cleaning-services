/**
 * Merge duplicate clients. Every row that references the duplicate (any foreign key to Client.id,
 * discovered from the database so new relations are never missed) is moved to the survivor in one
 * transaction; the duplicate is soft-deleted with mergedIntoId. Both sides are audited.
 */
import "server-only";

import { Prisma } from "@prisma/client";

import { can } from "@/server/auth/can";
import { db } from "@/server/db";
import { logAudit } from "@/server/services/audit";

import { DENIED, isId, type Actor, type Ctx, type Result } from "./edit";
import { mergeBlocker, mergeFields } from "./merge-rules";

type Tx = Prisma.TransactionClient;

/** (table, column) pairs with a foreign key to "Client"."id" in the current schema. */
export async function clientForeignKeys(tx: Tx | typeof db = db) {
  return tx.$queryRaw<{ table: string; column: string }[]>`
    SELECT kcu.table_name AS "table", kcu.column_name AS "column"
    FROM information_schema.table_constraints tc
    JOIN information_schema.key_column_usage kcu ON kcu.constraint_name = tc.constraint_name AND kcu.table_schema = tc.table_schema
    JOIN information_schema.constraint_column_usage ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
    WHERE tc.constraint_type = 'FOREIGN KEY' AND ccu.table_name = 'Client' AND ccu.column_name = 'id' AND tc.table_schema = current_schema()
    ORDER BY 1, 2`;
}

const ident = (s: string) => {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(s)) throw new Error(`Unsafe identifier ${s}`);
  return `"${s}"`;
};

export async function mergeClients(
  user: Actor,
  survivorId: string,
  duplicateId: string,
  ctx: Ctx = {},
): Promise<Result<{ moved: Record<string, number> }>> {
  if (!can(user, "clients.edit") || !isId(survivorId) || !isId(duplicateId)) return DENIED;
  const [survivor, duplicate] = await Promise.all([
    db.client.findUnique({ where: { id: survivorId } }),
    db.client.findUnique({ where: { id: duplicateId } }),
  ]);
  const blocked = mergeBlocker(survivor, duplicate);
  if (blocked) return { ok: false, error: blocked };
  const s = survivor!;
  const d = duplicate!;

  const moved = await db.$transaction(
    async (tx) => {
      const counts: Record<string, number> = {};
      // Unique (clientId, propertyId, staffId): drop the duplicate's preferences the survivor already has.
      await tx.$executeRaw`DELETE FROM "CleanerPreference" dp USING "CleanerPreference" sp
        WHERE dp."clientId" = ${duplicateId}::uuid AND sp."clientId" = ${survivorId}::uuid AND dp."staffId" = sp."staffId" AND dp."propertyId" IS NOT DISTINCT FROM sp."propertyId"`;
      // The survivor keeps its primary contact.
      await tx.contact.updateMany({ where: { clientId: duplicateId }, data: { isPrimary: false } });
      // Free the unique Stripe id before it may be copied onto the survivor.
      if (d.stripeCustomerId)
        await tx.client.update({ where: { id: duplicateId }, data: { stripeCustomerId: null } });
      for (const fk of await clientForeignKeys(tx)) {
        const n = await tx.$executeRawUnsafe(
          `UPDATE ${ident(fk.table)} SET ${ident(fk.column)} = $1::uuid WHERE ${ident(fk.column)} = $2::uuid`,
          survivorId,
          duplicateId,
        );
        if (n) counts[`${fk.table}.${fk.column}`] = n;
      }
      await tx.client.update({
        where: { id: survivorId },
        data: {
          ...mergeFields(s, d),
          ...(s.status === "LEAD" && d.status !== "LEAD" ? { status: d.status } : {}),
          createdAt: s.createdAt < d.createdAt ? s.createdAt : d.createdAt,
        },
      });
      await tx.client.update({
        where: { id: duplicateId },
        data: { deletedAt: new Date(), mergedIntoId: survivorId, creditBalanceCents: 0, tags: [] },
      });
      await logAudit(
        {
          actor: { id: user.id },
          action: "UPDATE",
          entity: "Client",
          entityId: survivorId,
          after: { mergedFrom: duplicateId, mergedFromNumber: d.number, moved: counts },
          reason: `Merged duplicate client #${d.number} (${d.displayName})`,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
      await logAudit(
        {
          actor: { id: user.id },
          action: "DELETE",
          entity: "Client",
          entityId: duplicateId,
          before: { displayName: d.displayName, email: d.email, phone: d.phone, status: d.status },
          after: { mergedIntoId: survivorId },
          reason: `Merged into client #${s.number}`,
          ip: ctx.ip,
          userAgent: ctx.userAgent,
        },
        tx,
      );
      return counts;
    },
    { timeout: 30_000 },
  );
  return { ok: true, moved };
}

/** Candidate duplicates for the merge picker: same email, same phone or very similar name. */
export async function duplicateCandidates(clientId: string) {
  const c = await db.client.findUnique({
    where: { id: clientId },
    select: { email: true, phone: true, displayName: true },
  });
  if (!c) return [];
  const rows = await db.$queryRaw<
    {
      id: string;
      number: number;
      displayName: string;
      email: string | null;
      phone: string | null;
      why: string;
    }[]
  >`
    SELECT id, number, "displayName", email, phone,
      CASE WHEN ${c.email}::text IS NOT NULL AND lower(email) = lower(${c.email}::text) THEN 'Same email'
           WHEN ${c.phone}::text IS NOT NULL AND phone = ${c.phone}::text THEN 'Same phone'
           ELSE 'Similar name' END AS why
    FROM "Client"
    WHERE "deletedAt" IS NULL AND id <> ${clientId}::uuid AND (
      (${c.email}::text IS NOT NULL AND lower(email) = lower(${c.email}::text)) OR
      (${c.phone}::text IS NOT NULL AND phone = ${c.phone}::text) OR
      similarity("displayName", ${c.displayName}) > 0.55)
    ORDER BY 6, "displayName" LIMIT 10`;
  return rows;
}
