import { ActionButton } from "@/components/admin/marketing/action-button";
import { PromoDialog, type PromoValues } from "@/components/admin/marketing/promo-form";
import { fmtDate, primaryBtn, secondaryBtn, TableShell, td } from "@/components/admin/marketing/ui";
import { deletePromoAction } from "@/server/actions/marketing";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listPromos, promoValueLabel } from "@/server/services/marketing/promos";

export const metadata = { title: "Promo codes" };
const ymd = (d: Date | null) =>
  d ? new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(d) : "";

export default async function PromosPage() {
  const user = await requirePermission("cms.view");
  const edit = can(user, "cms.edit");
  const { rows, services } = await listPromos();
  const now = new Date();
  const names = new Map(services.map((s) => [s.id, s.name]));
  return (
    <div className="flex flex-col gap-4">
      {edit && (
        <PromoDialog
          services={services}
          trigger={
            <button type="button" className={`${primaryBtn} self-start`}>
              New promo code
            </button>
          }
        />
      )}
      <TableShell
        caption="Promo codes"
        head={["Code", "Discount", "Rules", "Used", "Dates", ""]}
        minWidth={900}
        empty={rows.length ? null : "No promo codes yet."}
      >
        {rows.map((p) => {
          const expired = p.expiresAt && p.expiresAt <= now;
          const values: PromoValues = {
            id: p.id,
            code: p.code,
            description: p.description ?? "",
            type: p.type,
            value: String(p.amount / 100),
            maxRedemptions: p.maxRedemptions?.toString() ?? "",
            perClientLimit: String(p.perClientLimit),
            firstCleanOnly: p.firstCleanOnly,
            minSubtotal: p.minSubtotalCents != null ? String(p.minSubtotalCents / 100) : "",
            serviceIds: p.serviceIds,
            startsAt: ymd(p.startsAt),
            expiresAt: ymd(p.expiresAt),
            active: p.active,
          };
          return (
            <tr key={p.id} className="border-b border-line last:border-0" data-promo={p.code}>
              <td className={td}>
                <span className="font-mono font-semibold text-ink">{p.code}</span>
                {p.description && (
                  <span className="block text-xs text-ink-muted">{p.description}</span>
                )}
                {(!p.active || expired) && (
                  <span className="block text-xs font-semibold text-coral">
                    {!p.active ? "Inactive" : "Expired"}
                  </span>
                )}
              </td>
              <td className={td}>{promoValueLabel(p)}</td>
              <td className={`${td} text-sm text-ink-2`}>
                {[
                  p.firstCleanOnly && "First clean only",
                  p.minSubtotalCents && `Min $${p.minSubtotalCents / 100}`,
                  `${p.perClientLimit}× per client`,
                  p.serviceIds.length
                    ? p.serviceIds.map((id) => names.get(id) ?? "?").join(", ")
                    : "All services",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </td>
              <td className={`${td} tabular-nums`}>
                {p.redemptionCount + p._count.jobs > 0
                  ? Math.max(p.redemptionCount, p._count.jobs)
                  : 0}
                {p.maxRedemptions ? ` / ${p.maxRedemptions}` : ""}
              </td>
              <td className={`${td} text-sm text-ink-2`}>
                {p.startsAt ? `From ${fmtDate(p.startsAt)}` : "Now"}
                {p.expiresAt ? ` to ${fmtDate(p.expiresAt)}` : ""}
              </td>
              <td className={td}>
                {edit && (
                  <div className="flex gap-1">
                    <PromoDialog
                      services={services}
                      initial={values}
                      trigger={
                        <button type="button" className={secondaryBtn}>
                          Edit<span className="sr-only"> {p.code}</span>
                        </button>
                      }
                    />
                    <ActionButton
                      label="Delete"
                      tone="danger"
                      srLabel={p.code}
                      confirm={`Delete ${p.code}?`}
                      success="Deleted"
                      run={deletePromoAction.bind(null, p.id)}
                    />
                  </div>
                )}
              </td>
            </tr>
          );
        })}
      </TableShell>
    </div>
  );
}
