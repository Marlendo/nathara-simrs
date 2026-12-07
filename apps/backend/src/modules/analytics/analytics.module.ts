/**
 * @file analytics.module.ts
 * @path apps/backend/src/modules/analytics/analytics.module.ts
 * @description [F8] Wiring DI dashboard/analitik/status PACS — aditif, auth tidak disentuh.
 */

import { Module } from "@nestjs/common";

import { ContextModule } from "../../shared/context/context.module";

import { AnalyticsController } from "./analytics.controller";
import { AnalyticsService } from "./analytics.service";

@Module({
  imports: [ContextModule],
  controllers: [AnalyticsController],
  providers: [AnalyticsService],
  exports: [AnalyticsService]
})
export class AnalyticsModule {}
