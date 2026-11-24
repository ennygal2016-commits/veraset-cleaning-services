import { Card } from "@/components/admin/clients/card";
import { DocumentRowActions, DocumentUpload } from "@/components/admin/staff/hr-forms";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { addDaysYmd, torontoYmd } from "@/server/services/pricing-time";
import { REQUIRED_DOCS } from "@/server/services/staff/directory";
import { DOC_LABEL } from "@/server/services/staff/hr";
import { getStaffProfile } from "@/server/services/staff/profile";

export const metadata = { title: "Staff documents" };

export default async function StaffDocuments({ params }: { params: Promise<{ id: string }> }) {
  const user = await requirePermission("staff.view", { resource: "/admin/staff" });
  const s = (await getStaffProfile((await params).id))!;
  const today = torontoYmd(new Date());
  const canEdit = can(user, "staff.edit");
  const missing = REQUIRED_DOCS[s.employmentType].filter(
    (t) => !s.documents.some((d) => d.type === t),
  );
  return (
    <div className="flex flex-col gap-5">
      {missing.length > 0 && (
        <p className="rounded-card-admin border border-coral bg-coral-tint p-3 text-[15px] text-coral">
          Missing required: {missing.map((m) => DOC_LABEL[m]).join(", ")}
        </p>
      )}
      <Card title="Documents">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <caption className="sr-only">Staff documents</caption>
            <thead className="text-xs tracking-[0.06em] text-ink-muted uppercase">
              <tr>
                {["Type", "Name", "Issued", "Expires", "File", "Verified", ""].map((h) => (
                  <th key={h} scope="col" className="py-2 pr-3 font-semibold">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {s.documents.map((d) => {
                const exp = d.expiresOn?.toISOString().slice(0, 10) ?? null;
                const expired = exp && exp < today;
                const expiring = exp && !expired && exp <= addDaysYmd(today, 30);
                return (
                  <tr key={d.id} data-document={d.id}>
                    <td className="py-2 pr-3 font-semibold">{DOC_LABEL[d.type] ?? d.type}</td>
                    <td className="pr-3">{d.name}</td>
                    <td className="pr-3">{d.issuedOn?.toISOString().slice(0, 10) ?? "—"}</td>
                    <td
                      className={
                        expired
                          ? "pr-3 font-semibold text-coral"
                          : expiring
                            ? "pr-3 font-semibold text-sun-ink"
                            : "pr-3"
                      }
                    >
                      {exp ?? "No expiry"}
                      {expired ? " · expired" : expiring ? " · expiring" : ""}
                      {d.reminded7At ? (
                        <span className="block text-xs font-normal text-ink-muted">
                          7-day reminder sent
                        </span>
                      ) : d.reminded30At ? (
                        <span className="block text-xs font-normal text-ink-muted">
                          30-day reminder sent
                        </span>
                      ) : null}
                    </td>
                    <td className="pr-3">
                      {d.storageKey ? (
                        <a
                          className="text-green underline"
                          href={`/admin/staff/${s.id}/documents/${d.id}`}
                        >
                          Download
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="pr-3">{d.verifiedAt ? "Yes" : "No"}</td>
                    <td className="py-1">
                      {canEdit && (
                        <DocumentRowActions
                          staffId={s.id}
                          docId={d.id}
                          verified={Boolean(d.verifiedAt)}
                          expiring={Boolean(expiring)}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
              {!s.documents.length && (
                <tr>
                  <td colSpan={7} className="py-6 text-center text-ink-2">
                    No documents yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>
      {canEdit && (
        <Card title="Add a document">
          <DocumentUpload staffId={s.id} />
          <p className="mt-2 text-xs text-ink-muted">
            Reminders go to the staff member 30 and 7 days before expiry (daily at 8 am).
          </p>
        </Card>
      )}
    </div>
  );
}
