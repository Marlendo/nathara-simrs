"use client";

/**
 * @file data-table-toolbar.tsx
 * @path apps/frontend/src/components/shared/data-table/data-table-toolbar.tsx
 * @description Toolbar DataTable: pencarian, filter select, slot aksi feature layer.
 */

import { Search } from "lucide-react";
import type { ReactNode } from "react";

import type { DataTableFilter } from "./types";

import { Input } from "@/components/ui/input";

export function DataTableToolbar({
  searchable = true,
  searchPlaceholder = "Cari data…",
  query,
  onQueryChange,
  filters,
  onFilterChange,
  toolbar
}: {
  searchable?: boolean;
  searchPlaceholder?: string;
  query: string;
  onQueryChange: (value: string) => void;
  filters: DataTableFilter[];
  onFilterChange: (id: string, value: string) => void;
  toolbar?: ReactNode;
}) {
  if (!searchable && filters.length === 0 && !toolbar) return null;

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-2">
        {searchable ? (
          <div className="relative w-full sm:max-w-xs">
            <Search
              aria-hidden="true"
              className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              aria-label="Cari data"
              className="pl-8"
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder={searchPlaceholder}
              value={query}
            />
          </div>
        ) : null}
        {filters.map((filter) => (
          <select
            aria-label={filter.label}
            className="h-9 rounded-control border border-input bg-background px-2 text-sm transition-[border-color,box-shadow] hover:border-border-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            key={filter.id}
            onChange={(event) => onFilterChange(filter.id, event.target.value)}
            value={filter.value}
          >
            <option value="">{filter.label}: Semua</option>
            {filter.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        ))}
      </div>
      {toolbar}
    </div>
  );
}
