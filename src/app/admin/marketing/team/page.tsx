import { TeamManager } from "@/components/admin/marketing/team-manager";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";

export const metadata = { title: "Team bios" };

export default async function TeamPage() {
  const user = await requirePermission("cms.view");
  const rows = await db.teamBio.findMany({
    where: { deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
  });
  return (
    <TeamManager
      editable={can(user, "cms.edit")}
      rows={rows.map((t) => ({
        id: t.id,
        name: t.name,
        role: t.role,
        bio: t.bio,
        photoId: t.photoId,
        status: t.status,
        publishedAt: t.publishedAt?.toISOString() ?? null,
      }))}
    />
  );
}
