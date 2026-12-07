/**
 * @file clinical-access.module.ts
 * @path apps/backend/src/modules/clinical-access/clinical-access.module.ts
 * @description [F7] Modul matriks peran klinis — interceptor otorisasi DI ATAS guard
 * SSO kanonis. Bukan guard auth baru; AppModule/auth tidak diubah.
 * Interceptor terdaftar global via APP_INTERCEPTOR useExisting.
 */

import { Module } from "@nestjs/common";
import { APP_INTERCEPTOR } from "@nestjs/core";

import { ClinicalAccessController } from "./clinical-access.controller";
import { ClinicalAccessInterceptor } from "./clinical-access.interceptor";
import { ClinicalAccessService } from "./clinical-access.service";

@Module({
  controllers: [ClinicalAccessController],
  providers: [
    ClinicalAccessService,
    ClinicalAccessInterceptor,
    { provide: APP_INTERCEPTOR, useExisting: ClinicalAccessInterceptor }
  ],
  exports: [ClinicalAccessService]
})
export class ClinicalAccessModule {}
