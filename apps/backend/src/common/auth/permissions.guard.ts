/**
 * @file permissions.guard.ts
 * @path apps/backend/src/common/auth/permissions.guard.ts
 * @description Guard RBAC: cek permission key pada handler.
 *   Short-circuit kanonis: `role=='admin' && scope=='SIMRS'` (sudah divalidasi
 *   exact-match oleh SupabaseSsoGuard) = full operasional RS, lolos sebelum cek
 *   permission. RBAC granular tetap berlaku untuk peran klinis non-kanonis.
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
    const user = req.user as { permissions?: string[]; role?: string; scope?: string } | undefined;

    // Short-circuit kanonis (SA §12.4 A.1): admin+SIMRS = full operasional RS.
    // SupabaseSsoGuard (guard depan) sudah memvalidasi role/scope exact-match;
    // jangan lepas guard ini — RBAC granular tetap dipakai peran klinis lain.
    if (user?.role === "admin" && user?.scope === "SIMRS") return true;

    const userPerms = user?.permissions ?? [];
    const ok = required.every((p) => userPerms.includes(p));
    if (!ok) throw new ForbiddenException("Insufficient permissions");
    return true;
  }
}

