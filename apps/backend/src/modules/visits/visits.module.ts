/**
 * @file visits.module.ts
 * @path apps/backend/src/modules/visits/visits.module.ts
 * @description Modul NestJS visits: wiring dependency injection. Kunjungan klinis: registrasi kunjungan, diagnosis, hubungan ke rekam medis.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";
// [SA-SIMRS-0033 §3.8] Baca resume internal via MedicalRecordsService existing.
import { MedicalRecordsModule } from "../medical-records/medical-records.module";
// [F5] `end` didelegasikan ke layanan penutupan (cek lunas/RME/penanda + audit).
import { VisitClosureModule } from "../visit-closure/visit-closure.module";

import { VisitsController } from "./visits.controller";
import { VisitsService } from "./visits.service";

@Module({
  imports: [AuditLogsModule, MedicalRecordsModule, VisitClosureModule],
  controllers: [VisitsController],
  providers: [VisitsService],
  exports: [VisitsService]
})
export class VisitsModule {}

