"use client";

import type { Table } from "@tanstack/react-table";
import { Columns3, Search, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export type DataTableFilter = {
  columnId: string;
  title: string;
  options: { label: string; value: string }[];
};

const ALL = "__all";

type ToolbarProps<TData> = {
  table: Table<TData>;
  searchPlaceholder: string;
  filters: DataTableFilter[];
  actions?: React.ReactNode;
};

export function DataTableToolbar<TData>({
  table,
  searchPlaceholder,
  filters,
  actions,
}: ToolbarProps<TData>) {
  const globalFilter = (table.getState().globalFilter as string) ?? "";
  const isFiltered = globalFilter.length > 0 || table.getState().columnFilters.length > 0;
  const selected = table.getFilteredSelectedRowModel().rows.length;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-0 flex-1 basis-56">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3.5 size-[18px] -translate-y-1/2 text-ink-muted"
          />
          <Input
            type="search"
            aria-label="Search table"
            placeholder={searchPlaceholder}
            value={globalFilter}
            onChange={(e) => table.setGlobalFilter(e.target.value)}
            className="min-h-11 pl-10"
          />
        </div>
        {filters.map((f) => {
          const column = table.getColumn(f.columnId);
          if (!column) return null;
          const value = (column.getFilterValue() as string | undefined) ?? ALL;
          return (
            <Select
              key={f.columnId}
              value={value}
              onValueChange={(v) => column.setFilterValue(v === ALL ? undefined : v)}
            >
              <SelectTrigger
                size="sm"
                aria-label={`Filter by ${f.title.toLowerCase()}`}
                className="w-auto min-w-40"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All {f.title.toLowerCase()}</SelectItem>
                {f.options.map((o) => (
                  <SelectItem key={o.value} value={o.value}>
                    {o.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          );
        })}
        {isFiltered && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              table.setGlobalFilter("");
              table.resetColumnFilters();
            }}
          >
            Reset <X />
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="secondary" size="sm" className="ml-auto">
              <Columns3 /> Columns
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            <DropdownMenuLabel>Show columns</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {table
              .getAllLeafColumns()
              .filter((c) => c.getCanHide())
              .map((c) => (
                <DropdownMenuCheckboxItem
                  key={c.id}
                  checked={c.getIsVisible()}
                  onCheckedChange={(v) => c.toggleVisibility(Boolean(v))}
                  onSelect={(e) => e.preventDefault()}
                >
                  {(c.columnDef.meta as { label?: string } | undefined)?.label ?? c.id}
                </DropdownMenuCheckboxItem>
              ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {selected > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-green/30 bg-green-tint px-4 py-2 text-sm font-semibold text-green-dark"
        >
          {selected} selected
          {actions}
        </div>
      )}
    </div>
  );
}
