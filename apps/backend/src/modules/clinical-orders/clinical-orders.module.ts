/**
 * @file clinical-orders.module.ts
 * @path apps/backend/src/modules/clinical-orders/clinical-orders.module.ts
 * @description [F3] Modul NestJS order bersama + konsultasi + tindakan (wiring DI).
 * Lab/Radio dipakai dari service lama — tabel lama tidak dihapus, logika tidak diduplikasi.
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { LaboratoryModule } from "../laboratory/laboratory.module";
import { RadiologyModule } from "../radiology/radiology.module";

import { ClinicalOrdersController } from "./clinical-orders.controller";
import { ClinicalOrdersService } from "./clinical-orders.service";

@Module({
  imports: [AuditLogsModule, LaboratoryModule, RadiologyModule],
  controllers: [ClinicalOrdersController],
  providers: [ClinicalOrdersService],
  exports: [ClinicalOrdersService]
})
export class ClinicalOrdersModule {}
