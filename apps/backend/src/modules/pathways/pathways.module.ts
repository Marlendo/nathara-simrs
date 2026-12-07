/**
 * @file pathways.module.ts
 * @path apps/backend/src/modules/pathways/pathways.module.ts
 * @description [F1] Wiring modul 3 jalur (delegasi ke VisitsService yang sudah ADA).
 */

import { Module } from "@nestjs/common";

import { VisitsModule } from "../visits/visits.module";

import { PathwaysController } from "./pathways.controller";

@Module({
  imports: [VisitsModule],
  controllers: [PathwaysController]
})
export class PathwaysModule {}
