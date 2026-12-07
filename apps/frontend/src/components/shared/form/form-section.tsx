/**
 * @file form-section.tsx
 * @path apps/frontend/src/components/shared/form/form-section.tsx
 * @description Pembagian form raksasa menjadi seksi + grid responsif + baris aksi.
 * @see plan/sa_simrs_0008_audit_ui.md §5 D6 (settings 686 baris, staff 633 baris).
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

const COLUMNS: Record<1 | 2 | 3, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 md:grid-cols-2",
  3: "grid-cols-1 md:grid-cols-2 xl:grid-cols-3"
};

export function FormSection({
  title,
  description,
  columns = 1,
  children,
  className
}: {
  title: string;
  description?: string;
  columns?: 1 | 2 | 3;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("space-y-4", className)}>
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <div className={cn("grid gap-4", COLUMNS[columns])}>{children}</div>
    </section>
  );
}

/** Baris tombol form — rata kanan di desktop, penuh di mobile. */
export function FormActions({
  children,
  className
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-end",
        className
      )}
    >
      {children}
    </div>
  );
}
