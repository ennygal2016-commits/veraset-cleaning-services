import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";

import { InspectionForm } from "@/components/staff/app/inspection-form";
import { requirePermission } from "@/server/auth/current-user";
import { teamDay } from "@/server/services/staff-app/team";

export const metadata = { title: "Inspection" };

/** Supervisor inspection for one of the team's visits today. */
export default async function Inspect({ params }: { params: Promise<{ jobId: string }> }) {
  const user = await requirePermission("quality.edit", { resource: "/staff/team" });
  const { jobId } = await params;
  const data = await teamDay(user);
  const job = data?.jobs.find((j) => j.id === jobId);
  if (!job) notFound();
  return (
    <div className="flex flex-col gap-4">
      <Link
        href="/staff/team"
        className="-mb-2 inline-flex min-h-11 items-center gap-1 self-start font-semibold text-green"
      >
        <ChevronLeft aria-hidden className="size-5" /> My team
      </Link>
      <h2 className="font-display text-2xl font-bold text-ink">Inspect J-{job.number}</h2>
      <p className="text-[15px] text-ink-2">
        {job.client.displayName} · {job.property.line1}
      </p>
      <InspectionForm
        jobId={job.id}
        tasks={job.checklistResults.map((t) => ({ id: t.id, room: t.room, label: t.label }))}
      />
    </div>
  );
}
