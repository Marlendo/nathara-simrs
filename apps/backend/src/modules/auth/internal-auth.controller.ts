/**
 * @file internal-auth.controller.ts
 * @path apps/backend/src/modules/auth/internal-auth.controller.ts
 * @description [F1 internal auth] Endpoint minimal pintu internal:
 *   GET  /v1/auth/internal/me     — principal ringkas (tanpa token/MFA/PHI)
 *   POST /v1/auth/internal/logout — revoke sesi + hapus simrs_staff & simrs_csrf
 *   F1 TIDAK menerbitkan sesi (login = F2). Rute /auth/internal/mfa/* TIDAK
 *   didaftarkan → 404 (D5, MFA DEFERRED). TIDAK menyentuh cookie simrs_sso (S7).
 * @see plan/sa_simrs_0020_f1_contract.md §6.1, §8
 */

import { Controller, Get, Post, Req, Res, UseGuards } from "@nestjs/common";
import { SkipThrottle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import type { InternalRequestUser } from "../../common/auth/principal";
import { AuditLogsService } from "../audit-logs/audit-logs.service";

import { CsrfGuard } from "./csrf.guard";
import { InternalAudience } from "./internal-audience.decorator";
import { performInternalLogout } from "./internal-logout.util";
import { InternalSessionGuard } from "./internal-session.guard";
import type { InternalDoorSession } from "./internal-session.service";
import { InternalSessionService } from "./internal-session.service";

@Controller("auth/internal")
export class InternalAuthController {
  constructor(
    private readonly sessions: InternalSessionService,
    private readonly auditLogs: AuditLogsService
  ) {}

  @Get("me")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard)
  @InternalAudience("staff")
  me(@Req() req: Request & { user: InternalRequestUser; internalSession: InternalDoorSession }) {
    const principal = req.user;
    const session = req.internalSession;
    // I5: TANPA token, password hash, mfaSecret, PHI, atau field namespace SSO.
    return {
      kind: principal.kind,
      user: {
        id: principal.userId,
        email: principal.email,
        name: principal.name,
        hospitalId: principal.hospitalId,
        departmentId: principal.departmentId,
        status: principal.status
      },
      roles: principal.roles,
      permissions: principal.permissions,
      session: {
        idleExpiresAt: session.expiresAt.toISOString(),
        absoluteExpiresAt: session.absoluteExpiresAt?.toISOString() ?? null
      }
    };
  }

  @Post("logout")
  @SkipThrottle({ login: true })
  @UseGuards(CsrfGuard)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await performInternalLogout({
      sessions: this.sessions,
      auditLogs: this.auditLogs,
      cookieHeader: req.headers?.cookie,
      res
    });
    return { message: "Logout berhasil" };
  }
}
