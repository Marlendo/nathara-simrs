/**
 * @file result-validation.module.ts
 * @path apps/backend/src/modules/result-validation/result-validation.module.ts
 * @description [F4] Modul NestJS validasi hasil (wiring DI aditif). Modul auth tidak disentuh.
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { ResultValidationController } from "./result-validation.controller";
import { ResultValidationService } from "./result-validation.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [ResultValidationController],
  providers: [ResultValidationService],
  exports: [ResultValidationService]
})
export class ResultValidationModule {}
