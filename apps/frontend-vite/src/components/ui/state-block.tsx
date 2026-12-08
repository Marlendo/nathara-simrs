/**
 * @file state-block.tsx
 * @path apps/frontend/src/components/ui/state-block.tsx
 * @description Komponen UI shadcn/ui: state-block.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { AlertTriangle, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";

export function LoadingBlock({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="flex min-h-28 items-center justify-center rounded-card bg-muted/50 text-sm text-muted-foreground">
      <span className="inline-flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" />
        {label}
      </span>
    </div>
  );
}

export function ErrorBlock({
  message = "Something went wrong",
  onRetry
}: {
  message?: string;
  onRetry?: () => void;
}) {
  return (
    <div className="rounded-card bg-destructive/5 p-4 text-sm">
      <div className="inline-flex items-center gap-2 font-medium text-destructive">
        <AlertTriangle className="size-4" />
        Error
      </div>
      <p className="mt-1 text-muted-foreground">{message}</p>
      {onRetry ? (
        <Button className="mt-3" variant="outline" size="sm" onClick={onRetry}>
          Try again
        </Button>
      ) : null}
    </div>
  );
}

export function EmptyBlock({ message = "No data" }: { message?: string }) {
  return (
    <div className="flex min-h-24 items-center justify-center rounded-card bg-muted/50 text-sm text-muted-foreground">
      {message}
    </div>
  );
}
