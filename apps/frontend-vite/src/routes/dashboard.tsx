/**
 * @file page.tsx
 * @path apps/frontend/src/app/(app)/dashboard/page.tsx
 * @description Dashboard operasional ringkas — design system Nathara SIMRS (FASE 6).
 * @see plan/sa_simrs_0008_audit_ui.md §5 D4/D5.
 *
 * Seluruh angka berasal dari API existing; NOL data tiruan.
 */

import { useQueries, useQuery } from "@tanstack/react-query";
import { CalendarClock, ClipboardList, CreditCard, Pill, Stethoscope, Users } from "lucide-react";
import { useMemo } from "react";

import { PageContainer, PageHeader } from "@/components/shared";
import { EmptyState, ErrorState, LoadingState, StatusBadge } from "@/components/shared/feedback";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { fetchActiveSession } from "@/lib/auth-session";
import { displayName } from "@/lib/display-name";
import {
  listAppointments,
  listBilling,
  listDoctors,
  listMedicines,
  listPatients,
  queueDashboard
} from "@/lib/simrs-api";

const statCards = [
  { key: "patients", label: "Pasien", icon: Users },
  { key: "doctors", label: "Dokter", icon: Stethoscope },
  { key: "appointments", label: "Jadwal berobat", icon: CalendarClock },
  { key: "queues", label: "Antrian hari ini", icon: ClipboardList },
  { key: "medicines", label: "Obat", icon: Pill },
  { key: "invoices", label: "Tagihan", icon: CreditCard }
] as const;

export default function DashboardPage() {
  // SA-0022 F1: pakai resolver DUA PINTU (SSO dulu, lalu internal), bukan
  // fetchMe (axios GET /auth/me) yang SSO-only dan selalu 401 untuk staff
  // internal. Dibungkus arrow agar argumen konteks React Query tidak terbaca
  // sebagai `ssoOnly` (lihat app-layout.tsx / dashboard-shell.tsx).
  const me = useQuery({
    queryKey: ["auth-me"],
    queryFn: () => fetchActiveSession()
  });

  const [patients, doctors, appointments, queue, medicines, invoices] = useQueries({
    queries: [
      { queryKey: ["dashboard", "patients-total"], queryFn: () => listPatients({ page: 1, limit: 1 }) },
      { queryKey: ["dashboard", "doctors-total"], queryFn: () => listDoctors({ page: 1, limit: 1 }) },
      {
        queryKey: ["dashboard", "appointments-total"],
        queryFn: () => listAppointments({ page: 1, limit: 1 })
      },
      { queryKey: ["dashboard", "queue-dashboard"], queryFn: () => queueDashboard() },
      {
        queryKey: ["dashboard", "medicines-total"],
        queryFn: () => listMedicines({ page: 1, limit: 1 })
      },
      { queryKey: ["dashboard", "invoices-total"], queryFn: () => listBilling({ page: 1, limit: 1 }) }
    ]
  });

  const stats = useMemo(() => {
    return {
      patients: patients.data?.meta.total ?? 0,
      doctors: doctors.data?.meta.total ?? 0,
      appointments: appointments.data?.meta.total ?? 0,
      queues: queue.data?.length ?? 0,
      medicines: medicines.data?.meta.total ?? 0,
      invoices: invoices.data?.meta.total ?? 0
    };
  }, [appointments.data?.meta.total, doctors.data?.meta.total, invoices.data?.meta.total, medicines.data?.meta.total, patients.data?.meta.total, queue.data]);

  if (me.isLoading) {
    return (
      <PageContainer>
        <LoadingState label="Memuat dashboard…" />
      </PageContainer>
    );
  }

  if (me.isError || !me.data) {
    return (
      <PageContainer>
        <ErrorState message="Profil dashboard gagal dimuat." />
      </PageContainer>
    );
  }

  return (
    <PageContainer>
      {/* SA-SIMRS-0017: greeting NAMA SAJA — email/sub tidak pernah dirender. */}
      <PageHeader
        title="Dashboard"
        description={`Selamat datang, ${displayName(me.data)}`}
      />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {statCards.map((item) => {
          const Icon = item.icon;
          const value = stats[item.key];
          return (
            <Card key={item.key} className="shadow-card">
              <CardHeader className="pb-2">
                <CardDescription>{item.label}</CardDescription>
                <CardTitle className="text-2xl text-foreground">{value}</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="inline-flex items-center gap-2 text-xs text-muted-foreground">
                  <Icon className="size-4" />
                  Data langsung dari API
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base">Peran pengguna</CardTitle>
            <CardDescription>Hak akses yang dimiliki akun Anda</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {(me.data.roles ?? []).map((role: string) => (
                <Badge key={role} variant="outline">{role}</Badge>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-card">
          <CardHeader>
            <CardTitle className="text-base">Ringkasan antrian</CardTitle>
            <CardDescription>Kondisi ruang tunggu hari ini</CardDescription>
          </CardHeader>
          <CardContent>
            {queue.isLoading ? <LoadingState label="Memuat antrian…" /> : null}
            {queue.isError ? <ErrorState message="Antrian gagal dimuat." /> : null}
            {!queue.isLoading && !queue.isError ? (
              <div className="space-y-3">
                {(queue.data ?? []).slice(0, 6).map((entry) => (
                  <div
                    key={entry.id}
                    className="flex items-center justify-between gap-3 rounded-control px-3 py-2 text-sm"
                  >
                    <div>
                      <div className="font-medium">#{entry.number} — {entry.patient?.name ?? "Pasien tidak diketahui"}</div>
                      <div className="text-xs text-muted-foreground">
                        {entry.doctor?.name ?? "Semua dokter"}
                      </div>
                    </div>
                    <StatusBadge status={entry.status} />
                  </div>
                ))}
                {(queue.data ?? []).length === 0 ? (
                  <EmptyState message="Belum ada antrian hari ini." />
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </PageContainer>
  );
}
