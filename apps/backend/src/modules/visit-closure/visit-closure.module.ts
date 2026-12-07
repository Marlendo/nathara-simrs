/**
 * @file visit-closure.module.ts
 * @path apps/backend/src/modules/visit-closure/visit-closure.module.ts
 * @description [F5] Modul NestJS penutupan kunjungan (wiring DI aditif). Modul auth tidak disentuh.
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { VisitClosureController } from "./visit-closure.controller";
import { VisitClosureService } from "./visit-closure.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [VisitClosureController],
  providers: [VisitClosureService],
  exports: [VisitClosureService]
})
export class VisitClosureModule {}
