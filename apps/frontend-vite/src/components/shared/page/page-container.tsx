/**
 * @file page-container.tsx
 * @path apps/frontend/src/components/shared/page/page-container.tsx
 * @description Konten halaman dengan spacing/padding konsisten (D4: padding p-6 vs p-4).
 * @see plan/sa_simrs_0008_audit_ui.md §7.4.
 *
 * Tidak membungkus shell/navigasi — `DashboardShell` (F3) tetap pemilik layout.
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function PageContainer({
  children,
  className,
  wide = false
}: {
  children: ReactNode;
  className?: string;
  wide?: boolean;
}) {
  return (
    <div
      className={cn(
        "mx-auto w-full space-y-6 px-4 py-6 md:px-6",
        wide ? "max-w-none" : "max-w-[1600px]",
        className
      )}
    >
      {children}
    </div>
  );
}
