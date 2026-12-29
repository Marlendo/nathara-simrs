/**
 * @file billing.controller.ts
 * @path apps/backend/src/modules/billing/billing.controller.ts
 * @description Controller REST API billing: endpoint HTTP. Billing & pembayaran: invoice, tagihan kunjungan, metode bayar.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Body, Controller, Get, Param, Post, Put, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle } from "@nestjs/throttler";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { CurrentUser } from "../../common/auth/current-user.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import { PaginationQueryDto } from "../../common/pagination/pagination";
import { DoorResolutionGuard } from "../auth/door-resolution.guard";
import { InternalAudience } from "../auth/internal-audience.decorator";
import type { JwtPayload } from "../auth/types";

import { BillingService } from "./billing.service";
import { BillingListQueryDto } from "./dto/billing-list-query.dto";
import { CreateInvoiceDto } from "./dto/create-invoice.dto";

@ApiTags("billing")
@ApiBearerAuth()
@UseGuards(DoorResolutionGuard, PermissionsGuard)
@InternalAudience("staff")
// SA-SIMRS-0015: data dashboard — bucket `login` (5/mnt) HANYA untuk kredensial SSO.
@SkipThrottle({ login: true })
@Controller("billing")
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @RequirePermissions("billing.read")
  @Get()
  async list(@Query() query: PaginationQueryDto) {
    const result = await this.billing.list(query);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("billing.read")
  @Get("me")
  async listMine(@ActorId() userId: string, @Query() query: BillingListQueryDto) {
    const result = await this.billing.listMine(userId, query);
    return { success: true, data: result.data, meta: result.meta };
  }

  /**
   * [F6 / AC-1] Status arsip jalur warisan. Guard yang sama (DoorResolutionGuard +
   * PermissionsGuard) — tidak ada endpoint tulis untuk Billing/BillingItemV2/Payment.
   */
  @RequirePermissions("billing.read")
  @Get("legacy/status")
  legacyStatus() {
    return this.billing.legacyStatus();
  }

  /** [D3 / F-01] Deklarasi SEBELUM `@Get(":id")`; permission `billing.read` (tanpa visits.read). */
  @RequirePermissions("billing.read")
  @Get("visit-options")
  async visitOptions(@CurrentUser() actor: JwtPayload, @Query() query: PaginationQueryDto) {
    const result = await this.billing.visitOptions(query, actor);
    return { success: true, data: result.data, meta: result.meta };
  }

  @RequirePermissions("billing.read")
  @Get(":id")
  get(@Param("id") id: string) {
    return this.billing.get(id);
  }

  @RequirePermissions("billing.write")
  @Post("invoices")
  create(@ActorId() actorId: string, @CurrentUser() actor: JwtPayload, @Body() dto: CreateInvoiceDto) {
    return this.billing.create(actorId, dto.visitId, dto.items, dto.guarantorId, actor);
  }

  @RequirePermissions("billing.write")
  @Put("invoices/:id/paid")
  markPaid(@ActorId() actorId: string, @Param("id") id: string) {
    return this.billing.markPaid(actorId, id);
  }
}

