/**
 * @file page-header.tsx
 * @path apps/frontend/src/components/shared/page/page-header.tsx
 * @description Jalur baku PageHeader — re-export komponen existing (KEEP).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D4 (2 pola header).
 *
 * DILARANG membuat header halaman versi kedua. Perbaikan judul/aksi dilakukan
 * di `components/page-header.tsx`, bukan di sini, agar 27 halaman lama tidak pecah.
 */

export { PageHeader } from "@/components/page-header";
