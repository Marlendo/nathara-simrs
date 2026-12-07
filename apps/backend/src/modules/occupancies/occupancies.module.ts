/**
 * @file occupancies.module.ts
 * @path apps/backend/src/modules/occupancies/occupancies.module.ts
 * @description [F1] Wiring modul hunian bed (masuk/pindah/keluar atomik).
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { OccupanciesController } from "./occupancies.controller";
import { OccupanciesService } from "./occupancies.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [OccupanciesController],
  providers: [OccupanciesService],
  exports: [OccupanciesService]
})
export class OccupanciesModule {}
