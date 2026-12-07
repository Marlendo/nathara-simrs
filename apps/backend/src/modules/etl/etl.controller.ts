/**
 * @file etl.controller.ts
 * @path apps/backend/src/modules/etl/etl.controller.ts
 * @description [F8 / AC-1] Endpoint observabilitas + retry ETL. Endpoint BARU memakai
 * SupabaseSsoGuard kanonis SAJA — NOL perubahan guard/matriks peran/sesi.
 * Retry HANYA untuk jendela H-1 yang sama; backfill historis butuh persetujuan.
 */

import {
  Controller,
  DefaultValuePipe,
  Get,
  ParseIntPipe,
  Post,
  Query,
  UseGuards
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard, type SsoUser } from "../auth/supabase-sso.guard";

import { EtlService } from "./etl.service";

@ApiTags("f8-etl")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("etl")
export class EtlController {
  constructor(private readonly etl: EtlService) {}

  @Get("status")
  status() {
    return this.etl.status();
  }

  @Get("runs")
  runs(@Query("limit", new DefaultValuePipe(20), new ParseIntPipe()) limit: number) {
    return this.etl.listRuns(limit);
  }

  /** Retry idempoten untuk H-1 yang sama — BUKAN backfill historis. */
  @Post("run")
  trigger(@CurrentUser() actor: SsoUser) {
    return this.etl.run("MANUAL_RETRY", actor.sub);
  }
}
