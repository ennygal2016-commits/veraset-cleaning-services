import { notFound } from "next/navigation";

import { JobView } from "@/components/staff/app/job-view";
import { requireUser } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { signedReadUrl } from "@/server/integrations/storage";
import { getStaffToday } from "@/server/services/staff-app/today";

export const metadata = { title: "Visit" };

/** Job screen for one of today's visits (data from the Today snapshot so it also works offline). */
export default async function StaffJob({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser();
  const today = await getStaffToday(user.id);
  if (!today || !today.jobs.some((j) => j.id === id)) notFound();
  const photos = await db.jobPhoto.findMany({
    where: { jobId: id, deletedAt: null, kind: { in: ["BEFORE", "AFTER"] } },
    orderBy: { createdAt: "asc" },
    take: 16,
    select: { id: true, kind: true, storageKey: true },
  });
  const serverPhotos = await Promise.all(
    photos.map(async (p) => ({
      id: p.id,
      kind: p.kind,
      url: await signedReadUrl(p.storageKey, 3600),
    })),
  );
  return <JobView initial={today} jobId={id} serverPhotos={serverPhotos} />;
}
