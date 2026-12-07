"use client";

/**
 * @file charts.tsx
 * @path apps/frontend/src/components/dashboard/charts.tsx
 * @description Grafik reusable TANPA dependency baru: SVG + token tema (light/dark/high-contrast).
 * @see plan/sa_simrs_0008_audit_ui.md §4 (NOL chart lib) dan §7.2/§7.3 (token tema, bukan hardcode).
 *
 * Fitur: tooltip (hover + fokus keyboard), legend, responsif via viewBox/width,
 * serta state loading / empty / error memakai shared F4 `feedback/state.tsx`.
 * Komponen murni presentasional — data sudah dihitung feature layer.
 */

import { useState } from "react";
import type { ReactNode } from "react";

import type { ChartPoint, ViewState } from "./types";

import { EmptyState, ErrorState, LoadingState } from "@/components/shared/feedback";


const PALETTE = ["chart-1", "chart-2", "chart-3", "chart-4", "chart-5"] as const;

function chartColor(index: number): string {
  const token = PALETTE[index % PALETTE.length] ?? "chart-1";
  return `hsl(var(--${token}))`;
}

function ChartFrame({
  state,
  empty,
  children,
  className,
  emptyMessage = "Belum ada data untuk ditampilkan"
}: {
  state: ViewState;
  empty: boolean;
  children: ReactNode;
  className?: string;
  emptyMessage?: string;
}) {
  if (state.loading) return <LoadingState label="Memuat grafik…" className={className} />;
  if (state.error) {
    return <ErrorState message={state.error} onRetry={state.onRetry} className={className} />;
  }
  if (empty) return <EmptyState message={emptyMessage} className={className} />;
  return <div className={className}>{children}</div>;
}

function ChartTooltip({
  label,
  value,
  left = 50
}: {
  label: string;
  value: string;
  left?: number;
}) {
  return (
    <div
      className="pointer-events-none absolute -top-1 z-10 max-w-44 -translate-x-1/2 rounded-control border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-popover"
      style={{ left: `${Math.min(86, Math.max(14, left))}%` }}
    >
      <span className="font-semibold">{label}</span>
      <span className="ml-2 tabular-nums text-muted-foreground">{value}</span>
    </div>
  );
}

