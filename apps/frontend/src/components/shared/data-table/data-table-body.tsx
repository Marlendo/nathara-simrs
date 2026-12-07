"use client";

/**
 * @file data-table-body.tsx
 * @path apps/frontend/src/components/shared/data-table/data-table-body.tsx
 * @description Bagian tabel DataTable: header sortable, seleksi, sel, aksi baris, empty state.
 */

import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";

import type { DataTableColumn, SortState } from "./types";

import { EmptyState } from "@/components/shared/feedback";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

const HIDE_CLASS: Record<NonNullable<DataTableColumn<unknown>["hideBelow"]>, string> = {
  sm: "hidden sm:table-cell",
  md: "hidden md:table-cell",
  lg: "hidden lg:table-cell"
};

export function rawValue<T>(row: T, key: string): string {
  const value = (row as unknown as Record<string, unknown>)[key];
  return value == null ? "" : String(value);
}

function cellClass(column: { align?: "left" | "center" | "right"; hideBelow?: "sm" | "md" | "lg"; className?: string }) {
  return cn(
    column.align === "right" && "text-right",
    column.align === "center" && "text-center",
    column.hideBelow && HIDE_CLASS[column.hideBelow],
    column.className
  );
}

export type DataTableBodyProps<T> = {
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowId: (row: T) => string;
  selectable: boolean;
  selected: string[];
  allSelected: boolean;
  rowActions?: (row: T) => ReactNode;
  emptyMessage: string;
  sort: SortState | null;
  onToggleSort: (id: string) => void;
  onToggleAll: () => void;
  onToggleRow: (id: string) => void;
  hideOnMobile: boolean;
};

export function DataTableBody<T>({
  columns,
  rows,
  getRowId,
  selectable,
  selected,
  allSelected,
  rowActions,
  emptyMessage,
  sort,
  onToggleSort,
  onToggleAll,
  onToggleRow,
  hideOnMobile
}: DataTableBodyProps<T>) {
  const colSpan = columns.length + Number(selectable) + Number(Boolean(rowActions));

  return (
    <div className={cn("overflow-hidden rounded-card bg-card shadow-card", hideOnMobile && "hidden md:block")}>
      <Table>
        <TableHeader>
          <TableRow>
            {selectable ? (
              <TableHead className="w-10">
                <input
                  aria-label="Pilih semua baris"
                  checked={allSelected}
                  className="size-4 rounded-sm accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onChange={onToggleAll}
                  type="checkbox"
                />
              </TableHead>
            ) : null}
            {columns.map((column) => {
              const active = sort?.id === column.id;
              const Icon = active ? (sort?.dir === "asc" ? ArrowUp : ArrowDown) : ChevronsUpDown;
              return (
                <TableHead
                  aria-sort={active ? (sort?.dir === "asc" ? "ascending" : "descending") : "none"}
                  className={cellClass(column)}
                  key={column.id}
                >
                  {column.sortable ? (
                    <button
                      className="inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => onToggleSort(column.id)}
                      type="button"
                    >
                      {column.header}
                      <Icon aria-hidden="true" className="size-3.5" />
                    </button>
                  ) : column.header}
                </TableHead>
              );
            })}
            {rowActions ? <TableHead className="w-28 text-right">Aksi</TableHead> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 ? (
            <TableRow>
              <TableCell className="p-0" colSpan={colSpan}>
                <EmptyState message={emptyMessage} />
              </TableCell>
            </TableRow>
          ) : rows.map((row) => {
            const id = getRowId(row);
            return (
              <TableRow data-state={selected.includes(id) ? "selected" : undefined} key={id}>
                {selectable ? (
                  <TableCell className="w-10">
                    <input
                      aria-label={`Pilih baris ${id}`}
                      checked={selected.includes(id)}
                      className="size-4 rounded-sm accent-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onChange={() => onToggleRow(id)}
                      type="checkbox"
                    />
                  </TableCell>
                ) : null}
                {columns.map((column) => (
                  <TableCell className={cellClass(column)} key={column.id}>
                    {column.cell ? column.cell(row) : rawValue(row, column.id)}
                  </TableCell>
                ))}
                {rowActions ? <TableCell className="text-right">{rowActions(row)}</TableCell> : null}
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
