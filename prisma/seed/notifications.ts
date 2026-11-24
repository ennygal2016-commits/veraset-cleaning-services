/** In-app notifications for office users, linked to real seeded records (admin bell). Runs last. */
import type { PrismaClient } from "@prisma/client";

export async function seedNotifications(db: PrismaClient) {
  const users = await db.user.findMany({
    where: { roles: { some: { role: { key: { in: ["OWNER", "OFFICE_MANAGER"] } } } } },
    select: { id: true },
  });
  const [lead, ticket, invoice, job, doc] = await Promise.all([
    db.lead.findFirst({ where: { status: "NEW" }, orderBy: { createdAt: "desc" } }),
    db.ticket.findFirst({
      where: { status: { in: ["OPEN", "IN_PROGRESS"] } },
      orderBy: { createdAt: "desc" },
    }),
    db.invoice.findFirst({ where: { status: "OVERDUE" }, include: { client: true } }),
    db.job.findFirst({
      where: {
        status: { in: ["CONFIRMED", "REQUESTED"] },
        assignments: { none: {} },
        windowStart: { gt: new Date() },
      },
      orderBy: { windowStart: "asc" },
    }),
    db.staffDocument.findFirst({
      where: { expiresOn: { not: null } },
      orderBy: { expiresOn: "asc" },
      include: { staff: true },
    }),
  ]);
  const ago = (h: number) => new Date(Date.now() - h * 3_600_000);
  const items = [
    lead && {
      subject: `New quote request: ${lead.firstName} ${lead.lastName ?? ""}`.trim(),
      body: "From the website contact form · respond within 4 business hours",
      entityType: "Lead",
      entityId: lead.id,
      at: ago(0.5),
      read: false,
    },
    ticket && {
      subject: `New ticket T-${ticket.number}: ${ticket.subject}`,
      body: `Priority ${ticket.priority.toLowerCase()}`,
      entityType: "Ticket",
      entityId: ticket.id,
      at: ago(2),
      read: false,
    },
    job && {
      subject: `Unassigned booking J-${job.number}`,
      body: "Booked online — assign a team",
      entityType: "Job",
      entityId: job.id,
      at: ago(5),
      read: false,
    },
    invoice && {
      subject: `Invoice ${invoice.number} is overdue`,
      body: `${invoice.client.displayName} — reminder sent automatically`,
      entityType: "Invoice",
      entityId: invoice.id,
      at: ago(26),
      read: true,
    },
    doc && {
      subject: `Document expiring: ${doc.staff.firstName} ${doc.staff.lastName}`,
      body: doc.name,
      entityType: "Staff",
      entityId: doc.staffId,
      at: ago(50),
      read: true,
    },
  ].filter((x): x is NonNullable<typeof x> => Boolean(x));
  await db.notification.createMany({
    data: users.flatMap((u) =>
      items.map((n) => ({
        channel: "IN_APP" as const,
        status: "SENT" as const,
        userId: u.id,
        subject: n.subject,
        body: n.body,
        entityType: n.entityType,
        entityId: n.entityId,
        sentAt: n.at,
        createdAt: n.at,
        readAt: n.read ? n.at : null,
      })),
    ),
  });
}
