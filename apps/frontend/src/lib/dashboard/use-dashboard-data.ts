"use client";

/**
 * @file use-dashboard-data.ts
 * @path apps/frontend/src/lib/dashboard/use-dashboard-data.ts
 * @description Satu titik pengumpulan data dashboard — HANYA API existing (NOL endpoint baru).
 * @see plan/sa_simrs_0008_audit_ui.md §6 (unwrap + Query + getApiErrorMessage) dan §9 (query keys).
 *
 * Prinsip "tanpa angka karangan": bila sumber gagal, nilai KPI = "—" + pesan error,
 * titik grafik yang gagal dilewati (bukan diisi 0), widget menampilkan ErrorState.
 */

import { useQueries, useQuery } from "@tanstack/react-query";
import { format, subDays } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  Activity as ActivityIcon,
  CalendarDays,
  ClipboardList,
  Pill,
  ReceiptText,
  Stethoscope,
  Users
} from "lucide-react";

import type {
  ChartPoint,
  DashboardViewModel,
  FeedView,
  KpiItem,
  KpiStatus,
  ViewState
} from "@/components/dashboard/types";
import { auditApi } from "@/lib/audit-api";
import { getDailyReport, getHospitalOverview } from "@/lib/hospital-admin-api";
import {
  getApiErrorMessage,
  listAppointments,
  listBilling,
  listDoctors,
  listMedicines,
  listPatients,
  listUsers,
  queueDashboard
} from "@/lib/simrs-api";
import type { Appointment, BillingInvoice, QueueEntry } from "@/lib/types";

const BILLING_PAGE_SIZE = 100;
const BILLING_MAX_PAGES = 20;

const APPOINTMENT_LABEL: Record<string, { label: string; tone: "info" | "warning" | "success" | "danger" }> = {
  SCHEDULED: { label: "Terjadwal", tone: "info" },
  CHECKED_IN: { label: "Check-in", tone: "info" },
  IN_PROGRESS: { label: "Berlangsung", tone: "warning" },
  COMPLETED: { label: "Selesai", tone: "success" },
  CANCELLED: { label: "Dibatalkan", tone: "danger" }
};

const QUEUE_LABEL: Record<string, { label: string; tone: "warning" | "info" | "success" | "danger" | "neutral" }> = {
  WAITING: { label: "Menunggu", tone: "warning" },
  CALLED: { label: "Dipanggil", tone: "info" },
  IN_PROGRESS: { label: "Dalam pelayanan", tone: "warning" },
  DONE: { label: "Selesai", tone: "success" },
  SKIP: { label: "Dilewati", tone: "neutral" },
  CANCEL: { label: "Dibatalkan", tone: "danger" }
};

const AUDIT_LABEL: Record<string, { label: string; tone: "success" | "danger" | "warning" }> = {
  SUCCESS: { label: "Berhasil", tone: "success" },
  FAILED: { label: "Gagal", tone: "danger" },
  ERROR: { label: "Error", tone: "danger" },
  WARNING: { label: "Peringatan", tone: "warning" }
};

const QUEUE_STATUS_ORDER = ["WAITING", "CALLED", "IN_PROGRESS", "DONE", "SKIP", "CANCEL"];

function timeLabel(iso: string): string {
  return format(new Date(iso), "HH:mm", { locale: idLocale });
}

function dateTimeLabel(iso: string): string {
  return format(new Date(iso), "dd MMM, HH:mm", { locale: idLocale });
}

function stateOf(query: {
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  refetch: () => unknown;
}): ViewState {
  return {
    loading: query.isLoading,
    error: query.isError ? getApiErrorMessage(query.error) : null,
    onRetry: () => { void query.refetch(); }
  };
}

