"use client";

/**
 * @file operational-overview.tsx
 * @path apps/frontend/src/components/dashboard/operational-overview.tsx
 * @description Dashboard premium: KPI, tren/distribusi, dan widget operasional rumah sakit.
 * @see plan/sa_simrs_0008_audit_ui.md §9 (lapis dashboard tipis), §5 D4/D5, §7 (token & bahasa ID).
 *
 * MURNI presentasional — seluruh angka berasal dari hook `useDashboardData()` yang
 * memakai API existing. NOL mock, NOL angka karangan, NOL perubahan route/SSO/BE.
 */


import { BarListChart, DonutChart, MetricBarChart } from "./charts";
import { ActivityFeed, SummaryPill } from "./feed";
import { StatCard, StatCardSkeleton } from "./stat-card";
import type { DashboardViewModel } from "./types";
import { ChartCard, WidgetCard } from "./widget-card";

import { PageContainer, PageHeader, SectionHeader } from "@/components/shared/page";

export function OperationalOverview({ data }: { data: DashboardViewModel }) {
  return (
    <PageContainer className="px-0 py-0 md:px-0" wide>
      <PageHeader
        title="Dashboard"
        description="Ringkasan aktivitas dan operasional rumah sakit"
        action={
          data.hospitalName ? (
            <SummaryPill label="Unit" value={data.hospitalName} className="max-w-56" />
          ) : null
        }
      />

      <section aria-label="Indikator utama" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.kpisLoading
          ? Array.from({ length: 8 }, (_, index) => <StatCardSkeleton key={index} />)
          : data.kpis.map((kpi) => <StatCard item={kpi} key={kpi.id} />)}
      </section>

      <section className="space-y-4">
        <SectionHeader
          title="Tren dan distribusi"
          description="Ringkasan operasional berdasarkan data yang tersedia dari sistem"
        />
        <div className="grid gap-4 lg:grid-cols-3">
          <ChartCard
            className="lg:col-span-1"
            description="Jumlah kunjungan per hari pada 7 hari terakhir"
            title="Tren kunjungan"
          >
            <MetricBarChart
              data={data.visitTrend.points}
              label="Kunjungan"
              state={data.visitTrend}
            />
          </ChartCard>
          <ChartCard
            description="Komposisi status antrean hari ini"
            title="Distribusi antrean"
          >
            <DonutChart
              data={data.queueDistribution.points}
              state={data.queueDistribution}
              totalLabel="Antrean"
            />
          </ChartCard>
          <ChartCard
            description="Pendapatan hari ini per penjamin"
            title="Billing"
          >
            <BarListChart
              data={data.billingDistribution.points}
              emptyMessage="Belum ada pendapatan yang tercatat hari ini"
              state={data.billingDistribution}
            />
          </ChartCard>
        </div>
      </section>

      <section className="space-y-4">
        <SectionHeader
          title="Ringkasan operasional"
          description="Aktivitas terkini di seluruh unit rumah sakit"
        />
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          <WidgetCard
            description={data.appointments.description}
            state={data.appointments}
            title="Janji terkini"
          >
            <ActivityFeed
              emptyMessage="Belum ada janji untuk hari ini"
              items={data.appointments.items}
            />
          </WidgetCard>
          <WidgetCard
            description={data.queues.description}
            state={data.queues}
            title="Snapshot antrean"
          >
            <ActivityFeed
              emptyMessage="Belum ada antrean hari ini"
              items={data.queues.items}
            />
          </WidgetCard>
          <WidgetCard
            description="Pasien baru yang terdaftar"
            state={data.registrations}
            title="Registrasi terkini"
          >
            <ActivityFeed
              emptyMessage="Belum ada registrasi baru"
              items={data.registrations.items}
            />
          </WidgetCard>
          <WidgetCard
            description="Akun staf yang terdaftar"
            state={data.staff}
            title="Staf"
          >
            <ActivityFeed emptyMessage="Belum ada staf tercatat" items={data.staff.items} />
          </WidgetCard>
          <WidgetCard
            description="Jejak aktivitas sistem"
            state={data.activity}
            title="Aktivitas"
          >
            <ActivityFeed
              emptyMessage="Belum ada aktivitas tercatat"
              items={data.activity.items}
            />
          </WidgetCard>
        </div>
      </section>

      {data.generatedAtFormatted ? (
        <p className="text-xs text-muted-foreground">
          Data diperbarui: {data.generatedAtFormatted} · beberapa data diperbarui otomatis setiap 30 detik
        </p>
      ) : null}
    </PageContainer>
  );
}
