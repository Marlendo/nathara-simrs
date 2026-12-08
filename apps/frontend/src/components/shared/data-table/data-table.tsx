"use client";

/**
 * @file data-table.tsx
 * @path apps/frontend/src/components/shared/data-table/data-table.tsx
 * @description DataTable universal presentasional: kolom konfigurabel, render kustom,
 *   aksi baris, sort/search/filter/pagination, seleksi, skeleton/empty/error, responsif.
 * @see plan/sa_simrs_0008_audit_ui.md §5 D2 (15 tabel manual) dan D5 (3 gaya skeleton).
 *
 * TIDAK memanggil API: Query/mutasi/toast tetap di feature layer (page).
 */

import { useMemo, useState } from "react";

import { DataTableBody, rawValue } from "./data-table-body";
import { DataTableToolbar } from "./data-table-toolbar";
import type { DataTableProps, SortState } from "./types";

import { EmptyState, ErrorState, TableSkeleton } from "@/components/shared/feedback";
import { Pagination } from "@/components/ui/pagination";
import { cn } from "@/lib/utils";

export function DataTable<T>({
  data,
  columns,
  getRowId,
  loading = false,
  error,
  errorTitle,
  onRetry,
  emptyMessage = "Belum ada data untuk ditampilkan.",
  searchable = true,
  searchPlaceholder,
  filters = [],
  pageSize = 10,
  toolbar,
  selectable = false,
  selectedIds,
  onSelectionChange,
  rowActions,
  renderMobileCard,
  className
}: DataTableProps<T>) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<SortState | null>(null);
  const [page, setPage] = useState(1);
  const [internalSelected, setInternalSelected] = useState<string[]>([]);
  const selected = selectedIds ?? internalSelected;

  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("id-ID");
    return data.filter((row) => {
      const matchesQuery =
        !needle ||
        columns.some((column) =>
          String(column.value?.(row) ?? rawValue(row, column.id))
            .toLocaleLowerCase("id-ID")
            .includes(needle)
        );
      const matchesFilters = filters.every(
        (filter) =>
          !filter.value ||
          rawValue(row, filter.id).toLocaleUpperCase("id-ID") ===
            filter.value.toLocaleUpperCase("id-ID")
      );
      return matchesQuery && matchesFilters;
    });
  }, [columns, data, filters, query]);

  const rows = useMemo(() => {
    if (!sort) return filtered;
    const column = columns.find((item) => item.id === sort.id);
    const read = (row: T) => column?.value?.(row) ?? rawValue(row, sort.id);
    return [...filtered].sort((a, b) => {
      const left = read(a);
      const right = read(b);
      const compared =
        typeof left === "number" && typeof right === "number"
          ? left - right
          : String(left).localeCompare(String(right), "id");
      return sort.dir === "asc" ? compared : -compared;
    });
  }, [columns, filtered, sort]);

  const totalPages = Math.max(Math.ceil(rows.length / pageSize), 1);
  const currentPage = Math.min(page, totalPages);
  const pageRows = rows.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const colSpan = columns.length + Number(selectable) + Number(Boolean(rowActions));
  const allSelected =
    pageRows.length > 0 && pageRows.every((row) => selected.includes(getRowId(row)));

  function setSelection(ids: string[]) {
    if (selectedIds === undefined) setInternalSelected(ids);
    onSelectionChange?.(ids);
  }

  function toggleRow(id: string) {
    setSelection(
      selected.includes(id) ? selected.filter((item) => item !== id) : [...selected, id]
    );
  }

  function toggleAll() {
    const ids = pageRows.map(getRowId);
    setSelection(
      allSelected
        ? selected.filter((id) => !ids.includes(id))
        : Array.from(new Set([...selected, ...ids]))
    );
  }

  function toggleSort(id: string) {
    setSort((current) =>
      current?.id === id
        ? current.dir === "asc" ? { id, dir: "desc" } : null
        : { id, dir: "asc" }
    );
  }

  return (
    <div className={cn("space-y-4", className)}>
      <DataTableToolbar
        filters={filters}
        onFilterChange={(id, value) => {
          filters.find((filter) => filter.id === id)?.onValueChange(value);
          setPage(1);
        }}
        onQueryChange={(value) => { setQuery(value); setPage(1); }}
        query={query}
        searchable={searchable}
        searchPlaceholder={searchPlaceholder}
        toolbar={toolbar}
      />

      {loading ? (
        <TableSkeleton columns={colSpan} rows={Math.min(pageSize, 8)} />
      ) : error ? (
        <ErrorState message={error} onRetry={onRetry} title={errorTitle} />
      ) : (
        <>
          <DataTableBody
            allSelected={allSelected}
            columns={columns}
            emptyMessage={emptyMessage}
            getRowId={getRowId}
            hideOnMobile={Boolean(renderMobileCard)}
            onToggleAll={toggleAll}
            onToggleRow={toggleRow}
            onToggleSort={toggleSort}
            rows={pageRows}
            rowActions={rowActions}
            selectable={selectable}
            selected={selected}
            sort={sort}
          />

          {renderMobileCard ? (
            <div className="space-y-2 md:hidden">
              {pageRows.length === 0 ? <EmptyState message={emptyMessage} /> : pageRows.map((row) => (
                <div key={getRowId(row)}>{renderMobileCard(row)}</div>
              ))}
            </div>
          ) : null}

          {totalPages > 1 ? (
            <Pagination onPageChange={setPage} page={currentPage} totalPages={totalPages} />
          ) : null}
        </>
      )}
    </div>
  );
}
