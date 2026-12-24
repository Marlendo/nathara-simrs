/**
 * @file health.controller.ts
 * @path apps/backend/src/modules/health/health.controller.ts
 * @description Controller REST API health: endpoint HTTP. Health check: status Postgres, Redis, MinIO, metrik sistem.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { HealthCheck, HealthCheckService } from "@nestjs/terminus";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";
import type { JwtPayload } from "../auth/types";

import { HealthDetailedService, type DetailedHealthDto } from "./health-detailed.service";
import { HospitalOverviewService } from "./hospital-overview.service";
import { MinioHealthIndicator } from "./minio.health";
import { PrismaHealthIndicator } from "./prisma.health";
import { SystemOverviewService } from "./system-overview.service";

@ApiTags("health")
@Controller("health")
export class HealthController {
  constructor(
    private readonly health: HealthCheckService,
    private readonly prismaHealth: PrismaHealthIndicator,
    private readonly minioHealth: MinioHealthIndicator,
    private readonly detailedService: HealthDetailedService,
    private readonly systemOverview: SystemOverviewService,
    private readonly hospitalOverviewService: HospitalOverviewService
  ) {}

  @Get()
  @HealthCheck()
  check() {
    return this.health.check([() => this.prismaHealth.isHealthy("database")]);
  }

  @Get("overview")
  @UseGuards(SupabaseSsoGuard, PermissionsGuard)
  @RequirePermissions("system.config")
  overview() {
    return this.systemOverview.getSystemAdminOverview();
  }

  @Get("hospital-overview")
  @UseGuards(SupabaseSsoGuard, PermissionsGuard)
  @RequirePermissions("reports.read")
  getHospitalOverview(@CurrentUser() user: JwtPayload, @Query("hospitalId") hospitalId?: string) {
    const scopedHospitalId = user.roles.includes("SYSTEM_ADMIN") ? hospitalId : user.hospitalId;
    return this.hospitalOverviewService.getOverview(scopedHospitalId);
  }

  /**
   * Dashboard admin (admin+SIMRS): jalankan tiap indicator mandiri agar satu
   * layanan down tidak diubah GlobalExceptionFilter menjadi envelope error
   * yang menimpa detail per-layanan. HTTP 200 + DTO stabil; probe publik
   * `/v1/health` dan `/v1/health/ready` tetap Terminus (503 bila DB down).
   * Redis opsional: REDIS_URL kosong = not-configured, bukan down.
   */
  @Get("detailed")
  @UseGuards(SupabaseSsoGuard, PermissionsGuard)
  @RequirePermissions("system.config")
  detailed(): Promise<DetailedHealthDto> {
    return this.detailedService.getDetailedHealth();
  }

  @Get("ready")
  @HealthCheck()
  ready() {
    return this.health.check([() => this.prismaHealth.isHealthy("database")]);
  }

  @Get("live")
  live() {
    return { status: "ok", timestamp: new Date().toISOString() };
  }
}
