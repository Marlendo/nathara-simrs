/**
 * @file door-resolution.guard.ts
 * @path apps/backend/src/modules/auth/door-resolution.guard.ts
 * @description [F1 internal auth] Resolusi pintu untuk route shared (R3/R4, AT-26).
 *   SSO deterministik menang bila `simrs_sso` ATAU Bearer dikirim — cookie internal
 *   TIDAK dipakai sebagai fallback walau SSO invalid (401). Internal hanya dipakai
 *   bila tidak ada penanda SSO. Tanpa penanda → 401 (R8).
 *
 *   CATATAN F1 (riwayat): dulu TIDAK dipasang ke controller klinis karena di luar
 *   scope F1 ("JANGAN sentuh data klinis"); pemasangan menyusul setelah approval.
 *   DEV-0029: guard ini kini DIPASANG pada controller operasional yang dibuka
 *   untuk internal staff (patients, doctors, medicines, queues, appointments,
 *   billing, visits, departments, hospitals, laboratory, radiology, reports,
 *   files, audit-logs) — urutan `DoorResolutionGuard, PermissionsGuard`.
 *   Route SSO-only (/system-admin, /admin, users, roles, backup, settings,
 *   permissions, system-logs, health) TIDAK diubah. Logika resolve TIDAK berubah;
 *   principal internal tetap dievaluasi PermissionsGuard (tanpa short-circuit).
 * @see plan/sa_simrs_0020_f1_contract.md §2.3 R3/R4/R8, §10 AT-26
 * @see plan/sa_simrs_0022_login_internal.md §Fix P1
 * @see plan/dev_simrs_0029_guard_data_internal.md
 */

import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";

import { authError } from "./internal-auth.errors";
import { INTERNAL_STAFF_COOKIE, readCookieHeader } from "./internal-session-cookie.util";
import { InternalSessionGuard } from "./internal-session.guard";
import { SSO_COOKIE_NAME } from "./sso-session-cookie.util";
import { SupabaseSsoGuard } from "./supabase-sso.guard";

type DoorRequest = { headers: Record<string, string | undefined> };

@Injectable()
export class DoorResolutionGuard implements CanActivate {
  constructor(
    private readonly sso: SupabaseSsoGuard,
    private readonly internal: InternalSessionGuard
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<DoorRequest>();
    const cookie = req.headers?.cookie;
    const hasSsoCookie = readCookieHeader(cookie, SSO_COOKIE_NAME) !== null;
    const auth = req.headers?.authorization;
    const hasBearer = typeof auth === "string" && auth.startsWith("Bearer ");

    // R4: SSO (cookie/Bearer) menang deterministik — TANPA fallback.
    // R3: bila SSO invalid, guard SSO melempar 401; tidak jatuh ke internal.
    if (hasSsoCookie || hasBearer) return this.sso.canActivate(context);

    if (readCookieHeader(cookie, INTERNAL_STAFF_COOKIE) !== null) {
      return this.internal.canActivate(context);
    }
    // R8: handler tanpa penanda pintu = 401 (default deny).
    throw authError.unauthenticated();
  }
}
