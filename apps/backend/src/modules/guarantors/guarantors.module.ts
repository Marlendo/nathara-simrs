/**
 * @file guarantors.module.ts
 * @path apps/backend/src/modules/guarantors/guarantors.module.ts
 * @description [F2] Modul NestJS master Penjamin — wiring DI (SSO guard kanonis, tanpa auth lokal).
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { GuarantorsController } from "./guarantors.controller";
import { GuarantorsService } from "./guarantors.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [GuarantorsController],
  providers: [GuarantorsService],
  exports: [GuarantorsService]
})
export class GuarantorsModule {}
