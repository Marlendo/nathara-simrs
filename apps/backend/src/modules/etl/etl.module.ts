/**
 * @file etl.module.ts
 * @path apps/backend/src/modules/etl/etl.module.ts
 * @description [F8] Wiring DI modul ETL/data mart — aditif, guardauth tidak disentuh.
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { EtlController } from "./etl.controller";
import { EtlService } from "./etl.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [EtlController],
  providers: [EtlService],
  exports: [EtlService]
})
export class EtlModule {}