function readKpi<T>(
  query: { data?: T; isLoading: boolean; isError: boolean; error: unknown },
  read: (data: T) => string | number | undefined,
  description: string
): Pick<KpiItem, "value" | "description" | "status"> {
  if (query.isLoading) {
    return { value: "—", description: "Memuat data…", status: "neutral" };
  }
  if (query.isError) {
    return { value: "—", description: getApiErrorMessage(query.error), status: "error" };
  }
  if (query.data === undefined) {
    return { value: "—", description: "Data tidak tersedia", status: "error" };
  }
  const raw = read(query.data);
  if (raw === undefined) {
    return { value: "—", description: "Data tidak tersedia", status: "error" };
  }
  return { value: String(raw), description, status: "ok" };
}

/** Ambil seluruh invoice aktif dari API yang sama — bukan angka estimasi. */
async function fetchInvoices(): Promise<BillingInvoice[]> {
  const first = await listBilling({ page: 1, limit: BILLING_PAGE_SIZE });
  const total = first.meta?.total ?? first.data.length;
  const pages = Math.min(Math.ceil(total / BILLING_PAGE_SIZE), BILLING_MAX_PAGES);
  if (pages <= 1) return first.data;

  const rest = await Promise.all(
    Array.from({ length: pages - 1 }, (_, index) =>
      listBilling({ page: index + 2, limit: BILLING_PAGE_SIZE })
    )
  );
  return [...first.data, ...rest.flatMap((page) => page.data)];
}

function appointmentFeed(rows: Appointment[]): Pick<FeedView, "items" | "description"> {
  const todayKey = new Date().toDateString();
  const today = rows
    .filter((row) => new Date(row.scheduledAt).toDateString() === todayKey)
    .sort((a, b) => new Date(a.scheduledAt).getTime() - new Date(b.scheduledAt).getTime());
  const shown = (today.length > 0 ? today : rows.slice(0, 5)).slice(0, 5);

  return {
    description: today.length > 0 ? "Janji terjadwal hari ini" : "Janji terbaru yang tercatat",
    items: shown.map((row) => {
      const presentation = APPOINTMENT_LABEL[row.status] ?? { label: row.status, tone: "info" as const };
      return {
        id: row.id,
        meta: timeLabel(row.scheduledAt),
        status: row.status,
        statusLabel: presentation.label,
        subtitle: `${row.doctor?.name ?? "Dokter"} · ${row.patient?.name ?? "Pasien"}`,
        title: row.patient?.name ?? "Janji temu",
        tone: presentation.tone
      };
    })
  };
}

function queueFeed(rows: QueueEntry[]): Pick<FeedView, "items" | "description"> {
  return {
    description: "Antrean tercatat hari ini",
    items: [...rows]
      .sort((a, b) => a.number - b.number)
      .slice(0, 5)
      .map((row) => {
        const presentation = QUEUE_LABEL[row.status] ?? { label: row.status, tone: "neutral" as const };
        return {
          id: row.id,
          meta: `Nomor ${row.number} · ${timeLabel(row.date)}`,
          status: row.status,
          statusLabel: presentation.label,
          subtitle: row.doctor?.name ?? "Dokter",
          title: row.patient?.name ?? "Pasien",
          tone: presentation.tone
        };
      })
  };
}

