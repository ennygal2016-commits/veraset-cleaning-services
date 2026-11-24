/**
 * Development seed (`pnpm db:seed`). Realistic Greater Sudbury sample data for every module.
 *
 * Idempotent by reset: wipes all tables (never in production) and rebuilds deterministically,
 * so re-running gives the same data. Times are generated relative to "today" in America/Toronto.
 */
import { PrismaClient } from "@prisma/client";

import { hashPassword } from "../src/server/auth/password";

import { seedBilling } from "./seed/billing";
import { seedClients } from "./seed/clients";
import { seedBlog } from "./seed/blog";
import { seedContent } from "./seed/content";
import { seedInventory } from "./seed/inventory";
import { seedJobs } from "./seed/jobs";
import { DOMAIN, seedPeople } from "./seed/people";
import { seedReference } from "./seed/reference";
import { seedReferrals, seedSales } from "./seed/sales";
import { seedNotifications } from "./seed/notifications";
import { seedPortalDemo } from "./seed/portal-demo";
import { seedClientsDemo } from "./seed/clients-demo";
import { seedScheduleDemo } from "./seed/schedule-demo";
import { seedHrDemo } from "./seed/hr-demo";
import { seedStaffAppDemo } from "./seed/staff-app-demo";
import { seedSupportDemo } from "./seed/support-demo";
import { seedSupport } from "./seed/support";
import { seedMarketing } from "./seed/marketing";

const DEV_PASSWORD = process.env.SEED_PASSWORD ?? "Brightnest-dev-2026!";

const db = new PrismaClient();

async function reset() {
  const tables = await db.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  await db.$executeRawUnsafe(
    `TRUNCATE ${tables.map((t) => `"public"."${t.tablename}"`).join(", ")} RESTART IDENTITY CASCADE`,
  );
  // Human-facing numbers start somewhere that looks lived-in.
  await db.$executeRawUnsafe(`ALTER SEQUENCE "Job_number_seq" RESTART WITH 1001`);
  await db.$executeRawUnsafe(`ALTER SEQUENCE "Client_number_seq" RESTART WITH 1001`);
  await db.$executeRawUnsafe(`ALTER SEQUENCE "Lead_number_seq" RESTART WITH 101`);
  await db.$executeRawUnsafe(`ALTER SEQUENCE "Ticket_number_seq" RESTART WITH 501`);
}

async function main() {
  if (process.env.NODE_ENV === "production")
    throw new Error("Refusing to seed a production database.");
  if (!process.env.ENCRYPTION_KEY)
    throw new Error("ENCRYPTION_KEY must be set (see .env.example).");

  const started = Date.now();
  await reset();
  const passwordHash = await hashPassword(DEV_PASSWORD);

  const ref = await seedReference(db);
  const people = await seedPeople(db, ref, passwordHash);
  const { clients, plans } = await seedClients(
    db,
    {
      zones: ref.zones,
      cities: ref.cities,
      roles: ref.roles,
      services: ref.services,
      teams: people.teams,
      staff: people.staff,
    },
    passwordHash,
  );
  const sales = await seedSales(db, {
    officeUserId: people.office.id,
    services: ref.services,
    anyClientId: clients[14]!.id,
  });
  await seedReferrals(
    db,
    clients.map((c) => c.id),
  );

  const jobs = await seedJobs(db, {
    clients,
    plans,
    services: ref.services,
    teams: people.teams,
    staffLeads: new Set(people.staff.filter((s) => s.lead).map((s) => s.id)),
    checklists: ref.checklists,
    addOns: ref.addOns,
    promoId: sales.promoId,
  });
  const invoices = await seedBilling(db, jobs, people.finance.id, ref.services);
  const support = await seedSupport(db, jobs, {
    officeUserId: people.office.id,
    services: ref.services,
    checklists: ref.checklists,
  });
  const inventory = await seedInventory(db, {
    staffIds: people.staff.map((s) => s.id),
    jobId: jobs.find((j) => j.status === "PAID")!.id,
  });

  await seedPortalDemo(db);
  await seedNotifications(db);
  await seedClientsDemo(db, { officeUserId: people.office.id });
  await seedScheduleDemo(db);
  await seedHrDemo(db, { officeUserId: people.office.id });
  await seedStaffAppDemo(db, { officeUserId: people.office.id });
  await seedSupportDemo(db, { officeUserId: people.office.id });
  await seedContent(db, ref.services);
  const posts = await seedBlog(db);
  await seedMarketing(db, { officeUserId: people.office.id, firstClientId: clients[0]!.id });

  await db.auditLog.create({
    data: {
      actorType: "SYSTEM",
      action: "CREATE",
      entityType: "Seed",
      after: { jobs: jobs.length, clients: clients.length },
      reason: "pnpm db:seed",
    },
  });

  // ─── Summary ────────────────────────────────────────────────────────────────
  const statusCounts = await db.job.groupBy({
    by: ["status"],
    _count: true,
    orderBy: { status: "asc" },
  });
  const counts = {
    cities: await db.city.count(),
    zones: await db.serviceZone.count(),
    services: await db.service.count(),
    addOns: await db.addOn.count(),
    pricingRules: await db.pricingRule.count(),
    users: await db.user.count(),
    staff: await db.staff.count(),
    clients: await db.client.count(),
    properties: await db.property.count(),
    plans: await db.recurringPlan.count(),
    jobs: await db.job.count(),
    invoices: await db.invoice.count(),
    payments: await db.payment.count(),
    leads: await db.lead.count(),
    tickets: support.tickets,
    reviews: support.reviews,
    faqs: await db.faq.count(),
    inventoryItems: inventory.items,
    equipment: inventory.equipment,
    keys: await db.keyRecord.count(),
    cmsPages: await db.cmsPage.count(),
    blogPosts: posts,
  };

  console.log(
    "\nSeeded Brightnest sample data in",
    ((Date.now() - started) / 1000).toFixed(1),
    "s",
  );
  console.table(counts);
  console.log("Jobs by status:", Object.fromEntries(statusCounts.map((s) => [s.status, s._count])));
  console.log("Invoices by status:", invoices);

  const staffLogins = people.staff.map(
    (s) => `  ${s.email.padEnd(36)} ${s.lead ? "Team lead" : "Cleaner"} (${s.team})`,
  );
  console.log(`
Dev logins — password for every account: ${DEV_PASSWORD}
  owner@${DOMAIN.padEnd(30)} Owner
  office@${DOMAIN.padEnd(29)} Office manager
  finance@${DOMAIN.padEnd(28)} Finance
${staffLogins.join("\n")}
  priya.shah@example.com               Client (portal; bi-weekly plan, Thu 9–11)
  daniel.okafor@example.com            Client (portal)
  sofia.rossi@example.com              Client (portal)
  accounts@danforthfamilyde.example.com      Commercial client (2 locations, quote to sign)
  site.manager@danforthfamilyde.example.com  Client contact (one location)
`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
