import { MediaLibrary } from "@/components/admin/marketing/media-library";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listMedia } from "@/server/services/marketing/media";

export const metadata = { title: "Media library" };

export default async function MediaPage() {
  const user = await requirePermission("cms.view");
  const rows = await listMedia();
  return (
    <MediaLibrary
      editable={can(user, "cms.edit")}
      rows={rows.map((m) => ({
        id: m.id,
        filename: m.filename,
        alt: m.alt,
        width: m.width,
        height: m.height,
        sizeKb: Math.max(1, Math.round(m.sizeBytes / 1024)),
      }))}
    />
  );
}
