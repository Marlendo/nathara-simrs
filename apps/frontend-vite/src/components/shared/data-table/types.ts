import type { ReactNode } from "react";

/** `cell` = render kustom; `value` = nilai untuk sort/search (fallback: `id`). */
export type DataTableColumn<T> = {
  id: string;
  header: ReactNode;
  cell?: (row: T) => ReactNode;
  value?: (row: T) => string | number | null | undefined;
  sortable?: boolean;
  align?: "left" | "center" | "right";
  className?: string;
  hideBelow?: "sm" | "md" | "lg";
};

export type DataTableFilter = {
  id: string;
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  options: { label: string; value: string }[];
};

export type SortState = { id: string; dir: "asc" | "desc" };

export type DataTableProps<T> = {
  data: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T) => string;
  loading?: boolean;
  error?: string | null;
  /** Judul error khusus (mis. pesan 429 jujur); default "Terjadi kesalahan". */
  errorTitle?: string;
  onRetry?: () => void;
  emptyMessage?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  filters?: DataTableFilter[];
  pageSize?: number;
  toolbar?: ReactNode;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectionChange?: (ids: string[]) => void;
  rowActions?: (row: T) => ReactNode;
  renderMobileCard?: (row: T) => ReactNode;
  className?: string;
};
