/**
 * Phase 18 demo data: contact marketing-consent mirror (from the seeded ConsentRecords), referral
 * codes, team bios, a saved segment and a draft win-back campaign, and the Google review link.
 */
import type { PrismaClient } from "@prisma/client";

export async function seedMarketing(
  db: PrismaClient,
  opts: { officeUserId: string; firstClientId: string },
) {
  // Contact.marketingEmail mirrors the latest MARKETING_EMAIL consent (same rule as the migration backfill).
  await db.$executeRaw`
    UPDATE "Contact" ct SET "marketingEmail" = (x."action" = 'GRANTED'), "marketingEmailAt" = x."occurredAt"
    FROM (
      SELECT DISTINCT ON (ct2."id") ct2."id" AS contact_id, cr."action", cr."occurredAt"
      FROM "Contact" ct2
      JOIN "ConsentRecord" cr ON cr."type" = 'MARKETING_EMAIL'
       AND (cr."contactId" = ct2."id" OR (ct2."email" IS NOT NULL AND lower(cr."email") = lower(ct2."email")))
      ORDER BY ct2."id", cr."occurredAt" DESC
    ) x
    WHERE x.contact_id = ct."id"`;

  await db.client.update({
    where: { id: opts.firstClientId },
    data: { referralCode: "BN-PRIYA25" },
  });

  await db.teamBio.createMany({
    data: [
      {
        name: "Maria Santos",
        role: "Team lead",
        bio: "Maria has led Brightnest teams in the east end since 2019 and trains every new cleaner on our checklists.",
        status: "PUBLISHED",
        publishedAt: new Date(),
        sortOrder: 1,
        createdById: opts.officeUserId,
      },
      {
        name: "Ana Popescu",
        role: "Senior cleaner",
        bio: "Ana specialises in deep cleans and move-outs. Ovens and grout are her favourite before-and-afters.",
        status: "PUBLISHED",
        publishedAt: new Date(),
        sortOrder: 2,
        createdById: opts.officeUserId,
      },
      {
        name: "Office team",
        role: "Scheduling & support",
        bio: "We answer calls, texts and emails Monday to Saturday and make sure every visit runs on time.",
        status: "DRAFT",
        sortOrder: 3,
        createdById: opts.officeUserId,
      },
    ],
  });

  const rules = {
    clientTypes: ["RESIDENTIAL"],
    cityIds: [],
    plan: "none",
    frequencies: [],
    oneTimeOnly: true,
    notSeenDays: 90,
    seenWithinDays: null,
    tags: [],
  };
  const segment = await db.segment.create({
    data: { name: "One-time clients not seen in 90 days", rules, createdById: opts.officeUserId },
  });
  await db.campaign.create({
    data: {
      name: "Win-back: spring refresh",
      subject: "{{contact.firstName}}, ready for another sparkling clean?",
      preheader: "Your next clean is a minute away",
      body: "Hi {{contact.firstName}},\n\nIt's been a while since your last clean with us. Your old time slot might still be open: see your price and book in a minute.\n\nThe Brightnest team",
      ctaLabel: "Book a clean",
      ctaUrl: "/book",
      segmentId: segment.id,
      rules,
      createdById: opts.officeUserId,
    },
  });

  await db.setting.upsert({
    where: { key: "reviews.google" },
    update: {},
    create: {
      key: "reviews.google",
      value: { reviewUrl: "https://g.page/r/brightnest-demo/review" },
      description: "Google review link sent after 5-star ratings",
    },
  });
}
