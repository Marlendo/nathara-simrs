/**
 * @file auth.controller.ts — SATU pintu SSO (K7-K10 migrasi).
 * Route lokal DIMATIKAN: /login, /login/staff, /login/patient, /refresh, /logout blacklist,
 * /register-patient, /enable-mfa, /verify-mfa, /sessions*, /users/:id/force-logout lokal.
 * Aktif: POST /v1/auth/sso/login (Bearer Supabase access_token — kompat transisi),
 * POST /v1/auth/sso/exchange (BFF PKCE: code+verifier+state → tukar anon key → guard → upsert),
 * keduanya set cookie sesi SIGNED server-validated `simrs_sso = v1.<body>.<sig>`,
 * GET /v1/auth/me (profil read-only, 401-sebelum-tenant-check tanpa kredensial),
 * POST /v1/auth/sso/logout (hapus cookie sesi app).
 */
import { Body, Controller, Get, Post, Req, Res, UnauthorizedException, UseGuards } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { AuthService } from "./auth.service";
import { SsoExchangeDto } from "./dto/sso-exchange.dto";
import { SsoExchangeService } from "./sso-exchange.service";
import {
  applySsoSessionCookie,
  clearSsoSessionCookieHeader,
  createSsoSessionCookie,
  getSsoSessionSecret
} from "./sso-session-cookie.util";
import { SupabaseSsoGuard, type SsoUser } from "./supabase-sso.guard";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
    private readonly exchange: SsoExchangeService
  ) {}

  /** Terbit cookie sesi H2 saat login/exchange; guard memperpanjangnya tiap request (sliding). */
  private issueSessionCookie(res: Response, sso: SsoUser, userId: string): void {
    const secret = getSsoSessionSecret(this.config);
    const signed = createSsoSessionCookie(
      { sub: sso.sub, uid: userId, role: sso.role, scope: sso.scope },
      secret
    );
    // Format identik dengan re-issue di guard (sliding) — satu lokasi header.
    applySsoSessionCookie(res, signed);
  }

  @Post("sso/login")
  // SA-SIMRS-0015: decorator `default` lama INERT (throttler bernama). Tulis
  // nama `login` eksplisit — limit efektif TETAP 5/menit (tidak dilonggarkan).
  @Throttle({ login: { limit: 5, ttl: 60000 } })
  @UseGuards(SupabaseSsoGuard)
  @ApiBearerAuth()
  async ssoLogin(@Req() req: Request & { user: SsoUser }, @Res({ passthrough: true }) res: Response) {
    const result = await this.auth.ssoLogin(req.user);
    this.issueSessionCookie(res, req.user, result.user.id);
    return result;
  }

  /**
   * BFF penukar sso-code (§5.2/§8): FE callback mengirim `code` + PKCE `verifier`
   * + `state` sekali pakai. Token hasil exchange TIDAK dikembalikan ke browser —
   * hanya cookie sesi H2 httpOnly. service_role DILARANG; anon key via env file VPS.
   */
  @Post("sso/exchange")
  // SA-SIMRS-0014: throttler global = NAMED `short/long/login`, jadi kunci
  // `default` di decorator lama INERT — yang jalan = `login` (5/menit) untuk
  // SEMUA route. Override HANYA route ini → 20/menit per klien asli (trust proxy).
  @Throttle({ login: { limit: 20, ttl: 60000 } })
  async ssoExchange(@Body() dto: SsoExchangeDto, @Res({ passthrough: true }) res: Response) {
    const sso = await this.exchange.exchange({
      code: dto.code,
      codeVerifier: dto.codeVerifier,
      state: dto.state
    });
    const result = await this.auth.ssoLogin(sso);
    this.issueSessionCookie(res, sso, result.user.id);
    return result;
  }

  @Get("me")
  // SA-SIMRS-0015: /me dibaca 3x per render dashboard — jangan habiskan
  // bucket kredensial `login` (5/menit). `short`/`long` global TETAP jalan.
  @SkipThrottle({ login: true })
  @UseGuards(SupabaseSsoGuard)
  @ApiBearerAuth()
  me(@Req() req: Request & { user: SsoUser }) {
    // B1: tanpa kredensial → guard 401 SEBELUM tenant-check/service di bawah.
    // SA-SIMRS-0018: `sub` SSO BUKAN User.id lokal — jangan dipakai sebagai fallback.
    const localUserId = req.user.localUserId;
    if (!localUserId) throw new UnauthorizedException("Identitas lokal tidak tersedia — silakan login ulang");
    // DEV-SIMRS-0023: klaim role/scope SSO ikut ke /me agar FE guard bisa
    // merepresentasikan principal kanonis yang di-short-circuit PermissionsGuard.
    return this.auth.me(localUserId, { role: req.user.role, scope: req.user.scope });
  }

  @Post("sso/logout")
  // SA-SIMRS-0015: logout = teardown sesi, BUKAN kredensial. Masuk hitungan
  // burst normal (logout → login lagi di tab sama) — jangan pakai bucket login.
  @SkipThrottle({ login: true })
  async ssoLogout(@Res({ passthrough: true }) res: Response) {
    // Cookie httpOnly dihapus SERVER-SIDE (FE tidak bisa via document.cookie).
    res.setHeader("Set-Cookie", clearSsoSessionCookieHeader());
    return { message: "Logout sesi app berhasil — selesaikan logout di IdP bila perlu" };
  }
}
