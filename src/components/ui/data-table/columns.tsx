"use client";

import type { Column, ColumnDef } from "@tanstack/react-table";
import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";

import { cn } from "@/lib/utils";
import { Checkbox } from "@/components/ui/checkbox";

/** Sortable header button. Put `meta: { label }` on the column for the visibility menu. */
export function SortableHeader<TData, TValue>({
  column,
  title,
  className,
}: {
  column: Column<TData, TValue>;
  title: string;
  className?: string;
}) {
  if (!column.getCanSort()) return <span className={className}>{title}</span>;
  const sorted = column.getIsSorted();
  const Icon = sorted === "asc" ? ArrowUp : sorted === "desc" ? ArrowDown : ChevronsUpDown;
  return (
    <button
      type="button"
      onClick={() => column.toggleSorting(sorted === "asc")}
      className={cn(
        "-ml-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg px-2 tracking-[0.04em] uppercase hover:bg-line hover:text-ink",
        sorted && "text-ink",
        className,
      )}
    >
      {title}
      <Icon aria-hidden className="size-3.5" />
    </button>
  );
}

/** Leading checkbox column for row selection. */
export function selectColumn<TData>(): ColumnDef<TData> {
  return {
    id: "select",
    enableSorting: false,
    enableHiding: false,
    header: ({ table }) => (
      <span className="grid min-h-11 place-items-center">
        <Checkbox
          aria-label="Select all rows on this page"
          checked={
            table.getIsAllPageRowsSelected() ||
            (table.getIsSomePageRowsSelected() && "indeterminate")
          }
          onCheckedChange={(v) => table.toggleAllPageRowsSelected(Boolean(v))}
        />
      </span>
    ),
    cell: ({ row }) => (
      <span className="grid min-h-11 place-items-center">
        <Checkbox
          aria-label={`Select row ${row.index + 1}`}
          checked={row.getIsSelected()}
          onCheckedChange={(v) => row.toggleSelected(Boolean(v))}
        />
      </span>
    ),
  };
}
