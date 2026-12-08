/**
 * @file f8-api.ts
 * @path apps/frontend/src/lib/f8-api.ts
 * @description [F8] Klien API ETL/data mart + dashboard 4 kelompok + analitik keputusan
 * + status PACS. Cookie sesi SSO httpOnly via `api` (withCredentials): NOL token lokal.
 * @see apps/backend/src/modules/etl/F8_FASE8_AD.md
 */

import { api } from "@/lib/api";
import { getApiErrorMessage } from "@/lib/simrs-api";

export type MartFact = {
  metricCode: string;
  label: string;
  dimension: string;
  unit: string;
  value: number;
  valueFormatted: string | null;
};

export type MartGroup = {
  code: string;
  source: string;
  status: string;
  metrics: MartFact[];
  note: string;
};

export type ApprovedIndicator = {
  id: string;
  code: string;
  name: string;
  category: string | null;
  definition: string | null;
  source: string | null;
};

export type MartMeta = {
  status: string;
  businessDate: string;
  runKey: string;
  finishedAt: string | null;
  sourceWindow: { start: string; end: string };
  note: string;
};

export type F8Dashboard = {
  mart: MartMeta;
  groups: MartGroup[];
  indicatorPolicy: {
    status: string;
    approvedDefinitions: ApprovedIndicator[];
    note: string;
  };
  sourcePolicy: string;
  generatedAt: string;
};

export type F8Decision = {
  framework: {
    packages: string[];
    consumer: string;
    source: string;
    schedule: string;
  };
  packages: Array<{
    code: string;
    status: string;
    indicators: ApprovedIndicator[];
    note: string;
  }>;
  supportingFacts: Array<MartFact & { groupCode: string }>;
  supportingNote: string;
  mart: MartMeta;
  generatedAt: string;
};

export type F8PacsStatus = {
  integrated: boolean;
  status: string;
  claim: string;
  spec: Record<string, string>;
  existingCapability: string;
  source: string;
};

export type EtlRunRow = {
  id: string;
  runKey: string;
  trigger: string;
  status: string;
  attempt: number;
  sources: string;
  sourceRows: number;
  writtenRows: number;
  failedRows: number;
  durationMs: number;
  errorCode: string | null;
  windowStart: string;
  windowEnd: string;
  startedAt: string;
  finishedAt: string | null;
};

export type EtlStatus = {
  schedule: Record<string, string>;
  latest: Pick<
    EtlRunRow,
    | "runKey"
    | "status"
    | "sourceRows"
    | "writtenRows"
    | "failedRows"
    | "durationMs"
    | "errorCode"
    | "windowStart"
    | "windowEnd"
    | "finishedAt"
  > | null;
};

function unwrap<T>(payload: unknown): T {
  const body = payload as { success?: boolean; data?: T; error?: { message?: string } };
  if (body && body.success === false) throw new Error(body.error?.message ?? "Request gagal");
  return (body?.data ?? body) as T;
}

export { getApiErrorMessage };

export function getF8Dashboard(date?: string): Promise<F8Dashboard> {
  return api.get("/analytics/dashboard", { params: date ? { date } : undefined }).then((res) => unwrap<F8Dashboard>(res.data));
}

export function getF8Decision(date?: string): Promise<F8Decision> {
  return api.get("/analytics/decision", { params: date ? { date } : undefined }).then((res) => unwrap<F8Decision>(res.data));
}

export function getF8PacsStatus(): Promise<F8PacsStatus> {
  return api.get("/analytics/pacs-status").then((res) => unwrap<F8PacsStatus>(res.data));
}

export function getEtlStatus(): Promise<EtlStatus> {
  return api.get("/etl/status").then((res) => unwrap<EtlStatus>(res.data));
}

export function listEtlRuns(limit = 20): Promise<EtlRunRow[]> {
  return api.get("/etl/runs", { params: { limit } }).then((res) => unwrap<EtlRunRow[]>(res.data));
}

export function triggerEtlRun(): Promise<{ status: string; runKey: string; failedRows: number }> {
  return api.post("/etl/run").then((res) => unwrap<{ status: string; runKey: string; failedRows: number }>(res.data));
}
