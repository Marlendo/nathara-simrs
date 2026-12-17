/**
 * @file permissions.guard.ts
 * @path apps/backend/src/common/auth/permissions.guard.ts
 * @description Guard RBAC: cek permission key pada handler.
 *   Short-circuit kanonis: HANYA `principalKind=='ADMIN_SSO' && role=='admin'
 *   && scope=='SIMRS'` (sudah divalidasi exact-match oleh SupabaseSsoGuard) =
 *   full operasional RS, lolos sebelum cek permission. Principal internal
 *   (INTERNAL_STAFF/INTERNAL_PATIENT) SELALU evaluasi permission eksplisit —
 *   walau Role.key lokal bernama `admin`/`SYSTEM_ADMIN` (AT-04, R5). RBAC
 *   granular tetap berlaku untuk peran klinis non-kanonis.
 * @see plan/sa_simrs_0011_403_admin.md §12.4 A.1
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { PERMISSIONS_KEY } from "./permissions.decorator";

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const required = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass()
    ]);
    if (!required || required.length === 0) return true;

    const req = context.switchToHttp().getRequest();
    const user = req.user as
      | { permissions?: string[]; role?: string; scope?: string; principalKind?: string }
      | undefined;

    // Short-circuit kanonis (F1/R5): HANYA principal ADMIN_SSO yang lolos.
    // SupabaseSsoGuard sudah memvalidasi role/scope exact-match. Principal
    // internal TIDAK punya principalKind/role/scope → tidak pernah short-circuit,
    // meski Role.key lokalnya bernama admin/SYSTEM_ADMIN (I2, AT-04).
    if (user?.principalKind === "ADMIN_SSO" && user?.role === "admin" && user?.scope === "SIMRS") {
      return true;
    }

    const userPerms = user?.permissions ?? [];
    const ok = required.every((p) => userPerms.includes(p));
    if (!ok) throw new ForbiddenException("Insufficient permissions");
    return true;
  }
}

