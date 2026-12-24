/**
 * @file health-api.ts
 * @path apps/frontend/src/lib/health-api.ts
 * @description API client health check infrastruktur + validasi runtime bentuk respons.
 * @see plan/sa_simrs_0031_health_page.md §8b
 *
 * Kontrak kanonis BE (`GET /v1/health/detailed`):
 * `{ success: true, data: { status, checkedAt, services: { database, redis, r2 } } }`
 * Redis opsional: `not-configured` bila REDIS_URL kosong (bukan `down`).
 * Bentuk Terminus lama (`info/details/error`) masih diterima bila tervalidasi.
 */

import axios from "axios";

import { api } from "./api";

export type HealthIndicatorStatus = {
  status: "up" | "down" | "not-configured";
  [key: string]: unknown;
};

export type DetailedHealthResponse = {
  status?: "ok" | "error";
  checkedAt?: string;
  services?: Record<string, HealthIndicatorStatus>;
  info?: Record<string, HealthIndicatorStatus>;
  details?: Record<string, HealthIndicatorStatus>;
  error?: Record<string, HealthIndicatorStatus>;
};

const VALID_SERVICE_STATUSES = new Set<HealthIndicatorStatus["status"]>([
  "up",
  "down",
  "not-configured"
]);

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isHealthIndicator(value: unknown): value is HealthIndicatorStatus {
  return (
    isRecord(value) &&
    typeof value.status === "string" &&
    VALID_SERVICE_STATUSES.has(value.status as HealthIndicatorStatus["status"])
  );
}

/** Envelope error GlobalExceptionFilter: `{success:false, error:{status,message,path,timestamp}}`. */
export function isErrorEnvelope(payload: unknown): boolean {
  if (!isRecord(payload)) return false;
  if (payload.success === false) return true;
  if (!isRecord(payload.error)) return false;
  const err = payload.error;
  if (typeof err.status === "number") return true;
  if (
    typeof err.message === "string" &&
    (typeof err.path === "string" || typeof err.timestamp === "string")
  ) {
    return true;
  }
  return false;
}

function unwrapHealth(payload: unknown): unknown {
  if (isErrorEnvelope(payload)) {
    throw new Error("Envelope error backend bukan data kesehatan layanan");
  }
  if (isRecord(payload) && "data" in payload) {
    const inner = (payload as { data?: unknown }).data;
    if (isErrorEnvelope(inner)) {
      throw new Error("Envelope error backend bukan data kesehatan layanan");
    }
    return inner;
  }
  return payload;
}

/**
 * Saring hanya entri berbentuk indicator valid ({status: up|down|not-configured}).
 * Primitif / field envelope (status:503, message, path, timestamp) dibuang.
 * Mengembalikan map kosong bila tak ada indicator valid.
 */
export function mergeHealthIndicators(
  data: DetailedHealthResponse | unknown
): Record<string, HealthIndicatorStatus> {
  if (isErrorEnvelope(data) || !isRecord(data)) return {};
  const sources = isRecord(data.services)
    ? [data.services, data.info, data.details, data.error]
    : [data.info, data.details, data.error];
  const merged: Record<string, HealthIndicatorStatus> = {};
  for (const source of sources) {
    if (!isRecord(source)) continue;
    for (const [key, value] of Object.entries(source)) {
      if (isHealthIndicator(value)) {
        // Buang field mentah (error indicator) agar detail koneksi tidak tampil di UI.
        merged[key] = { status: value.status };
      }
    }
  }
  return merged;
}

/** Kunci kartu: meta dikenal diprioritaskan; fallback hanya kunci dari map tervalidasi. */
export function resolveServiceKeys(
  services: Record<string, HealthIndicatorStatus>,
  knownKeys: readonly string[]
): string[] {
  const known = knownKeys.filter((key) => key in services);
  if (known.length > 0) return known;
  return Object.keys(services).filter((key) => isHealthIndicator(services[key]));
}

/** Validasi penuh: tolak envelope error dan respons tanpa indicator layanan valid. */
export function parseDetailedHealth(payload: unknown): DetailedHealthResponse {
  const unwrapped = unwrapHealth(payload);
  if (!isRecord(unwrapped) || isErrorEnvelope(unwrapped)) {
    throw new Error("Bentuk respons kesehatan tidak valid");
  }
  const services = mergeHealthIndicators(unwrapped);
  if (Object.keys(services).length === 0) {
    throw new Error("Tidak ada indicator layanan yang valid");
  }
  const result: DetailedHealthResponse = { ...unwrapped, services };
  if (unwrapped.status === "ok" || unwrapped.status === "error") {
    result.status = unwrapped.status;
  } else {
    delete result.status;
  }
  if (typeof unwrapped.checkedAt === "string") {
    result.checkedAt = unwrapped.checkedAt;
  }
  return result;
}

export async function getDetailedHealth(): Promise<DetailedHealthResponse> {
  try {
    const response = await api.get("/health/detailed");
    return parseDetailedHealth(response.data);
  } catch (error) {
    // Rescue hanya untuk Terminus parsial yang terbukti berisi indicator valid;
    // envelope error (401/403/500/503) dilempar lagi ke ErrorState / alur 403.
    if (axios.isAxiosError(error) && error.response?.data) {
      try {
        return parseDetailedHealth(error.response.data);
      } catch {
        throw error;
      }
    }
    throw error;
  }
}

export function isServiceUp(status: HealthIndicatorStatus | undefined): boolean {
  return status?.status === "up";
}

export function isServiceConfigured(status: HealthIndicatorStatus | undefined): boolean {
  return status !== undefined && status.status !== "not-configured";
}

export function isServiceDown(status: HealthIndicatorStatus | undefined): boolean {
  return status?.status === "down";
}
