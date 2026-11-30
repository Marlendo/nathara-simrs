/**
 * @file auth.controller.ts — SATU pintu SSO (K7-K10 migrasi).
 * Route lokal DIMATIKAN: /login, /login/staff, /login/patient, /refresh, /logout blacklist,
 * /register-patient, /enable-mfa, /verify-mfa, /sessions*, /users/:id/force-logout lokal.
 * Aktif: POST /v1/auth/sso/login (Bearer Supabase access_token → upsert + set cookie sesi
 * SIGNED server-validated `simrs_sso = v1.<body>.<sig>`),
 * GET /v1/auth/me (profil read-only, 401-sebelum-tenant-check tanpa kredensial),
 * POST /v1/auth/sso/logout (hapus cookie sesi app).
 */
import { Controller, Get, Post, Req, Res, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { AuthService } from "./auth.service";
import {
  createSsoSessionCookie,
  getSsoSessionSecret,
  SSO_COOKIE_NAME,
  ssoCookieFlags
} from "./sso-session-cookie.util";
import { SupabaseSsoGuard, type SsoUser } from "./supabase-sso.guard";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService
  ) {}

  @Post("sso/login")
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @UseGuards(SupabaseSsoGuard)
  @ApiBearerAuth()
  async ssoLogin(@Req() req: Request & { user: SsoUser }, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.ssoLogin(req.user);
    // H2 OPSI A: cookie sesi SIGNED server-validated — secret hilang = fail-closed (503 jujur).
    const secret = getSsoSessionSecret(this.config);
    const signed = createSsoSessionCookie(
      { sub: req.user.sub, uid: result.user.id, role: req.user.role, scope: req.user.scope },
      secret
    );
    res.setHeader("Set-Cookie", `${SSO_COOKIE_NAME}=${encodeURIComponent(signed)}; ${ssoCookieFlags()}`);
    return result;
  }

  @Get("me")
  @UseGuards(SupabaseSsoGuard)
  @ApiBearerAuth()
  me(@Req() req: Request & { user: SsoUser }) {
    // B1: tanpa kredensial → guard 401 SEBELUM tenant-check/service di bawah.
    return this.auth.me((req.user as unknown as { localUserId?: string }).localUserId ?? req.user.sub);
  }

  @Post("sso/logout")
  async ssoLogout(@Res({ passthrough: true }) res: Response) {
    res.setHeader("Set-Cookie", `${SSO_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${ssoCookieFlags().includes("; Secure") ? "; Secure" : ""}`);
    return { message: "Logout sesi app berhasil — selesaikan logout di IdP bila perlu" };
  }
}
