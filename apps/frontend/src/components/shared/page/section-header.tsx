/**
 * @file section-header.tsx
 * @path apps/frontend/src/components/shared/page/section-header.tsx
 * @description Sub-judul seksi di dalam halaman (bukan pengganti PageHeader).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D4.
 */

import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function SectionHeader({
  title,
  description,
  action,
  className
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-start justify-between gap-3",
        className
      )}
    >
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight text-foreground">
          {title}
        </h2>
        {description ? (
          <p className="text-sm text-muted-foreground">{description}</p>
        ) : null}
      </div>
      {action}
    </div>
  );
}
