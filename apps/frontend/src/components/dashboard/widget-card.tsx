"use client";

/**
 * @file widget-card.tsx
 * @path apps/frontend/src/components/dashboard/widget-card.tsx
 * @description Kartu widget dengan state loading / empty / error yang seragam (shared F4).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D5 dan §6 (state-block standar).
 */

import type { ReactNode } from "react";

import { EmptyState, ErrorState, LoadingState } from "@/components/shared/feedback";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function WidgetCard({
  title,
  description,
  action,
  state,
  children,
  className
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  state: { loading: boolean; error?: string | null; onRetry?: () => void };
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card
      className={cn(
        "flex h-full flex-col rounded-card border-border/70 bg-card/80 shadow-card",
        className
      )}
    >
      <CardHeader className="flex flex-row items-start justify-between space-y-0 gap-3 pb-3">
        <div className="min-w-0 space-y-0.5">
          <CardTitle className="truncate text-sm font-semibold" title={title}>
            {title}
          </CardTitle>
          {description ? (
            <p className="text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action}
      </CardHeader>
      <CardContent className="flex-1 pt-0">
        {state.loading ? (
          <LoadingState className="min-h-24" />
        ) : state.error ? (
          <ErrorState
            className="min-h-24"
            message={state.error}
            onRetry={state.onRetry}
          />
        ) : (
          <div className="min-h-24">{children}</div>
        )}
      </CardContent>
    </Card>
  );
}

export function ChartCard({
  title,
  description,
  action,
  children,
  className
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card
      className={cn(
        "flex h-full flex-col rounded-card border-border/70 bg-card/80 shadow-card",
        className
      )}
    >
      <CardHeader className="flex flex-row items-start justify-between space-y-0 gap-3 pb-3">
        <div className="min-w-0 space-y-0.5">
          <CardTitle className="truncate text-sm font-semibold">{title}</CardTitle>
          {description ? (
            <p className="text-xs text-muted-foreground">{description}</p>
          ) : null}
        </div>
        {action}
      </CardHeader>
      <CardContent className="flex-1 pt-0">{children}</CardContent>
    </Card>
  );
}

export { EmptyState, ErrorState, LoadingState };
