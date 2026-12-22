/**
 * @file require-hospital-admin.guard.ts
 * @path apps/backend/src/modules/auth/require-hospital-admin.guard.ts
 * @description [SA-SIMRS-0027 / sec A+, F-2] Assertion role `HOSPITAL_ADMIN`
 *   exact-match untuk endpoint profil RS pintu internal. Menjadi otorisasi
 *   utama PATCH (defense-in-depth di samping `hospitals.read`), dijalankan
 *   SETELAH `InternalSessionGuard` dan SEBELUM akses DB apa pun.
 *   TIDAK memberi short-circuit `["*"]`; principal internal selalu egzakt.
 * @see plan/sec_simrs_0027_hospital_profile.md (Penilaian Opsi A, F-2)
 */

import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";

import { authError } from "./internal-auth.errors";

@Injectable()
export class RequireHospitalAdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<{ user?: { roles?: string[] } }>()?.user;
    const roles = Array.isArray(user?.roles) ? user!.roles : [];
    if (!roles.includes("HOSPITAL_ADMIN")) throw authError.insufficientPermissions();
    return true;
  }
}
