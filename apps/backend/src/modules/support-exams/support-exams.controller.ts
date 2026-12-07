/**
 * @file support-exams.controller.ts
 * @path apps/backend/src/modules/support-exams/support-exams.controller.ts
 * @description [F7 / M9] REST penunjang "Lainnya" ekstensibel (tahap 7).
 * Endpoint BARU memakai SupabaseSsoGuard kanonis SAJA (admin+SIMRS exact).
 * Otorisasi peran klinis = matriks Fase 7 di atas guard (bukan guard baru).
 * NOL login lokal, NOL seed demo, NOL portal pasien, NOL jalur billing baru.
 * @see plan/sa_simrs_0006_roadmap_fase.md Fase 7
 */

import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import {
  CreateSupportCatalogDto,
  CreateSupportOrderDto,
  InputSupportResultDto,
  ListSupportCatalogDto,
  ListSupportOrdersDto,
  SetSupportCatalogActiveDto,
  SetSupportOrderStatusDto,
  SetSupportResultStatusDto
} from "./dto/support-exam.dto";
import { F7Actor, SupportExamsService } from "./support-exams.service";

@ApiTags("f7-support-exams")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("support-exams")
export class SupportExamsController {
  constructor(private readonly exams: SupportExamsService) {}

  // ── Katalog ekstensibel: tipe baru = baris baru, tanpa deploy kode ──
  @Get("catalog")
  listCatalog(@Query() query: ListSupportCatalogDto) {
    return this.exams.listCatalog(query);
  }

  @Post("catalog")
  createCatalog(@CurrentUser() actor: F7Actor, @Body() dto: CreateSupportCatalogDto) {
    return this.exams.createCatalog(actor, dto);
  }

  @Patch("catalog/:id")
  setCatalogActive(
    @CurrentUser() actor: F7Actor,
    @Param("id") id: string,
    @Body() dto: SetSupportCatalogActiveDto
  ) {
    return this.exams.setCatalogActive(actor, id, dto);
  }

  // ── Rute statis SEBELUM :id agar tidak tertelan parameter ──
  /** [F4 kontrak] Hanya hasil APPROVED yang "tersedia". */
  @Get("orders/available")
  available(@Query() query: ListSupportOrdersDto) {
    return this.exams.listAvailable(query);
  }

  @Get("orders")
  list(@Query() query: ListSupportOrdersDto) {
    return this.exams.list(query);
  }

  @Post("orders")
  create(@CurrentUser() actor: F7Actor, @Body() dto: CreateSupportOrderDto) {
    return this.exams.create(actor, dto);
  }

  @Get("orders/:id")
  get(@Param("id") id: string) {
    return this.exams.get(id);
  }

  @Patch("orders/:id/status")
  setStatus(@CurrentUser() actor: F7Actor, @Param("id") id: string, @Body() dto: SetSupportOrderStatusDto) {
    return this.exams.setStatus(actor, id, dto);
  }

  @Post("orders/:id/result")
  inputResult(@CurrentUser() actor: F7Actor, @Param("id") id: string, @Body() dto: InputSupportResultDto) {
    return this.exams.inputResult(actor, id, dto);
  }

  /** [AC-1] Validasi hasil memakai rantai F4 yang sama dengan Lab/Radio. */
  @Patch("orders/:id/result/status")
  setResultStatus(
    @CurrentUser() actor: F7Actor,
    @Param("id") id: string,
    @Body() dto: SetSupportResultStatusDto
  ) {
    return this.exams.setResultStatus(actor, id, dto);
  }

  /** [AC-1] Item untuk jalur BillingInvoice tunggal F6 (tarif DITAHAN). */
  @Get("orders/:id/billable")
  billable(@Param("id") id: string) {
    return this.exams.billableItem(id);
  }
}
