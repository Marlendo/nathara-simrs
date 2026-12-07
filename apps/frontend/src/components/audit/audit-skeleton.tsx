'use client';

/**
 * @file audit-skeleton.tsx
 * @path apps/frontend/src/components/audit/audit-skeleton.tsx
 * @description Skeleton & empty state audit log — token design system (D5).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D3, D5.
 */

import { EmptyState, TableSkeleton } from '@/components/shared/feedback';

/** @deprecated Pakai `TableSkeleton`.shared; exporter lama tetap untuk kompatibilitas. */
export function AuditTableSkeleton() {
  return <TableSkeleton columns={8} rows={10} />;
}

/** @deprecated Pakai `EmptyState`.shared; exporter lama tetap untuk kompatibilitas. */
export function EmptyAuditState() {
  return (
    <EmptyState
      message="Tidak ada log aktivitas"
      description="Coba ubah filter atau rentang tanggal yang dipilih."
    />
  );
}