/** Hook dashboard — semua query memakai klien API existing + cookie sesi SSO. */
export function useDashboardData(): DashboardViewModel {
  const overview = useQuery({
    queryKey: ["hospital-admin-overview"],
    queryFn: getHospitalOverview,
    refetchInterval: 30_000
  });
  const today = useQuery({
    queryKey: ["dashboard", "daily-report", "today"],
    queryFn: () => getDailyReport(),
    refetchInterval: 30_000
  });
  const patients = useQuery({
    queryKey: ["dashboard", "patients"],
    queryFn: () => listPatients({ page: 1, limit: 5 }),
    staleTime: 60_000
  });
  const doctors = useQuery({
    queryKey: ["dashboard", "doctors"],
    queryFn: () => listDoctors({ page: 1, limit: 1 }),
    staleTime: 120_000
  });
  const medicines = useQuery({
    queryKey: ["dashboard", "medicines"],
    queryFn: () => listMedicines({ page: 1, limit: 1 }),
    staleTime: 120_000
  });
  const appointments = useQuery({
    queryKey: ["dashboard", "appointments"],
    queryFn: () => listAppointments({ page: 1, limit: 100 }),
    refetchInterval: 60_000
  });
  const queues = useQuery({
    queryKey: ["dashboard", "queues"],
    queryFn: () => queueDashboard(),
    refetchInterval: 30_000
  });
  const billing = useQuery({
    queryKey: ["dashboard", "billing"],
    queryFn: fetchInvoices,
    refetchInterval: 30_000
  });
  const users = useQuery({
    queryKey: ["dashboard", "users"],
    queryFn: listUsers,
    staleTime: 120_000
  });
  const activity = useQuery({
    queryKey: ["dashboard", "activity"],
    queryFn: () => auditApi.getLogs(1, 5),
    refetchInterval: 60_000
  });

  const trendDates = Array.from({ length: 7 }, (_, index) =>
    format(subDays(new Date(), 6 - index), "yyyy-MM-dd")
  );
  const trend = useQueries({
    queries: trendDates.map((date) => ({
      queryKey: ["dashboard", "visit-trend", date],
      queryFn: () => getDailyReport(date),
      staleTime: 300_000
    }))
  });

  const unpaid = billing.data?.filter((invoice) => invoice.status === "UNPAID").length;
  const kpiStatus: KpiStatus = unpaid !== undefined && unpaid > 0 ? "warn" : "ok";
  const queueStatus: KpiStatus =
    queues.data && queues.data.length > 20 ? "warn" : "ok";

  const kpis: KpiItem[] = [
    {
      icon: Users,
      id: "patients",
      label: "Total pasien",
      ...readKpi(patients, (data) => data.meta.total, "Pasien terdaftar di sistem")
    },
    {
      icon: Stethoscope,
      id: "doctors",
      label: "Total dokter",
      ...readKpi(doctors, (data) => data.meta.total, "Dokter terdaftar di sistem")
    },
    {
      icon: CalendarDays,
      id: "appointments",
      label: "Janji hari ini",
      ...readKpi(today, (data) => data.summary.appointments, "Janji temu terjadwal hari ini")
    },
    {
      icon: ClipboardList,
      id: "queues",
      label: "Antrean hari ini",
      ...readKpi(queues, (data) => data.length, "Antrean tercatat hari ini"),
      status: queues.isError || queues.isLoading
        ? queues.isError ? "error" : "neutral"
        : queueStatus
    },
    {
      icon: Pill,
      id: "medicines",
      label: "Obat",
      ...readKpi(medicines, (data) => data.meta.total, "Item obat dalam master data")
    },
    {
      icon: ReceiptText,
      id: "invoices-outstanding",
      label: "Tagihan belum lunas",
      ...readKpi(
        billing,
        (data) => data.filter((invoice) => invoice.status === "UNPAID").length,
        `Dari ${billing.data?.length ?? 0} tagihan yang dimuat`
      ),
      status: billing.isError || billing.isLoading ? (billing.isError ? "error" : "neutral") : kpiStatus
    },
    {
      icon: ActivityIcon,
      id: "visits",
      label: "Kunjungan hari ini",
      ...readKpi(today, (data) => data.summary.visits, "Kunjungan tercatat hari ini")
    },
    {
      icon: ReceiptText,
      id: "revenue",
      label: "Pendapatan hari ini",
      ...readKpi(today, (data) => data.summary.revenueFormatted, "Total tagihan dibuat hari ini")
    }
  ];

  const kpisLoading = [
    overview.isLoading,
    today.isLoading,
    patients.isLoading,
    doctors.isLoading,
    medicines.isLoading,
    appointments.isLoading,
    queues.isLoading,
    billing.isLoading
  ].some(Boolean);

  const failedTrend = trend.find((result) => result.isError);
  const trendState: ViewState = {
    loading: trend.some((result) => result.isLoading),
    error: failedTrend ? getApiErrorMessage(failedTrend.error) : null,
    onRetry: () => { trend.forEach((result) => { void result.refetch(); }); }
  };
  const trendPoints: ChartPoint[] = trend.flatMap((result, index) => {
    const date = trendDates[index];
    if (!date || !result.data) return [];
    return [
      {
        key: date,
        label: format(new Date(`${date}T12:00:00`), "dd MMM", { locale: idLocale }),
        value: result.data.summary.visits
      }
    ];
  });

  const queueState = stateOf(queues);
  const queueCounts = new Map<string, number>();
  for (const entry of queues.data ?? []) {
    queueCounts.set(entry.status, (queueCounts.get(entry.status) ?? 0) + 1);
  }
  const queuePoints: ChartPoint[] = QUEUE_STATUS_ORDER
    .filter((status) => (queueCounts.get(status) ?? 0) > 0)
    .map((status) => ({
      key: status,
      label: QUEUE_LABEL[status]?.label ?? status,
      value: queueCounts.get(status) ?? 0
    }));

  const todayState = stateOf(today);
  const billingPoints: ChartPoint[] = (today.data?.revenueByGuarantor ?? [])
    .filter((row) => row.total > 0)
    .map((row) => ({
      key: row.guarantorId ?? "UMUM",
      label: row.name,
      value: row.total,
      valueFormatted: row.totalFormatted
    }));

  const appointmentState: FeedView = {
    ...stateOf(appointments),
    ...appointmentFeed(appointments.data?.data ?? [])
  };
  const queueFeedView: FeedView = { ...queueState, ...queueFeed(queues.data ?? []) };
  const registrationFeed: FeedView = {
    ...stateOf(patients),
    description: "Pasien baru yang terdaftar",
    items: (patients.data?.data ?? []).slice(0, 5).map((row) => ({
      id: row.id,
      meta: dateTimeLabel(row.createdAt),
      status: "BARU",
      statusLabel: "Baru",
      subtitle: `No. RM ${row.mrn}`,
      title: row.name,
      tone: "info"
    }))
  };
  const staffFeed: FeedView = {
    ...stateOf(users),
    description: "Akun staf yang terdaftar",
    items: (users.data ?? []).slice(0, 5).map((row) => ({
      id: row.id,
      meta: row.email,
      status: row.status,
      statusLabel: row.status === "ACTIVE" ? "Aktif" : "Non-aktif",
      subtitle: row.roles.map((role) => role.name).join(", ") || "Tanpa peran",
      title: row.name,
      tone: row.status === "ACTIVE" ? "success" : "danger"
    }))
  };
  const activityFeed: FeedView = {
    ...stateOf(activity),
    description: "Jejak aktivitas sistem",
    items: (activity.data?.data ?? []).slice(0, 5).map((row) => {
      const presentation = AUDIT_LABEL[row.status] ?? { label: row.status, tone: "warning" as const };
      const moduleLabel = row.module.replaceAll("_", " ").toLocaleLowerCase("id-ID");
      return {
        id: row.id,
        meta: `${dateTimeLabel(row.createdAt)} · ${moduleLabel}`,
        status: row.status,
        statusLabel: presentation.label,
        subtitle: row.actor?.name ?? "Sistem",
        title: row.description || `${row.entity} · ${row.action}`,
        tone: presentation.tone
      };
    })
  };

  return {
    kpis,
    kpisLoading,
    hospitalName: overview.data?.hospitalName,
    generatedAtFormatted: overview.data?.generatedAt
      ? dateTimeLabel(overview.data.generatedAt)
      : undefined,

    visitTrend: { ...trendState, points: trendPoints },
    queueDistribution: { ...queueState, points: queuePoints },
    billingDistribution: { ...todayState, points: billingPoints },

    appointments: appointmentState,
    queues: queueFeedView,
    registrations: registrationFeed,
    staff: staffFeed,
    activity: activityFeed
  };
}
