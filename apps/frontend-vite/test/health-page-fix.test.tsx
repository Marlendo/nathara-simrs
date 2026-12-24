/**
 * @file health-page-fix.test.tsx — [DEV-SIMRS-0056] regresi kartu phantom
 *   `status/message/path/timestamp` di `/system-admin/health` + Redis opsional
 *   + kartu R2 kanonis.
 * @description Murni (tanpa browser/secret/PII). `api.get` di-stub in-memory.
 */
import { readFileSync } from "node:fs";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import axios from "axios";
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { api } from "../src/lib/api";
import {
  getDetailedHealth,
  isServiceConfigured,
  isServiceUp,
  mergeHealthIndicators,
  parseDetailedHealth,
  resolveServiceKeys
} from "../src/lib/health-api";
import SystemHealthPage from "../src/routes/system-admin-health";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const NEW_DTO = {
  success: true,
  data: {
    status: "ok",
    checkedAt: "2026-12-24T13:00:00.000Z",
    services: {
      database: { status: "up" },
      redis: { status: "not-configured" },
      r2: { status: "up" }
    }
  }
};

const FILTER_ENVELOPE = (status: number) => ({
  success: false,
  error: {
    status,
    message: "Health Check has failed!",
    path: "/v1/health/detailed",
    timestamp: "2026-12-24T12:44:24.000Z"
  }
});

function mockApiGet(result: { resolve?: unknown; reject?: unknown }): () => void {
  const original = api.get;
  api.get = (async () => {
    if (result.reject !== undefined) throw result.reject;
    return { data: result.resolve };
  }) as typeof api.get;
  return () => {
    api.get = original;
  };
}

function mockHttpError(status: number, body: unknown): unknown {
  return {
    isAxiosError: true,
    message: `Request failed with status code ${status}`,
    response: { status, data: body }
  };
}

function renderPage(data: unknown): string {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["health-detailed"], data);
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <SystemHealthPage />
    </QueryClientProvider>
  );
}

describe("DEV-SIMRS-0056 — health-api validasi runtime", () => {
  it("menerima DTO baru BE: database/r2 up, redis not-configured (bukan down)", async () => {
    const restore = mockApiGet({ resolve: NEW_DTO });
    try {
      const data = await getDetailedHealth();
      const services = mergeHealthIndicators(data);
      expect(data.status).toBe("ok");
      expect(services.database.status).toBe("up");
      expect(services.r2.status).toBe("up");
      expect(services.redis.status).toBe("not-configured");
      expect(isServiceUp(services.redis)).toBe(false);
      expect(isServiceConfigured(services.redis)).toBe(false);
      expect(Object.keys(services).sort()).toEqual(["database", "r2", "redis"]);
    } finally {
      restore();
    }
  });

  it("menerima Terminus parsial 503 yang terbukti berisi indicator valid", async () => {
    const terminus = {
      status: "error",
      info: { database: { status: "up" }, r2: { status: "up" } },
      error: { redis: { status: "down" } },
      details: {
        database: { status: "up" },
        r2: { status: "up" },
        redis: { status: "down" }
      }
    };
    const restore = mockApiGet({ reject: mockHttpError(503, terminus) });
    try {
      const services = mergeHealthIndicators(await getDetailedHealth());
      expect(Object.keys(services).sort()).toEqual(["database", "r2", "redis"]);
      expect(services.redis.status).toBe("down");
    } finally {
      restore();
    }
  });

  it("menolak envelope error 503/401/403 (tidak jadi data / kartu phantom)", async () => {
    for (const status of [503, 401, 403, 500]) {
      const restore = mockApiGet({ reject: mockHttpError(status, FILTER_ENVELOPE(status)) });
      try {
        let rejected = false;
        try {
          await getDetailedHealth();
        } catch (err) {
          rejected = axios.isAxiosError(err) === true;
        }
        expect(rejected, `envelope ${status} harus ditolak`).toBe(true);
        expect(() => parseDetailedHealth(FILTER_ENVELOPE(status))).toThrow();
      } finally {
        restore();
      }
    }
  });

  it("merge menyaring primitif & hasil kosong dianggap error", () => {
    const mixed = mergeHealthIndicators({
      status: 503,
      message: "Health Check has failed!",
      path: "/v1/health/detailed",
      timestamp: "2026-12-24T12:44:24.000Z"
    });
    expect(mixed).toEqual({});
    expect(() => parseDetailedHealth({ status: 503, message: "x", path: "/y" })).toThrow();
    expect(
      mergeHealthIndicators({
        services: {
          database: { status: "up" },
          bogus: "down",
          other: 42
        }
      })
    ).toEqual({ database: { status: "up" } });
    expect(
      resolveServiceKeys(
        { database: { status: "up" }, status: 503, message: "x" } as never,
        ["r2"]
      )
    ).toEqual(["database"]);
  });
});

describe("DEV-SIMRS-0056 — tampilan /system-admin/health", () => {
  it("Redis not-configured netral; hitungan hanya layanan terkonfigurasi; R2 tampil", () => {
    const html = renderPage(parseDetailedHealth(NEW_DTO));
    expect(html).toContain("Database");
    expect(html).toContain("Redis");
    expect(html).toContain("R2 (Penyimpanan Objek)");
    expect(html).toContain("Tidak dikonfigurasi");
    expect(html).toContain("2 dari 2 layanan online");
    expect(html).toContain("Semua layanan beroperasi normal");
    expect(html).not.toContain("Offline");
    expect(html).not.toContain("Ada layanan yang bermasalah");
    expect(html).not.toContain("0 dari 4");
  });

  it("service map kosong / kartu phantom jatuh ke ErrorState", () => {
    const html = renderPage({ status: 503, message: "x", path: "/y", timestamp: "z" });
    expect(html).toContain("Pemeriksaan Kesehatan Sistem");
    expect(html).not.toContain("dari 4 layanan online");
    expect(html).not.toContain(">status<");
    expect(html).not.toContain(">message<");
    expect(html).not.toContain(">path<");
    expect(html).not.toContain(">timestamp<");
  });

  it("meta kanonis memakai r2, bukan minio", () => {
    const page = read("../src/routes/system-admin-health.tsx");
    expect(page).toContain("  r2: {");
    expect(page).not.toContain("  minio: {");
    expect(page).toContain("resolveServiceKeys(services, SERVICE_META_KEYS)");
    expect(page).not.toContain("Object.keys(services)");
  });
});
