import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { StaffMessageReply } from "@/components/admin/staff/staff-message-reply";
import { StaffSections } from "@/components/admin/staff/staff-sections";
import { PageHeader } from "@/components/ui/page-header";
import { cn } from "@/lib/utils";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { officeThread, staffSectionCounts } from "@/server/services/staff-app/messages";

export const metadata = { title: "Staff messages" };
const when = (d: Date) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(d);

/** One cleaner's thread; opening it marks their messages read. "/new?staff=id" picks a person. */
export default async function StaffThread({
  params,
  searchParams,
}: {
  params: Promise<{ staffId: string }>;
  searchParams: Promise<{ staff?: string }>;
}) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff/messages" });
  const { staffId } = await params;
  if (staffId === "new") {
    const pick = (await searchParams).staff;
    redirect(
      pick && /^[0-9a-f-]{36}$/i.test(pick)
        ? `/admin/staff/messages/${pick}`
        : "/admin/staff/messages",
    );
  }
  if (!/^[0-9a-f-]{36}$/i.test(staffId)) notFound();
  const staff = await db.staff.findFirst({
    where: { id: staffId, deletedAt: null },
    select: { id: true, firstName: true, preferredName: true, lastName: true },
  });
  if (!staff) notFound();
  const [messages, counts] = await Promise.all([officeThread(staffId), staffSectionCounts()]);
  const name = `${staff.preferredName ?? staff.firstName} ${staff.lastName}`;
  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="Staff & HR" description={`Conversation with ${name}`} />
      <StaffSections {...counts} />
      <section
        aria-labelledby="thread-h"
        className="mx-auto flex w-full max-w-2xl flex-col gap-3 rounded-card-admin border border-line bg-surface p-5 shadow-card"
      >
        <div className="flex items-center justify-between">
          <h2 id="thread-h" className="font-display text-lg font-bold text-ink">
            {name}
          </h2>
          <Link
            href={`/admin/staff/${staff.id}`}
            className="text-sm font-semibold text-green underline"
          >
            Profile
          </Link>
        </div>
        <ol className="flex flex-col gap-2" aria-label="Messages">
          {messages.map((m) => (
            <li
              key={m.id}
              className={cn(
                "max-w-[80%] rounded-2xl px-4 py-2.5",
                m.fromOffice
                  ? "self-end bg-green text-on-ink"
                  : "self-start border border-line bg-ground",
              )}
            >
              <p className="sr-only">{m.fromOffice ? "Office" : name}:</p>
              <p className="text-[15px] whitespace-pre-line">{m.body}</p>
              <p
                className={cn(
                  "mt-0.5 text-[11px]",
                  m.fromOffice ? "text-on-ink" : "text-ink-muted",
                )}
              >
                {when(m.createdAt)}
                {m.fromOffice && m.readAt ? " · read" : ""}
              </p>
            </li>
          ))}
          {!messages.length && <li className="text-ink-2">No messages yet.</li>}
        </ol>
        {can(user, "staff.edit") && <StaffMessageReply staffId={staff.id} />}
      </section>
    </div>
  );
}
