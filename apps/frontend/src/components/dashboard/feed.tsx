"use client";

/**
 * @file feed.tsx
 * @path apps/frontend/src/components/dashboard/feed.tsx
 * @description Daftar ringkas untuk widget dashboard (janji, antrean, registrasi, staff, aktivitas).
 * @see plan/sa_simrs_0008_audit_ui.md §3.3 `state-block` + §9 lapis `components/dashboard`.
 */

import type { FeedItem } from "./types";

import { StatusBadge } from "@/components/shared/feedback";
import { cn } from "@/lib/utils";


export function ActivityFeed({
  items,
  emptyMessage = "Belum ada aktivitas tercatat"
}: {
  items: FeedItem[];
  emptyMessage?: string;
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-control border border-dashed border-border px-3 py-6 text-center text-xs text-muted-foreground">
        {emptyMessage}
      </p>
    );
  }

  return (
    <ul className="divide-y divide-border">
      {items.map((item) => (
        <li className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0" key={item.id}>
          <div className="min-w-0 space-y-0.5">
            <p className="truncate text-sm font-medium text-foreground" title={item.title}>
              {item.title}
            </p>
            {item.subtitle ? (
              <p className="truncate text-xs text-muted-foreground" title={item.subtitle}>
                {item.subtitle}
              </p>
            ) : null}
            {item.meta ? <p className="text-[11px] text-muted-foreground">{item.meta}</p> : null}
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            {item.status ? (
              <StatusBadge label={item.statusLabel} status={item.status} tone={item.tone} />
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export function SummaryPill({
  label,
  value,
  className
}: {
  label: string;
  value: string | number;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/60 px-2.5 py-1 text-xs text-muted-foreground",
        className
      )}
    >
      {label}
      <span className="truncate font-semibold tabular-nums text-foreground">{value}</span>
    </span>
  );
}
