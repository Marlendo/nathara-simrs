/**
 * @file internal-logout.util.ts
 * @path apps/backend/src/modules/auth/internal-logout.util.ts
 * @description [F1 internal auth] Inti logout internal tanpa dekorator Nest —
 *   dipakai controller dan unit test. Sesi OPSIONAL: selalu hapus simrs_staff +
 *   simrs_csrf, TIDAK menyentuh simrs_sso (S7). Audit + revoke searus.
 * @see plan/sa_simrs_0020_f1_contract.md §3 S7, §8
 */

import { Logger } from "@nestjs/common";
import { AuditAction, AuditModule, AuditStatus } from "@prisma/client";

import type { CookieResponse } from "./internal-session-cookie.util";
import {
  applyInternalCookieHeaders,
  clearInternalCsrfCookieHeader,
  clearInternalStaffCookieHeader,
  INTERNAL_STAFF_COOKIE,
  readCookieHeader
} from "./internal-session-cookie.util";
import type { InternalSessionService } from "./internal-session.service";

const logger = new Logger("InternalLogout");

/**
 * [F2 / L1 fix] `auditLogs` tidak lagi dipakai: revoke + audit ditulis dalam
 * SATU `prisma.$transaction` via `InternalSessionService.revokeWithAudit`.
 * Parameter tetap ada (opsional) untuk kompatibilitas pemanggil lama, tetapi
 * diabaikan — TIDAK ada jalur audit di luar transaksi.
 */
export async function performInternalLogout(input: {
  sessions: InternalSessionService;
  auditLogs?: unknown;
  cookieHeader?: string;
  res: CookieResponse;
}): Promise<{ revoked: boolean; sessionId: string | null }> {
  const raw = readCookieHeader(input.cookieHeader, INTERNAL_STAFF_COOKIE);
  const session = raw ? await input.sessions.findByToken(raw).catch(() => null) : null;
  let revoked = false;
  if (session && !session.revokedAt) {
    try {
      revoked = (await input.sessions.revokeWithAudit({
        sessionId: session.id,
        audit: {
          action: AuditAction.LOGOUT,
          module: AuditModule.AUTH,
          entity: "User",
          entityId: session.userId,
          actorId: session.userId,
          status: AuditStatus.SUCCESS,
          description: "Logout internal",
          metadata: { door: "internal", sessionId: session.id }
        }
      })) > 0;
    } catch {
      // Fail-closed: bila transaksi gagal (mis. audit error), sesi TETAP dicabut
      // tanpa jejak audit. Cookie dihapus di kedua cabang. Label tetap, NOL PII.
      logger.error("logout-tx-failed code=unknown action=LOGOUT entity=User");
      await input.sessions.revoke(session.id).catch(() => undefined);
      revoked = true;
    }
  }
  // Flag identik dengan penerbitan; TIDAK menyentuh simrs_sso.
  applyInternalCookieHeaders(input.res, [clearInternalStaffCookieHeader(), clearInternalCsrfCookieHeader()]);
  return { revoked, sessionId: session?.id ?? null };
}
