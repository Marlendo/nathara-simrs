/**
 * @file use-action-modal.ts
 * @path apps/frontend-vite/src/hooks/use-action-modal.ts
 * @description [SA-SIMRS-0024] State machine aksi modal di atas TanStack
 *   `useMutation`: idle → loading → success | error. STATE HANYA di React —
 *   TANPA penyimpanan browser, TANPA riwayat/LOG, tidak ada tautan
 *   sekali-tampil yang dipersist (SEC catatan L4).
 */

import { useMutation } from "@tanstack/react-query";
import { useState } from "react";

import { getApiErrorMessage } from "@/lib/simrs-api";

export type ActionPhase = "idle" | "loading" | "success" | "error";

export type ActionModalState<TResult> =
  | { phase: "idle" }
  | { phase: "loading" }
  | { phase: "success"; result: TResult }
  | { phase: "error"; message: string };

type MutationFlags = { isPending: boolean; isSuccess: boolean; isError: boolean };

/** Murni (tanpa React) — bisa di-test langsung: idle → loading → success|error. */
export function actionStateOf<TResult>(
  flags: MutationFlags,
  data: TResult | undefined,
  error: unknown
): ActionModalState<TResult> {
  if (flags.isPending) return { phase: "loading" };
  if (flags.isSuccess && data !== undefined) return { phase: "success", result: data };
  if (flags.isError) return { phase: "error", message: getApiErrorMessage(error) };
  return { phase: "idle" };
}

export function useActionModal<TResult, TVariables>(
  mutationFn: (variables: TVariables) => Promise<TResult>,
  options: {
    onSuccess?: (result: TResult, variables: TVariables) => void | Promise<void>;
    onError?: (error: unknown) => void;
  } = {}
) {
  const [open, setOpen] = useState(false);
  const mutation = useMutation<TResult, unknown, TVariables>({
    mutationFn,
    onSuccess: options.onSuccess,
    onError: options.onError
  });

  const state = actionStateOf<TResult>(
    { isPending: mutation.isPending, isSuccess: mutation.isSuccess, isError: mutation.isError },
    mutation.data,
    mutation.error
  );
  const phase: ActionPhase = state.phase;

  const show = () => {
    if (mutation.isPending) return;
    mutation.reset();
    setOpen(true);
  };

  /** Tutup DITOLAK saat loading — hasil sekali-tampil hilang saat reset. */
  const close = () => {
    if (mutation.isPending) return;
    setOpen(false);
    mutation.reset();
  };

  return {
    open,
    phase,
    state,
    isPending: mutation.isPending,
    errorMessage: state.phase === "error" ? state.message : null,
    result: state.phase === "success" ? state.result : null,
    show,
    close,
    run: (variables: TVariables) => mutation.mutateAsync(variables)
  };
}
