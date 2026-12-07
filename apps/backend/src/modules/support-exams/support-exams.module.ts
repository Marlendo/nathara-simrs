/**
 * @file support-exams.module.ts
 * @path apps/backend/src/modules/support-exams/support-exams.module.ts
 * @description [F7] Modul NestJS penunjang "Lainnya" — wiring DI aditif.
 * Modul auth/guard/sesi TIDAK disentuh; endpoint memakai SupabaseSsoGuard kanonis.
 */

import { Module } from "@nestjs/common";

import { ContextModule } from "../../shared/context/context.module";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";

import { SupportExamsController } from "./support-exams.controller";
import { SupportExamsService } from "./support-exams.service";

@Module({
  imports: [AuditLogsModule, ContextModule],
  controllers: [SupportExamsController],
  providers: [SupportExamsService],
  exports: [SupportExamsService]
})
export class SupportExamsModule {}
