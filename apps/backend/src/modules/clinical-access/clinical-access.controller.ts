/**
 * @file clinical-access.controller.ts
 * @path apps/backend/src/modules/clinical-access/clinical-access.controller.ts
 * @description [F7 / AC-3] Endpoint baca matriks peran klinis × route.
 * Endpoint BARU memakai SupabaseSsoGuard kanonis SAJA; NOL guard baru, NOL auth baru.
 * Matriks = dokumentasi hidup yang dipakai interceptor — bukan keputusan klinis final
 * (daftar peran/aktor DITAHAN pemilik dokumen, §8 celah 8).
 */

import { Controller, Get, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";

import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { ClinicalAccessService } from "./clinical-access.service";

@ApiTags("f7-clinical-access")
@ApiBearerAuth()
@UseGuards(SupabaseSsoGuard)
@Controller("clinical-access")
export class ClinicalAccessController {
  constructor(private readonly access: ClinicalAccessService) {}

  @Get("matrix")
  matrix() {
    return this.access.getMatrix();
  }
}
