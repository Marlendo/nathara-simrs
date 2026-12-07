/**
 * @file rooms.module.ts
 * @path apps/backend/src/modules/rooms/rooms.module.ts
 * @description [F1] Wiring modul Master Ruang.
 */

import { Module } from "@nestjs/common";

import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { RoomsController } from "./rooms.controller";
import { RoomsService } from "./rooms.service";

@Module({
  imports: [AuditLogsModule],
  controllers: [RoomsController],
  providers: [RoomsService],
  exports: [RoomsService]
})
export class RoomsModule {}
