"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DataTable, SortableHeader, selectColumn } from "@/components/ui/data-table";
import { StatusChip } from "@/components/ui/status-chip";
import { JOB_STATUSES } from "@/lib/status";

import { Section } from "./section";

type JobRow = {
  id: string;
  client: string;
  service: string;
  city: string;
  window: string;
  team: string;
  status: keyof typeof JOB_STATUSES;
  priceCents: number;
};

const cad = new Intl.NumberFormat("en-CA", { style: "currency", currency: "CAD" });

const clients = [
  "Priya Shah",
  "Daniel Okafor",
  "Sofia Rossi",
  "Liam Chen",
  "Aisha Khan",
  "Noah Tremblay",
  "Emma Wilson",
];
const servicesList = ["Regular clean", "Deep clean", "Move-out", "Office clean", "Airbnb turnover"];
const cities = ["Sudbury", "Valley East", "Lively", "Chelmsford", "Garson"];
const statuses: JobRow["status"][] = [
  "scheduled",
  "en_route",
  "in_progress",
  "completed",
  "late",
  "draft",
  "issue",
];
const windows = ["8:00–10:00", "9:00–11:00", "10:00–12:00", "12:00–14:00", "14:00–16:00"];

const data: JobRow[] = Array.from({ length: 27 }, (_, i) => ({
  id: `J-${1040 + i}`,
  client: clients[i % clients.length]!,
  service: servicesList[i % servicesList.length]!,
  city: cities[i % cities.length]!,
  window: windows[i % windows.length]!,
  team: `Team ${String.fromCharCode(65 + (i % 4))}`,
  status: statuses[i % statuses.length]!,
  priceCents: 14500 + ((i * 3700) % 22000),
}));

const columns: ColumnDef<JobRow>[] = [
  selectColumn<JobRow>(),
  {
    accessorKey: "id",
    meta: { label: "Job" },
    header: ({ column }) => <SortableHeader column={column} title="Job" />,
    cell: ({ row }) => <span className="font-semibold">{row.original.id}</span>,
  },
  {
    accessorKey: "client",
    meta: { label: "Client" },
    header: ({ column }) => <SortableHeader column={column} title="Client" />,
  },
  { accessorKey: "service", meta: { label: "Service" }, header: "Service" },
  { accessorKey: "city", meta: { label: "City" }, header: "City", filterFn: "equalsString" },
  { accessorKey: "window", meta: { label: "Window" }, header: "Window" },
  { accessorKey: "team", meta: { label: "Team" }, header: "Team" },
  {
    accessorKey: "status",
    meta: { label: "Status" },
    header: "Status",
    filterFn: "equalsString",
    cell: ({ row }) => <StatusChip kind="job" status={row.original.status} />,
  },
  {
    accessorKey: "priceCents",
    meta: { label: "Price" },
    header: ({ column }) => <SortableHeader column={column} title="Price" className="ml-auto" />,
    cell: ({ row }) => (
      <span className="block text-right tabular-nums">
        {cad.format(row.original.priceCents / 100)}
      </span>
    ),
  },
];

export function TableDemo() {
  return (
    <Section id="table" title="Data table">
      <DataTable
        label="Today's jobs"
        columns={columns}
        data={data}
        getRowId={(r) => r.id}
        searchPlaceholder="Search jobs, clients, teams…"
        filters={[
          {
            columnId: "status",
            title: "Statuses",
            options: Object.entries(JOB_STATUSES).map(([value, s]) => ({ value, label: s.label })),
          },
          {
            columnId: "city",
            title: "Cities",
            options: cities.map((c) => ({ value: c, label: c })),
          },
        ]}
        toolbarActions={(table) => (
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              toast.success(`${table.getFilteredSelectedRowModel().rows.length} jobs assigned`);
              table.resetRowSelection();
            }}
          >
            Assign team
          </Button>
        )}
      />
    </Section>
  );
}
