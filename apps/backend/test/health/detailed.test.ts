/**
 * DEV-SIMRS-0056 — regression `/v1/health/detailed`
 * Runner: bun test apps/backend/test/health/detailed.test.ts
 *
 * Murni in-memory (indicator di-stub), ZERO koneksi DB/Redis/R2 nyata,
 * ZERO secret/PII. Memastikan DTO stabil HTTP 200, Redis opsional
 * `not-configured`, sanitasi error indicator, dan guard admin+SIMRS utuh.
 */

import "reflect-metadata";

import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { HealthDetailedService } from "../../src/modules/health/health-detailed.service";
import { RedisService } from "../../src/shared/redis/redis.service";

const SECRET_CANARY = "postgres://simrs_app:JANGAN_BOCOR@db.internal:5432/simrs";

function stubIndicator(status: "up" | "down", throwWithCanary = false) {
  return {
    isHealthy: async (key: string) => {
      if (throwWithCanary) {
        throw new Error(`koneksi gagal ke ${SECRET_CANARY}`);
      }
      return { [key]: { status } };
    }
  };
}

function makeService(opts: {
  redisUrl?: string;
  database?: "up" | "down";
  redis?: "up" | "down";
  r2?: "up" | "down";
  throwCanary?: boolean;
  databaseThrowCanary?: boolean;
}) {
  const prismaHealth = stubIndicator(
    opts.database ?? "up",
    opts.databaseThrowCanary ?? opts.throwCanary
  ) as never;
  const redisHealth = stubIndicator(opts.redis ?? "up", opts.throwCanary) as never;
  const minioHealth = stubIndicator(opts.r2 ?? "up", opts.throwCanary) as never;
  // REDIS_URL kosong memakai RedisService asli (client null); yang terkonfigurasi
  // di-stub agar test tidak membuka socket Redis sama sekali.
  const redis = (opts.redisUrl ? { isEnabled: () => true } : new RedisService("")) as never;
  return new HealthDetailedService(prismaHealth, redisHealth, minioHealth, redis);
}

describe("DEV-SIMRS-0056 — GET /v1/health/detailed DTO & Redis opsional", () => {
  it("REDIS_URL kosong → 200 DTO, database up, r2 up, redis not-configured", async () => {
    const dto = await makeService({ redisUrl: "" }).getDetailedHealth();
    expect(dto.status).toBe("ok");
    expect(dto.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(dto.services).toEqual({
      database: { status: "up" },
      redis: { status: "not-configured" },
      r2: { status: "up" }
    });
    expect(JSON.stringify(dto)).not.toContain("error");
  });

  it("Redis terkonfigurasi + ping sukses → up; gagal → down (sanitasi error)", async () => {
    const ok = await makeService({ redisUrl: "redis://127.0.0.1:6379", redis: "up" }).getDetailedHealth();
    expect(ok.services.redis).toEqual({ status: "up" });
    expect(ok.status).toBe("ok");

    const bad = await makeService({
      redisUrl: "redis://127.0.0.1:6379",
      redis: "down",
      throwCanary: true
    }).getDetailedHealth();
    expect(bad.services.redis).toEqual({ status: "down" });
    expect(bad.status).toBe("error");
    expect(JSON.stringify(bad)).not.toContain(SECRET_CANARY);
    expect(JSON.stringify(bad)).not.toContain("koneksi gagal");
  });

  it("database / r2 down → status error, error indicator tidak dibocorkan", async () => {
    const dto = await makeService({ database: "down", databaseThrowCanary: true }).getDetailedHealth();
    expect(dto.services.database).toEqual({ status: "down" });
    expect(dto.services.r2).toEqual({ status: "up" });
    expect(dto.status).toBe("error");
    expect(JSON.stringify(dto)).not.toContain(SECRET_CANARY);
    expect(dto.services.database).not.toHaveProperty("error");
    expect(dto.services.database).not.toHaveProperty("message");
  });

  it("guard admin+SIMRS utuh; probe /v1/health dan /ready tetap Terminus", () => {
    const source = readFileSync(
      new URL("../../src/modules/health/health.controller.ts", import.meta.url),
      "utf8"
    );
    const detailedBlock = source.slice(source.indexOf('@Get("detailed")'), source.indexOf('@Get("ready")'));
    expect(detailedBlock).toContain("@UseGuards(SupabaseSsoGuard, PermissionsGuard)");
    expect(detailedBlock).toContain('@RequirePermissions("system.config")');
    expect(detailedBlock).not.toContain("@HealthCheck()");
    expect(source).toContain('@Get("ready")\n  @HealthCheck()');
    expect(source).toContain('@Get()\n  @HealthCheck()');
  });
});
