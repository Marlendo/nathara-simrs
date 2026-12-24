/**
 * @file health-detailed.service.ts
 * @path apps/backend/src/modules/health/health-detailed.service.ts
 * @description Indicator mandiri untuk dashboard admin (DTO stabil, sanitasi error).
 * @see plan/sa_simrs_0031_health_page.md §8a
 */

import { Injectable } from "@nestjs/common";
import type { HealthIndicatorResult } from "@nestjs/terminus";

import { RedisService } from "../../shared/redis/redis.service";

import { MinioHealthIndicator } from "./minio.health";
import { PrismaHealthIndicator } from "./prisma.health";
import { RedisHealthIndicator } from "./redis.health";

export type DetailedServiceStatus = "up" | "down" | "not-configured";

export type DetailedHealthDto = {
  status: "ok" | "error";
  checkedAt: string;
  services: {
    database: { status: "up" | "down" };
    redis: { status: DetailedServiceStatus };
    r2: { status: "up" | "down" };
  };
};

@Injectable()
export class HealthDetailedService {
  constructor(
    private readonly prismaHealth: PrismaHealthIndicator,
    private readonly redisHealth: RedisHealthIndicator,
    private readonly minioHealth: MinioHealthIndicator,
    private readonly redis: RedisService
  ) {}

  async getDetailedHealth(): Promise<DetailedHealthDto> {
    const [database, redis, r2] = await Promise.all([
      this.probeService(() => this.prismaHealth.isHealthy("database")),
      this.probeRedis(),
      this.probeService(() => this.minioHealth.isHealthy("r2"))
    ]);
    const services: DetailedHealthDto["services"] = { database, redis, r2 };

    return {
      status: Object.values(services).some((s) => s.status === "down") ? "error" : "ok",
      checkedAt: new Date().toISOString(),
      services
    };
  }

  private async probeService(
    check: () => Promise<HealthIndicatorResult>
  ): Promise<{ status: "up" | "down" }> {
    try {
      const result = await check();
      const indicator = Object.values(result)[0];
      // Hanya status yang dikirim; indicator menanam objek Error mentah di `error`.
      return { status: indicator?.status === "up" ? "up" : "down" };
    } catch {
      return { status: "down" };
    }
  }

  private async probeRedis(): Promise<{ status: DetailedServiceStatus }> {
    if (!this.redis.isEnabled()) {
      return { status: "not-configured" };
    }
    return this.probeService(() => this.redisHealth.isHealthy("redis"));
  }
}
