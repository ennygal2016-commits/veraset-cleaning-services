"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { BellRing, RefreshCw } from "lucide-react";
import { toast } from "sonner";

import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DataTable, SortableHeader, selectColumn } from "@/components/ui/data-table";
import { StatusChip } from "@/components/ui/status-chip";
import { bulkRemindAction } from "@/server/actions/billing";
import type { InvoiceRow } from "@/server/services/billing/admin-invoices";

const day = (ymd: string) =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(`${ymd}T12:00:00Z`));

function columns(openHref: (id: string) => string): ColumnDef<InvoiceRow>[] {
  return [
    selectColumn<InvoiceRow>(),
    {
      accessorKey: "number",
      meta: { label: "Invoice" },
      header: ({ column }) => <SortableHeader column={column} title="Invoice" />,
      cell: ({ row }) => (
        <div className="flex flex-col">
          <Link
            href={openHref(row.original.id)}
            scroll={false}
            className="font-semibold text-ink hover:underline"
            data-invoice-link={row.original.number}
          >
            {row.original.status === "DRAFT" ? "Draft" : row.original.number}
          </Link>
          {row.original.monthly && <span className="text-xs text-ink-muted">Monthly</span>}
        </div>
      ),
    },
    {
      accessorKey: "client",
      meta: { label: "Client" },
      header: ({ column }) => <SortableHeader column={column} title="Client" />,
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col">
          <Link
            href={`/admin/clients/${row.original.clientId}/invoices`}
            className="truncate font-medium text-ink hover:underline"
          >
            {row.original.client}
          </Link>
          {row.original.autoPay && <span className="text-xs text-green-dark">Auto-pay</span>}
        </div>
      ),
    },
    {
      accessorKey: "issueDate",
      meta: { label: "Issued" },
      header: ({ column }) => <SortableHeader column={column} title="Issued" />,
      cell: ({ getValue }) => <span className="whitespace-nowrap">{day(getValue<string>())}</span>,
    },
    {
      accessorKey: "dueDate",
      meta: { label: "Due" },
      header: ({ column }) => <SortableHeader column={column} title="Due" />,
      cell: ({ row }) => (
        <div className="flex flex-col whitespace-nowrap">
          <span>{day(row.original.dueDate)}</span>
          {row.original.daysOverdue > 0 && (
            <span className="text-xs font-semibold text-coral">
              {row.original.daysOverdue} days overdue
              {row.original.reminders
                ? ` · ${row.original.reminders} reminder${row.original.reminders === 1 ? "" : "s"}`
                : ""}
            </span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "status",
      meta: { label: "Status" },
      header: ({ column }) => <SortableHeader column={column} title="Status" />,
      cell: ({ row }) => (
        <div className="flex flex-col gap-1">
          <StatusChip kind="invoice" status={row.original.status.toLowerCase() as "paid"} />
          {row.original.chargeError && (
            <span
              className="max-w-[180px] truncate text-xs text-coral"
              title={row.original.chargeError}
            >
              {row.original.chargeError}
            </span>
          )}
        </div>
      ),
    },
    {
      accessorKey: "totalCents",
      meta: { label: "Total" },
      header: ({ column }) => <SortableHeader column={column} title="Total" />,
      cell: ({ getValue }) => (
        <span className="tabular-nums">{formatCents(getValue<number>())}</span>
      ),
    },
    {
      accessorKey: "balanceCents",
      meta: { label: "Balance" },
      header: ({ column }) => <SortableHeader column={column} title="Balance" />,
      cell: ({ getValue }) => (
        <span className={cn("tabular-nums", getValue<number>() > 0 && "font-semibold text-ink")}>
          {getValue<number>() > 0 ? formatCents(getValue<number>()) : "—"}
        </span>
      ),
    },
    {
      accessorKey: "sync",
      meta: { label: "QuickBooks" },
      enableSorting: false,
      header: () => <span>QuickBooks</span>,
      cell: ({ getValue }) => {
        const s = getValue<string | null>();
        if (!s) return <span className="text-ink-muted">—</span>;
        return (
          <span
            className={cn(
              "text-xs font-semibold",
              s === "SYNCED" ? "text-green-dark" : s === "FAILED" ? "text-coral" : "text-ink-2",
            )}
          >
            {s === "SYNCED"
              ? "Synced"
              : s === "FAILED"
                ? "Error"
                : s === "SKIPPED"
                  ? "Skipped"
                  : "Pending"}
          </span>
        );
      },
    },
  ];
}

/** Invoices DataTable: sort, quick filter, row selection with bulk "Send reminders". */
export function InvoicesTable({
  rows,
  canEdit,
  baseQuery,
}: {
  rows: InvoiceRow[];
  canEdit: boolean;
  baseQuery: string;
}) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const openHref = (id: string) =>
    `/admin/invoices?${baseQuery ? `${baseQuery}&` : ""}invoice=${id}`;
  const cols = React.useMemo(() => columns(openHref), [baseQuery]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <DataTable
      columns={canEdit ? cols : cols.slice(1)}
      data={rows}
      label="Invoices"
      searchPlaceholder="Filter these results…"
      pageSize={25}
      getRowId={(r) => r.id}
      empty={<p className="py-8 text-center text-ink-2">No invoices match these filters.</p>}
      toolbarActions={(table) => {
        const selected = table.getSelectedRowModel().rows.map((r) => r.original.id);
        if (!canEdit || !selected.length) return null;
        return (
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Bulk actions for selected invoices"
          >
            <span className="text-sm font-semibold text-ink-2">{selected.length} selected</span>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() =>
                start(async () => {
                  const r = await bulkRemindAction(selected);
                  if (!r.ok) return void toast.error(r.error);
                  toast.success(r.message ?? "Reminders sent");
                  table.resetRowSelection();
                  router.refresh();
                })
              }
            >
              {pending ? (
                <RefreshCw aria-hidden className="animate-spin" />
              ) : (
                <BellRing aria-hidden />
              )}{" "}
              Send reminders
            </Button>
          </div>
        );
      }}
    />
  );
}
