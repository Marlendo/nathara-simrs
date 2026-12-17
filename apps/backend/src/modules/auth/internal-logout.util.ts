/**
 * @file internal-logout.util.ts
 * @path apps/backend/src/modules/auth/internal-logout.util.ts
 * @description [F1 internal auth] Inti logout internal tanpa dekorator Nest —
 *   dipakai controller dan unit test. Sesi OPSIONAL: selalu hapus simrs_staff +
 *   simrs_csrf, TIDAK menyentuh simrs_sso (S7). Audit + revoke searus.
 * @see plan/sa_simrs_0020_f1_contract.md §3 S7, §8
 */

import { AuditAction, AuditModule, AuditStatus } from "@prisma/client";

import type { AuditLogsService } from "../audit-logs/audit-logs.service";

import type { CookieResponse } from "./internal-session-cookie.util";
import {
  applyInternalCookieHeaders,
  clearInternalCsrfCookieHeader,
  clearInternalStaffCookieHeader,
  INTERNAL_STAFF_COOKIE,
  readCookieHeader
} from "./internal-session-cookie.util";
import type { InternalSessionService } from "./internal-session.service";

export async function performInternalLogout(input: {
  sessions: InternalSessionService;
  auditLogs: Pick<AuditLogsService, "create">;
  cookieHeader?: string;
  res: CookieResponse;
}): Promise<{ revoked: boolean; sessionId: string | null }> {
  const raw = readCookieHeader(input.cookieHeader, INTERNAL_STAFF_COOKIE);
  const session = raw ? await input.sessions.findByToken(raw).catch(() => null) : null;
  let revoked = false;
  if (session && !session.revokedAt) {
    await input.sessions.revoke(session.id);
    await input.auditLogs.create({
      action: AuditAction.LOGOUT,
      module: AuditModule.AUTH,
      entity: "User",
      entityId: session.userId,
      actorId: session.userId,
      status: AuditStatus.SUCCESS,
      description: "Logout internal",
      metadata: { door: "internal", sessionId: session.id }
    });
    revoked = true;
  }
  // Flag identik dengan penerbitan; TIDAK menyentuh simrs_sso.
  applyInternalCookieHeaders(input.res, [clearInternalStaffCookieHeader(), clearInternalCsrfCookieHeader()]);
  return { revoked, sessionId: session?.id ?? null };
}
