import { FilesPanel, NotesPanel } from "@/components/admin/clients/notes-files";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { db } from "@/server/db";
import { getNotesAndFiles } from "@/server/services/clients/profile";

export const metadata = { title: "Client notes & files" };

export default async function ClientNotes({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("clients.view", { resource: "/admin/clients" });
  const { id } = await params;
  const [{ notes, files }, client] = await Promise.all([
    getNotesAndFiles(id),
    db.client.findUnique({ where: { id }, select: { notes: true, anonymisedAt: true } }),
  ]);
  const canEdit = can(user, "clients.edit") && !client?.anonymisedAt;
  return (
    <div className="grid items-start gap-5 lg:grid-cols-2">
      <div className="flex flex-col gap-5">
        {client?.notes && (
          <p className="rounded-card-admin border border-line bg-surface p-4 text-[15px] whitespace-pre-line text-ink-2">
            <span className="block text-xs font-semibold tracking-[0.06em] text-ink-muted uppercase">
              Profile notes
            </span>
            {client.notes}
          </p>
        )}
        <NotesPanel
          clientId={id}
          canEdit={canEdit}
          notes={notes.map((n) => ({
            id: n.id,
            body: n.body,
            pinned: n.pinned,
            author: n.author,
            at: n.createdAt.toISOString(),
          }))}
        />
      </div>
      <FilesPanel
        clientId={id}
        canEdit={canEdit}
        files={files.map((f) => ({
          id: f.id,
          name: f.name,
          sizeBytes: f.sizeBytes,
          contentType: f.contentType,
          at: f.createdAt.toISOString(),
        }))}
      />
    </div>
  );
}
