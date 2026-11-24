"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ColumnDef } from "@tanstack/react-table";
import { BellRing, Star } from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { DataTable, SortableHeader } from "@/components/ui/data-table";
import type { StaffRow } from "@/server/services/staff/directory";
import { sendRemindersAction } from "@/server/actions/staff";

export const DOC_TONE = {
  ok: "bg-green-tint text-green-dark",
  expiring: "bg-sun-tint text-sun-ink",
  expired: "bg-coral-tint text-coral",
  missing: "bg-coral-tint text-coral",
} as const;
const DOC_TEXT = {
  ok: "Up to date",
  expiring: "Expiring",
  expired: "Expired",
  missing: "Missing",
} as const;
const STATUS_TEXT: Record<string, string> = {
  APPLICANT: "Applicant",
  ONBOARDING: "Onboarding",
  ACTIVE: "Active",
  ON_LEAVE: "On leave",
  OFFBOARDED: "Offboarded",
};
const initials = (n: string) =>
  n
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

function HoursBar({ minutes, max }: { minutes: number; max: number }) {
  const hrs = minutes / 60;
  const over = hrs > 40;
  return (
    <div className="flex min-w-36 items-center gap-2">
      <div
        className="h-2 flex-1 overflow-hidden rounded-pill bg-neutral-tint"
        role="img"
        aria-label={`${hrs.toFixed(1)} hours scheduled this week${over ? ", over 40" : ""}`}
      >
        <div
          className={cn("h-full rounded-pill", over ? "bg-coral" : "bg-green")}
          style={{ width: `${Math.min(100, (minutes / Math.max(max, 1)) * 100)}%` }}
        />
      </div>
      <span
        className={cn("w-12 text-right text-sm tabular-nums", over && "font-semibold text-coral")}
      >
        {hrs.toFixed(1)} h
      </span>
    </div>
  );
}

const columns: ColumnDef<StaffRow>[] = [
  {
    accessorKey: "name",
    meta: { label: "Name" },
    header: ({ column }) => <SortableHeader column={column} title="Name" />,
    cell: ({ row }) => (
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold",
            row.original.type === "CONTRACTOR"
              ? "bg-blue-tint text-blue"
              : "bg-green-tint text-green-dark",
          )}
        >
          {initials(row.original.name)}
        </span>
        <div className="flex min-w-0 flex-col">
          <Link
            href={`/admin/staff/${row.original.id}`}
            className="font-semibold text-ink hover:underline"
          >
            {row.original.name}
          </Link>
          <span className="text-xs text-ink-muted">
            {row.original.type === "CONTRACTOR" ? "Contractor" : "Employee"}
            {row.original.number ? ` · ${row.original.number}` : ""}
          </span>
        </div>
      </div>
    ),
  },
  {
    id: "role",
    accessorFn: (r) => r.roles.join(", "),
    meta: { label: "Role" },
    header: ({ column }) => <SortableHeader column={column} title="Role" />,
    cell: ({ row }) => (
      <span>
        {row.original.roles.join(", ") || "—"}
        {row.original.team ? (
          <span className="block text-xs text-ink-muted">{row.original.team}</span>
        ) : null}
      </span>
    ),
  },
  {
    id: "zone",
    accessorFn: (r) => r.zones.join(", "),
    meta: { label: "Zone" },
    header: () => <span>Zone</span>,
    enableSorting: false,
    cell: ({ getValue }) => <span className="text-sm">{getValue<string>() || "—"}</span>,
  },
  {
    accessorKey: "weekMinutes",
    meta: { label: "This week" },
    header: ({ column }) => <SortableHeader column={column} title="This week" />,
    cell: ({ row }) => (
      <HoursBar minutes={row.original.weekMinutes} max={row.original.maxMinutes} />
    ),
  },
  {
    accessorKey: "rating",
    meta: { label: "Rating" },
    header: ({ column }) => <SortableHeader column={column} title="Rating" />,
    cell: ({ row }) =>
      row.original.rating ? (
        <span className="inline-flex items-center gap-1 tabular-nums">
          <Star aria-hidden className="size-3.5 fill-sun text-sun" />
          {row.original.rating.toFixed(1)}{" "}
          <span className="text-xs text-ink-muted">({row.original.ratings})</span>
        </span>
      ) : (
        <span className="text-ink-muted">—</span>
      ),
  },
  {
    accessorKey: "docStatus",
    meta: { label: "Documents" },
    header: ({ column }) => <SortableHeader column={column} title="Documents" />,
    cell: ({ row }) => (
      <span
        title={row.original.docDetail.join("; ")}
        className={cn(
          "inline-flex rounded-pill px-2.5 py-0.5 text-[13px] font-semibold",
          DOC_TONE[row.original.docStatus],
        )}
        data-doc-status={row.original.docStatus}
      >
        {DOC_TEXT[row.original.docStatus]}
      </span>
    ),
  },
  {
    accessorKey: "status",
    meta: { label: "Status" },
    header: ({ column }) => <SortableHeader column={column} title="Status" />,
    cell: ({ getValue }) => STATUS_TEXT[getValue<string>()] ?? getValue<string>(),
  },
];

export function StaffTable({ rows, canEdit }: { rows: StaffRow[]; canEdit: boolean }) {
  const router = useRouter();
  const [pending, start] = React.useTransition();
  const expiring = rows.filter((r) => r.docStatus === "expiring").length;
  return (
    <DataTable
      columns={columns}
      data={rows}
      label="Staff"
      searchPlaceholder="Filter these results…"
      pageSize={25}
      getRowId={(r) => r.id}
      empty={<p className="py-8 text-center text-ink-2">No staff match these filters.</p>}
      toolbarActions={() =>
        canEdit && expiring > 0 ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await sendRemindersAction();
                toast.success(`${r.sent} reminder${r.sent === 1 ? "" : "s"} sent`);
                router.refresh();
              })
            }
          >
            <BellRing aria-hidden /> Send reminders ({expiring})
          </Button>
        ) : null
      }
    />
  );
}
