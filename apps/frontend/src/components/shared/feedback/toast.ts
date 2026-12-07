/**
 * @file toast.ts
 * @path apps/frontend/src/components/shared/feedback/toast.ts
 * @description Jalur import tunggal untuk toast — sonner KEEP, provider sudah memasang
 *   `<Toaster richColors />` di `app/providers.tsx`.
 *
 * DILARANG membungkus logika API di sini: pesan error tetap lewat
 * `getApiErrorMessage` di feature layer.
 */

export { toast, Toaster } from "sonner";