function Legend({ items }: { items: Array<{ label: string; index: number }> }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
      {items.map((item) => (
        <li className="flex items-center gap-1.5" key={item.label}>
          <span
            aria-hidden="true"
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: chartColor(item.index) }}
          />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

/** Grafik batang vertikal untuk deret waktu (mis. tren kunjungan harian). */
export function MetricBarChart({
  data,
  state,
  label = "Kunjungan"
}: {
  data: ChartPoint[];
  state: ViewState;
  label?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((point) => point.value));
  const slot = 600 / Math.max(data.length, 1);
  const barWidth = Math.min(52, slot * 0.55);

  return (
    <ChartFrame
      className="min-h-56 space-y-3"
      empty={data.length === 0}
      state={state}
    >
      <div className="relative h-52 w-full">
        <svg
          aria-label={`Grafik ${label.toLowerCase()} per tanggal`}
          className="h-full w-full"
          role="img"
          viewBox="0 0 600 210"
        >
          {[0, 0.5, 1].map((fraction) => {
            const y = 170 - fraction * 140;
            return (
              <line
                key={fraction}
                stroke="hsl(var(--border))"
                strokeDasharray="4 6"
                x1={0}
                x2={600}
                y1={y}
                y2={y}
              />
            );
          })}
          {data.map((point, index) => {
            const height = point.value > 0 ? Math.max(4, (point.value / max) * 140) : 0;
            const x = index * slot + (slot - barWidth) / 2;
            const y = 170 - height;
            return (
              <g
                aria-label={`${point.label}: ${point.value} ${label.toLowerCase()}`}
                className="cursor-default outline-none"
                key={point.key}
                onBlur={() => setActive(null)}
                onFocus={() => setActive(index)}
                onMouseEnter={() => setActive(index)}
                onMouseLeave={() => setActive(null)}
                role="img"
                tabIndex={0}
              >
                <rect
                  className="transition-opacity duration-150"
                  fill="hsl(var(--chart-1))"
                  height={height}
                  opacity={active === null || active === index ? 1 : 0.4}
                  rx={6}
                  width={barWidth}
                  x={x}
                  y={y}
                />
                <text
                  fill="hsl(var(--foreground))"
                  fontSize={11}
                  fontWeight={600}
                  textAnchor="middle"
                  x={x + barWidth / 2}
                  y={y - 6}
                >
                  {point.value}
                </text>
                <text
                  fill="hsl(var(--muted-foreground))"
                  fontSize={11}
                  textAnchor="middle"
                  x={x + barWidth / 2}
                  y={192}
                >
                  {point.label}
                </text>
              </g>
            );
          })}
        </svg>
        {active !== null && data[active] ? (
          <ChartTooltip
            label={data[active].label}
            left={((active + 0.5) / data.length) * 100}
            value={`${data[active].value} ${label.toLowerCase()}`}
          />
        ) : null}
      </div>
      <Legend items={[{ index: 0, label }]} />
    </ChartFrame>
  );
}

/** Donut untuk distribusi kategori (mis. status antrean). */
export function DonutChart({
  data,
  state,
  totalLabel = "Total"
}: {
  data: ChartPoint[];
  state: ViewState;
  totalLabel?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const total = data.reduce((sum, point) => sum + point.value, 0);
  const radius = 70;
  const circumference = 2 * Math.PI * radius;
  let cursor = 0;

  const segments = data.map((point, index) => {
    const length = total > 0 ? (point.value / total) * circumference : 0;
    const segment = {
      dash: `${length} ${circumference - length}`,
      index,
      length,
      offset: -cursor,
      point
    };
    cursor += length;
    return segment;
  });

  return (
    <ChartFrame
      className="flex min-h-56 flex-col items-center justify-center gap-3"
      empty={data.length === 0 || total === 0}
      state={state}
    >
      <div className="relative">
        <svg
          aria-label="Grafik distribusi"
          className="size-44"
          role="img"
          viewBox="0 0 200 200"
        >
          <circle cx={100} cy={100} fill="none" r={radius} stroke="hsl(var(--muted))" strokeWidth={22} />
          {segments
            .filter((segment) => segment.length > 0)
            .map(({ dash, index, offset, point }) => (
              <circle
                aria-label={`${point.label}: ${point.value}`}
                className="cursor-default outline-none transition-opacity duration-150"
                cx={100}
                cy={100}
                fill="none"
                key={point.key}
                onBlur={() => setActive(null)}
                onFocus={() => setActive(index)}
                onMouseEnter={() => setActive(index)}
                onMouseLeave={() => setActive(null)}
                opacity={active === null || active === index ? 1 : 0.4}
                r={radius}
                role="img"
                stroke={chartColor(index)}
                strokeDasharray={dash}
                strokeDashoffset={offset}
                strokeWidth={22}
                tabIndex={0}
                transform="rotate(-90 100 100)"
              />
            ))}
          <text
            fill="hsl(var(--foreground))"
            fontSize={26}
            fontWeight={700}
            textAnchor="middle"
            x={100}
            y={99}
          >
            {active !== null && data[active] ? data[active].value : total}
          </text>
          <text
            className="font-sans"
            fill="hsl(var(--muted-foreground))"
            fontSize={11}
            textAnchor="middle"
            x={100}
            y={120}
          >
            {active !== null && data[active] ? data[active].label : totalLabel}
          </text>
        </svg>
        {active !== null && data[active] ? (
          <ChartTooltip
            label={data[active].label}
            value={data[active].valueFormatted ?? String(data[active].value)}
          />
        ) : null}
      </div>
      <Legend
        items={data.map((point, index) => ({
          index,
          label: `${point.label} (${point.value})`
        }))}
      />
    </ChartFrame>
  );
}

/** Bar list horizontal untuk peringkat nilai (mis. pendapatan per penjamin). */
export function BarListChart({
  data,
  state,
  emptyMessage
}: {
  data: ChartPoint[];
  state: ViewState;
  emptyMessage?: string;
}) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((point) => point.value));

  return (
    <ChartFrame
      className="min-h-56 space-y-3"
      empty={data.length === 0}
      emptyMessage={emptyMessage}
      state={state}
    >
      {data.map((point, index) => (
        <div
          className="space-y-1 rounded-control px-1 py-0.5"
          key={point.key}
          onMouseEnter={() => setActive(index)}
          onMouseLeave={() => setActive(null)}
        >
          <div className="flex items-baseline justify-between gap-3 text-xs">
            <span className="truncate font-medium text-foreground">{point.label}</span>
            <span className="shrink-0 tabular-nums text-muted-foreground">
              {point.valueFormatted ?? point.value}
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className="h-full rounded-full transition-[width,opacity] duration-200"
              style={{
                backgroundColor: chartColor(index),
                opacity: active === null || active === index ? 1 : 0.5,
                width: `${(point.value / max) * 100}%`
              }}
            />
          </div>
        </div>
      ))}
    </ChartFrame>
  );
}
