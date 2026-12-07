/**
 * @file occupancies.controller.ts
 * @path apps/backend/src/modules/occupancies/occupancies.controller.ts
 * @description [F1 / AC-R2/R3/R4] Endpoint hunian: masuk / pindah / keluar + daftar/status ruang.
 * Guard: SupabaseSsoGuard kanonis — TANPA perubahan auth/guard/sesi.
 */

import { Body, Controller, Get, Param, Post, Query, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { CurrentUser } from "../../common/auth/current-user.decorator";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";
import { F1Actor } from "../rooms/rooms.service";

import { CheckInDto, CheckOutDto, ListOccupanciesDto, TransferDto } from "./dto/occupancy.dto";
import { OccupanciesService } from "./occupancies.service";

@ApiTags("f1-occupancies")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("occupancies")
export class OccupanciesController {
  constructor(private readonly occupancies: OccupanciesService) {}

  @Get()
  list(@Query() query: ListOccupanciesDto) {
    return this.occupancies.list(query);
  }

  /** Status TERISI/KOSONG per ruang + kapasitas turunan (AC-R2). */
  @Get("rooms/:roomId")
  roomStatus(@Param("roomId") roomId: string) {
    return this.occupancies.roomStatus(roomId);
  }

  /** MASUK. */
  @Post("check-in")
  checkIn(@CurrentUser() actor: F1Actor, @Body() dto: CheckInDto) {
    return this.occupancies.checkIn(actor, dto);
  }

  /** PINDAH atomik. */
  @Post("transfer")
  transfer(@CurrentUser() actor: F1Actor, @Body() dto: TransferDto) {
    return this.occupancies.transfer(actor, dto);
  }

  /** KELUAR. */
  @Post("check-out")
  checkOut(@CurrentUser() actor: F1Actor, @Body() dto: CheckOutDto) {
    return this.occupancies.checkOut(actor, dto);
  }
}
