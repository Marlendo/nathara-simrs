/**
 * @file beds.module.ts
 * @path apps/backend/src/modules/beds/beds.module.ts
 * @description [F1] Wiring modul Master Bed.
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { BedsController } from "./beds.controller";
import { BedsService } from "./beds.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [BedsController],
  providers: [BedsService],
  exports: [BedsService]
})
export class BedsModule {}
