/**
 * @file action-dialog.tsx
 * @path apps/frontend-vite/src/components/shared/feedback/action-dialog.tsx
 * @description [SA-SIMRS-0024] Satu modal aksi bersama untuk semua kartu aksi.
 *   Presentational: state machine ada di `useActionModal`. Radix Dialog yang
 *   sudah ada dipakai ulang (focus trap, aria-labelledby/description, fokus
 *   kembali ke trigger). Loading mengunci close; error = role=alert;
 *   success = role=status. TANPA storage/history/console (SEC L4).
 */

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { Loader2 } from "lucide-react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle
} from "@/components/ui/dialog";
import type { ActionPhase } from "@/hooks/use-action-modal";
import { cn } from "@/lib/utils";

export type ActionDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phase: ActionPhase;
  title: string;
  description?: string;
  /** Tombol Simpan memanggil ini (Enter submit ditangani form di `children`). */
  onSubmit: () => void;
  onCancel: () => void;
  submitLabel?: string;
  busyLabel?: string;
  successLabel?: string;
  retryLabel?: string;
  cancelLabel?: string;
  canSubmit?: boolean;
  errorMessage?: string | null;
  /** Panel sukses (mis. tautan sekali-tampil). Hilang saat modal ditutup. */
  success?: ReactNode;
  children?: ReactNode;
};

export function ActionDialog({
  open,
  onOpenChange,
  phase,
  title,
  description,
  onSubmit,
  onCancel,
  submitLabel = "Simpan",
  busyLabel = "Menyimpan…",
  successLabel = "Tutup",
  retryLabel = "Coba lagi",
  cancelLabel = "Batal",
  canSubmit = true,
  errorMessage = null,
  success,
  children
}: ActionDialogProps) {
  const busy = phase === "loading";
  const requestClose = (next: boolean) => {
    if (busy && !next) return; // loading: X/Esc/overlay tidak boleh menutup
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={requestClose}>
      <DialogPortal>
        <DialogOverlay />
        <DialogPrimitive.Content
          aria-busy={busy}
          className={cn(
            "fixed left-1/2 top-1/2 z-[var(--z-modal)] w-full max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-card bg-card p-6 text-card-foreground shadow-popover"
          )}
          onEscapeKeyDown={(event) => {
            if (busy) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (busy) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (busy) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description ? <DialogDescription>{description}</DialogDescription> : null}
          </DialogHeader>

          <div aria-busy={busy} className="mt-4 space-y-3">
            {phase === "idle" || phase === "loading" ? children : null}
            {phase === "error" && errorMessage ? (
              <div aria-live="assertive" className="rounded-control bg-destructive/10 p-3 text-sm text-destructive" role="alert">
                {errorMessage}
              </div>
            ) : null}
            {phase === "success" ? (
              <div aria-live="polite" className="space-y-2 text-sm" role="status">
                {success ?? <span>Berhasil disimpan.</span>}
              </div>
            ) : null}
          </div>

          <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button disabled={busy} onClick={onCancel} type="button" variant="secondary">
              {phase === "success" ? successLabel : cancelLabel}
            </Button>
            {phase === "error" ? (
              <Button onClick={onSubmit} type="button">
                {retryLabel}
              </Button>
            ) : (
              <Button disabled={busy || phase === "success" || !canSubmit} onClick={onSubmit} type="button">
                {busy ? (
                  <Loader2 aria-hidden="true" className="mr-2 size-4 animate-spin" />
                ) : null}
                {busy ? busyLabel : submitLabel}
              </Button>
            )}
          </div>

          <DialogPrimitive.Close
            aria-label="Tutup"
            className="absolute right-4 top-4 rounded-control text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50"
            disabled={busy}
          >
            <span aria-hidden="true">×</span>
          </DialogPrimitive.Close>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
