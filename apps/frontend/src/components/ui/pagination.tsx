"use client";

/**
 * @file pagination.tsx
 * @path apps/frontend/src/components/ui/pagination.tsx
 * @description Navigasi halaman generik berbasis token — BELUM ada di shadcn existing.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { ChevronLeft, ChevronRight } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type PaginationProps = {
  /** Halaman aktif (1-based). */
  page: number;
  /** Total halaman. */
  totalPages: number;
  onPageChange: (page: number) => void;
  className?: string;
};

export function Pagination({ page, totalPages, onPageChange, className }: PaginationProps) {
  const lastPage = Math.max(totalPages, 1);
  const currentPage = Math.min(Math.max(page, 1), lastPage);

  return (
    <nav
      aria-label="Navigasi halaman"
      className={cn("flex items-center justify-between gap-2", className)}
    >
      <p className="text-sm text-muted-foreground">
        Halaman {currentPage} dari {lastPage}
      </p>
      <div className="flex items-center gap-2">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(currentPage - 1)}
          disabled={currentPage <= 1}
          aria-label="Halaman sebelumnya"
        >
          <ChevronLeft aria-hidden="true" />
          Sebelumnya
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => onPageChange(currentPage + 1)}
          disabled={currentPage >= lastPage}
          aria-label="Halaman berikutnya"
        >
          Berikutnya
          <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
