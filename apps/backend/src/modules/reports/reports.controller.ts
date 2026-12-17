/**
 * @file reports.controller.ts
 * @path apps/backend/src/modules/reports/reports.controller.ts
 * @description Controller REST API reports: endpoint HTTP. Laporan operasional: ringkasan harian order RS.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import type { JwtPayload } from "../auth/types";

import { ReportsService } from "./reports.service";

@ApiTags("reports")
@Controller("reports")
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
@ApiBearerAuth()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get("daily")
  @RequirePermissions("reports.read")
  daily(
    @CurrentUser() user: JwtPayload,
    @Query("hospitalId") hospitalId?: string,
    @Query("date") date?: string
  ) {
    const scopedHospitalId = user.roles.includes("SYSTEM_ADMIN") ? hospitalId : user.hospitalId;
    return this.reports.getDailyReport(scopedHospitalId, date);
  }
}
