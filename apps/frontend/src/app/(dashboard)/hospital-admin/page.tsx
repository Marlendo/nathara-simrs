"use client";

/**
 * @file page.tsx
 * @path apps/frontend/src/app/(dashboard)/hospital-admin/page.tsx
 * @description Dashboard Admin RS — ringkasan aktivitas dan operasional rumah sakit.
 * @see plan/sa_simrs_0008_audit_ui.md §9 lapis `components/dashboard` (FASE 5).
 *
 * Halaman ini HANYa merangkai hook data (API existing) + komponen presentasional.
 * NOL perubahan route/SSO/BE; NOL data mock; NOL angka karangan.
 */

import { OperationalOverview } from "@/components/dashboard";
import { useDashboardData } from "@/lib/dashboard/use-dashboard-data";

export default function HospitalAdminPage() {
  const data = useDashboardData();
  return <OperationalOverview data={data} />;
}
