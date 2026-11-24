import { ActionButton } from "@/components/admin/marketing/action-button";
import { IssueGiftCardDialog } from "@/components/admin/marketing/gift-card-issue";
import { fmtDate, inputClass, TableShell, td } from "@/components/admin/marketing/ui";
import { StatusChip } from "@/components/ui/status-chip";
import { formatCents } from "@/lib/money";
import { resendGiftCardAction, voidGiftCardAction } from "@/server/actions/marketing-growth";
import { can } from "@/server/auth/can";
import { requirePermission } from "@/server/auth/current-user";
import { listGiftCards } from "@/server/services/marketing/gift-cards";

export const metadata = { title: "Gift cards" };

export default async function GiftCardsAdmin({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>;
}) {
  const user = await requirePermission("cms.view");
  const q = (await searchParams).q?.slice(0, 60);
  const manage = can(user, "referrals.manage");
  const rows = await listGiftCards(q);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <form method="get" className="flex items-end gap-2" aria-label="Search gift cards">
          <label className="flex flex-col gap-1 text-sm font-semibold text-ink-2">
            Search
            <input
              name="q"
              defaultValue={q ?? ""}
              placeholder="Code, name or email"
              className={`${inputClass} w-64`}
            />
          </label>
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-pill bg-ink px-5 text-[15px] font-semibold text-on-ink hover:bg-ink-hover"
          >
            Search
          </button>
        </form>
        {manage && <IssueGiftCardDialog />}
      </div>
      <p className="text-sm text-ink-2">
        Bought at /gift-cards. Clients enter the code at checkout; the balance is applied when the
        visit is invoiced. The office can also apply a code from an invoice.
      </p>
      <TableShell
        caption="Gift cards"
        head={["Code", "Recipient", "Balance", "Status", "Bought", ""]}
        minWidth={900}
        empty={rows.length ? null : "No gift cards yet."}
      >
        {rows.map((g) => (
          <tr key={g.id} className="border-b border-line last:border-0" data-gift-card={g.code}>
            <td className={`${td} font-mono text-sm`}>
              {manage ? g.code : `…${g.code.slice(-4)}`}
            </td>
            <td className={td}>
              {g.recipientName ?? "—"}
              <span className="block text-xs text-ink-muted">{g.recipientEmail}</span>
            </td>
            <td className={`${td} tabular-nums`}>
              {formatCents(g.balanceCents)}{" "}
              <span className="text-xs text-ink-muted">of {formatCents(g.initialCents)}</span>
            </td>
            <td className={td}>
              <StatusChip kind="marketing" status={g.status.toLowerCase() as "active"} />
            </td>
            <td className={`${td} text-sm text-ink-2`}>
              {fmtDate(g.createdAt)}
              {g.purchaserName ? ` · ${g.purchaserName}` : ""}
            </td>
            <td className={td}>
              {manage && (g.status === "ACTIVE" || g.status === "PENDING") && (
                <div className="flex gap-1">
                  {g.status === "ACTIVE" && (
                    <ActionButton
                      label="Resend"
                      srLabel={g.code}
                      success="Email sent"
                      run={resendGiftCardAction.bind(null, g.id)}
                    />
                  )}
                  <ActionButton
                    label="Void"
                    tone="danger"
                    srLabel={g.code}
                    reason="Reason for voiding this card"
                    success="Voided"
                    run={voidGiftCardAction.bind(null, g.id)}
                  />
                </div>
              )}
            </td>
          </tr>
        ))}
      </TableShell>
    </div>
  );
}
