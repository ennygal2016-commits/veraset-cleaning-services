"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { Tag } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { formatCents } from "@/lib/money";
import { CLIENT_STATUS, CLIENT_TYPE_LABEL, PLAN_LABEL, TONE_CLASS } from "@/lib/client-labels";
import { Button } from "@/components/ui/button";
import { DataTable, SortableHeader, selectColumn } from "@/components/ui/data-table";
import { Input } from "@/components/ui/input";
import type { ClientRow } from "@/server/services/clients/list";
import { bulkTagAction } from "@/server/actions/clients";

export function StatusPill({ status }: { status: string }) {
  const s = CLIENT_STATUS[status] ?? { label: status, tone: "grey" as const };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-pill px-2.5 py-0.5 text-[13px] font-semibold whitespace-nowrap",
        TONE_CLASS[s.tone],
      )}
    >
      <span aria-hidden className="size-1.5 rounded-full bg-current" />
      {s.label}
    </span>
  );
}

const columns: ColumnDef<ClientRow>[] = [
  selectColumn<ClientRow>(),
  {
    accessorKey: "name",
    meta: { label: "Client" },
    header: ({ column }) => <SortableHeader column={column} title="Client" />,
    cell: ({ row }) => (
      <div className="flex min-w-0 flex-col">
        <Link
          href={`/admin/clients/${row.original.id}`}
          className="font-semibold text-ink hover:underline"
        >
          {row.original.name}
        </Link>
        <span className="truncate text-xs text-ink-muted">
          #{row.original.number}
          {row.original.email ? ` · ${row.original.email}` : ""}
        </span>
      </div>
    ),
  },
  {
    accessorKey: "type",
    meta: { label: "Type" },
    header: ({ column }) => <SortableHeader column={column} title="Type" />,
    cell: ({ getValue }) => CLIENT_TYPE_LABEL[getValue<string>()],
  },
  {
    accessorKey: "status",
    meta: { label: "Status" },
    header: ({ column }) => <SortableHeader column={column} title="Status" />,
    cell: ({ getValue }) => <StatusPill status={getValue<string>()} />,
  },
  {
    accessorKey: "city",
    meta: { label: "City" },
    header: ({ column }) => <SortableHeader column={column} title="City" />,
    cell: ({ getValue }) => getValue<string | null>() ?? "—",
  },
  {
    accessorKey: "plan",
    meta: { label: "Plan" },
    header: ({ column }) => <SortableHeader column={column} title="Plan" />,
    cell: ({ getValue }) =>
      getValue<string | null>() ? (
        PLAN_LABEL[getValue<string>()]
      ) : (
        <span className="text-ink-muted">None</span>
      ),
  },
  {
    accessorKey: "jobs",
    meta: { label: "Jobs" },
    header: ({ column }) => <SortableHeader column={column} title="Jobs" />,
    cell: ({ getValue }) => <span className="tabular-nums">{getValue<number>()}</span>,
  },
  {
    accessorKey: "balanceCents",
    meta: { label: "Balance" },
    header: ({ column }) => <SortableHeader column={column} title="Balance" />,
    cell: ({ getValue }) => (
      <span className={cn("tabular-nums", getValue<number>() > 0 && "font-semibold text-coral")}>
        {getValue<number>() > 0 ? formatCents(getValue<number>()) : "—"}
      </span>
    ),
  },
  {
    accessorKey: "tags",
    meta: { label: "Tags" },
    enableSorting: false,
    header: () => <span>Tags</span>,
    filterFn: (row, _id, value) => row.original.tags.includes(value as string),
    cell: ({ getValue }) => (
      <div className="flex max-w-[220px] flex-wrap gap-1">
        {getValue<string[]>()
          .slice(0, 4)
          .map((t) => (
            <span
              key={t}
              className="rounded-pill bg-neutral-tint px-2 py-0.5 text-xs font-semibold text-ink-2"
            >
              {t}
            </span>
          ))}
        {getValue<string[]>().length > 4 && (
          <span className="text-xs text-ink-muted">+{getValue<string[]>().length - 4}</span>
        )}
      </div>
    ),
  },
];

/** Clients DataTable: sort, quick search within the filtered set, row selection with bulk tag add/remove. */
export function ClientsTable({ rows, canEdit }: { rows: ClientRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [tag, setTag] = React.useState("");
  const [pending, start] = React.useTransition();
  return (
    <DataTable
      columns={canEdit ? columns : columns.slice(1)}
      data={rows}
      label="Clients"
      searchPlaceholder="Filter these results…"
      pageSize={25}
      getRowId={(r) => r.id}
      empty={<p className="py-8 text-center text-ink-2">No clients match these filters.</p>}
      toolbarActions={(table) => {
        const selected = table.getSelectedRowModel().rows.map((r) => r.original.id);
        if (!canEdit || !selected.length) return null;
        const run = (mode: "add" | "remove") =>
          start(async () => {
            const r = await bulkTagAction({ clientIds: selected, tag, mode });
            if (!r.ok) return void toast.error(r.error);
            toast.success(
              `${mode === "add" ? "Tagged" : "Untagged"} ${r.changed} client${r.changed === 1 ? "" : "s"}`,
            );
            table.resetRowSelection();
            setTag("");
            router.refresh();
          });
        return (
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Bulk tag selected clients"
          >
            <span className="text-sm font-semibold text-ink-2">{selected.length} selected</span>
            <label className="sr-only" htmlFor="bulk-tag">
              Tag to add or remove
            </label>
            <Input
              id="bulk-tag"
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder="Tag, e.g. vip"
              className="h-11 w-40"
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={pending || !tag.trim()}
              onClick={() => run("add")}
            >
              <Tag aria-hidden /> Add tag
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={pending || !tag.trim()}
              onClick={() => run("remove")}
            >
              Remove tag
            </Button>
          </div>
        );
      }}
    />
  );
}
