/**
 * @file quality-dashboard.module.ts
 * @path apps/backend/src/modules/quality-dashboard/quality-dashboard.module.ts
 * @description [F7] Modul NestJS dashboard Mutu — wiring DI aditif. Modul auth tidak disentuh.
 */

import { Module } from "@nestjs/common";

import { ContextModule } from "../../shared/context/context.module";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { QualityDashboardController } from "./quality-dashboard.controller";
import { QualityDashboardService } from "./quality-dashboard.service";

@Module({
  imports: [AuditLogsModule, ContextModule],
  controllers: [QualityDashboardController],
  providers: [QualityDashboardService],
  exports: [QualityDashboardService]
})
export class QualityDashboardModule {}
