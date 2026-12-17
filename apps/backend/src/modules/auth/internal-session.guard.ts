/**
 * @file internal-session.guard.ts
 * @path apps/backend/src/modules/auth/internal-session.guard.ts
 * @description [F1 internal auth] Guard pintu internal. HANYA membaca cookie
 *   simrs_staff — TIDAK pernah header Authorization (AT-15). Tanpa fallback ke
 *   SSO (AT-01/26). Principal dihitung per request via loader (I9).
 * @see plan/sa_simrs_0020_f1_contract.md §2, §3, §5
 */

import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";

import { INTERNAL_AUDIENCE_KEY } from "./internal-audience.decorator";
import { authError } from "./internal-auth.errors";
import { INTERNAL_SKIP_COOKIE_REISSUE_KEY } from "./internal-cookie-reissue.decorator";
import {
  applyInternalCookieHeaders,
  internalStaffCookieHeader,
  readCookieHeader,
  INTERNAL_STAFF_COOKIE
} from "./internal-session-cookie.util";
import { InternalSessionService, type InternalDoorSession } from "./internal-session.service";

type RequestWithDoor = {
  headers: Record<string, string | undefined>;
  user?: unknown;
  internalSession?: InternalDoorSession;
  method?: string;
};

type ResponseWithHeader = {
  setHeader?: (key: string, value: string) => void;
  append?: (key: string, value: string) => void;
};

@Injectable()
export class InternalSessionGuard implements CanActivate {
  constructor(
    private readonly sessions: InternalSessionService,
    private readonly reflector: Reflector
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<RequestWithDoor>();
    const res = context.switchToHttp().getResponse<ResponseWithHeader>();

    // R2: sengaja TIDAK membaca req.headers.authorization. Bearer diabaikan.
    const token = readCookieHeader(req.headers?.cookie, INTERNAL_STAFF_COOKIE);
    if (!token) throw authError.unauthenticated();

    // R3: cookie internal invalid → 401; TIDAK mencoba cookie SSO.
    const session = await this.sessions.findByToken(token);
    if (!session) throw authError.unauthenticated();

    const now = new Date();
    this.sessions.assertUsable(session, now);

    const audience =
      this.reflector.getAllAndOverride<"staff" | "patient">(
        INTERNAL_AUDIENCE_KEY,
        [context.getHandler(), context.getClass()]
      ) ?? "staff";

    let principal;
    try {
      principal = await this.sessions.loadPrincipal(session, audience, now);
    } catch (error) {
      const retry = (error as { retryAfterSeconds?: number })?.retryAfterSeconds;
      if (retry) res.setHeader?.("Retry-After", String(retry));
      throw error;
    }
    req.user = principal;
    req.internalSession = session;

    // S3: reissue cookie tiap request dengan Max-Age idle tersisa; DB ditulis
    // maksimal 1x / touch-throttle (AT-13: cookie tetap diperbarui).
    // F2: route rotasi (refresh/change-password) menonaktifkan reissue — cookie
    // baru diterbitkan handler agar tidak ada dua Set-Cookie simrs_staff.
    const skipReissue = this.reflector.getAllAndOverride<boolean>(
      INTERNAL_SKIP_COOKIE_REISSUE_KEY,
      [context.getHandler(), context.getClass()]
    );
    if (skipReissue !== true) {
      const touched = await this.sessions.touch(session, now);
      const remainingS = Math.max(0, Math.floor((touched.expiresAt.getTime() - now.getTime()) / 1000));
      applyInternalCookieHeaders(res, [internalStaffCookieHeader(token, remainingS)]);
    }
    return true;
  }
}
