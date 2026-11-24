/**
 * Clients-module demo data (runs after portal-demo): notes (one pinned), a file, an SMS in the
 * activity feed, an access code to reveal, an open deletion request, commercial locations with
 * their own checklist + billing contact, a restricted site contact, and a shared saved view.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import type { PrismaClient } from "@prisma/client";

import { encrypt } from "../../src/server/crypto";

// Smallest valid PDF: enough for the magic-byte check and a browser preview.
const PDF = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

export async function seedClientsDemo(db: PrismaClient, ctx: { officeUserId: string }) {
  const priya = await db.client.findFirst({
    where: { email: "priya.shah@example.com" },
    include: { properties: { orderBy: { createdAt: "asc" } }, contacts: true },
  });
  if (priya) {
    await db.clientNote.createMany({
      data: [
        {
          clientId: priya.id,
          body: "Prefers Maria's team. Cat (Miso) hides under the bed — don't move him.",
          pinned: true,
          authorId: ctx.officeUserId,
          createdAt: new Date(Date.now() - 20 * 86_400_000),
        },
        {
          clientId: priya.id,
          body: "Asked about adding inside-oven cleaning every second visit. Quoted $45.",
          authorId: ctx.officeUserId,
          createdAt: new Date(Date.now() - 6 * 86_400_000),
        },
      ],
    });
    const key = `clients/${priya.id}/seed-cleaning-agreement.pdf`;
    await mkdir(path.dirname(path.join(process.cwd(), ".uploads", key)), { recursive: true });
    await writeFile(path.join(process.cwd(), ".uploads", key), PDF);
    await db.clientFile.create({
      data: {
        clientId: priya.id,
        name: "Cleaning agreement (signed).pdf",
        storageKey: key,
        contentType: "application/pdf",
        sizeBytes: PDF.byteLength,
        uploadedById: ctx.officeUserId,
      },
    });
    const home = priya.properties[0];
    if (home)
      await db.property.update({
        where: { id: home.id },
        data: {
          entryMethod: "LOCKBOX",
          accessCodeEnc: encrypt("2580", "Property.accessCode"),
          alarmCodeEnc: encrypt("1947#", "Property.alarmCode"),
          accessNotesEnc: encrypt(
            "Lockbox on the side gate, left of the recycling bins.",
            "Property.accessNotes",
          ),
        },
      });
    const contact = priya.contacts.find((c) => c.isPrimary) ?? priya.contacts[0];
    await db.notification.create({
      data: {
        channel: "SMS",
        status: "SENT",
        userId: contact?.userId ?? null,
        toAddress: priya.phone,
        body: "Hi Priya, Maria's team is on the way and will arrive by 9:30. — Brightnest",
        entityType: "Client",
        entityId: priya.id,
        sentAt: new Date(Date.now() - 2 * 86_400_000),
        createdAt: new Date(Date.now() - 2 * 86_400_000),
      },
    });
  }

  // A client who asked to be deleted (PIPEDA request open) — try export + anonymise on them.
  const leaving = await db.client.findFirst({ where: { email: "sofia.rossi@example.com" } });
  if (leaving)
    await db.privacyRequest.create({
      data: {
        type: "DELETION",
        clientId: leaving.id,
        email: leaving.email!,
        details: "Moving abroad; please delete my account and data.",
        dueAt: new Date(Date.now() + 25 * 86_400_000),
      },
    });

  // Commercial: each location gets its own checklist; the second location bills a different contact.
  const commercial = await db.client.findFirst({
    where: { email: { startsWith: "accounts@" }, type: "COMMERCIAL" },
    include: { properties: { orderBy: { createdAt: "asc" } }, contacts: true },
  });
  const office = await db.checklistTemplate.findFirst({
    where: { name: { contains: "Office", mode: "insensitive" } },
  });
  if (commercial && commercial.properties.length >= 2) {
    const ap = await db.contact.create({
      data: {
        clientId: commercial.id,
        firstName: "Marcus",
        lastName: "Lee",
        title: "Accounts payable",
        email: `ap@${commercial.email!.split("@")[1]}`,
        isBilling: true,
      },
    });
    await db.property.update({
      where: { id: commercial.properties[0]!.id },
      data: { checklistTemplateId: office?.id ?? null },
    });
    await db.property.update({
      where: { id: commercial.properties[1]!.id },
      data: { checklistTemplateId: office?.id ?? null, billingContactId: ap.id },
    });
  }

  await db.savedView.create({
    data: {
      userId: ctx.officeUserId,
      module: "clients",
      name: "Commercial with balance",
      query: "type=COMMERCIAL&balance=1",
      shared: true,
    },
  });
}
