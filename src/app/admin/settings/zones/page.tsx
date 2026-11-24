import Link from "next/link";

import { ActionButton } from "@/components/admin/marketing/action-button";
import { TableShell, td } from "@/components/admin/marketing/ui";
import { PageHeader } from "@/components/ui/page-header";
import { StatusChip } from "@/components/ui/status-chip";
import { setZoneActiveAction } from "@/server/actions/settings";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listZones } from "@/server/services/settings/zones";

export const metadata = { title: "Service zones" };

export default async function ZonesPage() {
  const user = await requirePermission("settings.view", { resource: "/admin/settings/zones" });
  const canEdit = can(user, "settings.manage");
  const { zones, unmatchedWaitlist } = await listZones();
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="Service zones"
        description="Online booking is only offered inside active zones. Switching a zone off stops new bookings there at once; booked visits stay."
        breadcrumbs={[
          { label: "Admin", href: "/admin" },
          { label: "Settings", href: "/admin/settings" },
          { label: "Zones" },
        ]}
        actions={
          canEdit ? (
            <Link
              href="/admin/settings/zones/new"
              className="inline-flex min-h-11 items-center rounded-pill bg-green px-5 font-semibold text-white hover:bg-green-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-green"
            >
              New zone
            </Link>
          ) : undefined
        }
      />
      <TableShell
        caption="Service zones"
        head={["Zone", "Postal-code prefixes", "Area", "Waitlist", "Clients", "Status", ""]}
        minWidth={860}
        empty={zones.length ? null : "No zones yet."}
      >
        {zones.map((z) => (
          <tr key={z.id} className="border-b border-line last:border-0" data-zone={z.code}>
            <td className={td}>
              <Link
                href={`/admin/settings/zones/${z.id}`}
                className="font-semibold text-ink underline"
              >
                {z.name}
              </Link>
              <div className="text-sm text-ink-2">
                {z.code} · {z.city.name}
              </div>
            </td>
            <td className={`${td} max-w-64 text-sm`}>{z.fsaPrefixes.join(", ") || "—"}</td>
            <td className={`${td} text-sm`}>{z.polygon ? "Drawn" : "—"}</td>
            <td className={`${td} tabular-nums`} data-waitlist={z.waitlist}>
              {z.waitlist}
            </td>
            <td className={`${td} tabular-nums`}>{z._count.properties}</td>
            <td className={td}>
              <StatusChip kind="setting" status={z.active ? "ACTIVE" : "INACTIVE"} />
            </td>
            <td className={`${td} text-right`}>
              {canEdit && (
                <ActionButton
                  label={z.active ? "Deactivate" : "Activate"}
                  tone={z.active ? "danger" : "primary"}
                  srLabel={z.name}
                  confirm={z.active ? `Stop online bookings in ${z.name}?` : undefined}
                  success={z.active ? "Deactivated" : "Activated"}
                  run={setZoneActiveAction.bind(null, z.id, !z.active)}
                />
              )}
            </td>
          </tr>
        ))}
      </TableShell>
      <p className="text-sm text-ink-2">
        Waitlist = people who asked to be told when we serve their postal code (counted per zone by
        prefix). {unmatchedWaitlist} waitlisted postal codes aren&apos;t covered by any zone yet.
      </p>
    </div>
  );
}
