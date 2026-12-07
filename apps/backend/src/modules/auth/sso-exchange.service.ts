/**
 * @file sso-exchange.service.ts — Penukar sso-code BFF (§5.2/§8 sa_simrs_0004).
 * @path apps/backend/src/modules/auth/sso-exchange.service.ts
 * @description POST `${SUPABASE_URL}/auth/v1/token?grant_type=pkce` + header apikey
 *   (anon/publishable key: env `SUPABASE_ANON_KEY`, sumber file VPS
 *   `~/staging/.supabase_prod_anon_key` — service_role DILARANG TOTAL) dengan
 *   `{auth_code, code_verifier}`. Access_token hasil TIDAK pernah dikirim ke browser:
 *   divalidasi SATU kali lewat `SupabaseSsoGuard.verifyAccessToken` (RS256/JWKS + iss
 *   + exp/skew + role=admin & scope=SIMRS exact, TANPA aud), `sub` exchange vs JWT
 *   dicocokkan. Refresh token tidak dipakai/diteruskan. Fail-closed bila anon key hilang.
 */
import {
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditAction, AuditModule, AuditStatus } from "@prisma/client";

import { AuditLogsService } from "../audit-logs/audit-logs.service";

import { SupabaseSsoGuard, type SsoUser } from "./supabase-sso.guard";

type TokenResponse = {
  access_token?: unknown;
  user?: { id?: unknown };
};

@Injectable()
export class SsoExchangeService {
  constructor(
    private readonly config: ConfigService,
    private readonly guard: SupabaseSsoGuard,
    private readonly auditLogs: AuditLogsService
  ) {}

  /** Tukar `code` PKCE menjadi `SsoUser` tervalidasi — TANPA token dikembalikan ke browser. */
  async exchange(input: { code: string; codeVerifier: string; state: string }): Promise<SsoUser> {
    const supabaseUrl = (this.config.get<string>("SUPABASE_URL")?.trim() || "https://api.nathara.ac.id").replace(/\/+$/, "");
    const anonKey = this.config.get<string>("SUPABASE_ANON_KEY")?.trim();
    if (!anonKey) {
      throw new ServiceUnavailableException("Konfigurasi SSO belum lengkap (anon key) — fail-closed");
    }

    let response: Response;
    try {
      response = await fetch(`${supabaseUrl}/auth/v1/token?grant_type=pkce`, {
        method: "POST",
        headers: { apikey: anonKey, "content-type": "application/json" },
        // NOL refresh_token, NOL service_role, NOL secret lain di body/log.
        body: JSON.stringify({ auth_code: input.code, code_verifier: input.codeVerifier })
      });
    } catch {
      throw new ServiceUnavailableException("Penukar kode SSO tidak terjangkau — fail-closed");
    }
    if (!response.ok) throw new UnauthorizedException("Penukaran kode SSO ditolak IdP");

    let payload: TokenResponse;
    try {
      payload = (await response.json()) as TokenResponse;
    } catch {
      throw new UnauthorizedException("Respons penukaran kode SSO tidak valid");
    }
    const accessToken = payload?.access_token;
    if (typeof accessToken !== "string" || !accessToken) {
      throw new UnauthorizedException("Penukaran kode SSO tanpa access_token");
    }

    let sso: SsoUser;
    try {
      sso = await this.guard.verifyAccessToken(accessToken);
    } catch (error) {
      if (error instanceof ForbiddenException) {
        await this.auditLogs.create({
          action: AuditAction.LOGIN_FAILED,
          module: AuditModule.AUTH,
          entity: "User",
          status: AuditStatus.FAILED,
          description: "SSO login ditolak: role/scope bukan admin/SIMRS (PKCE)",
          metadata: { source: "pkce-exchange", state: input.state }
        }).catch(() => undefined);
        throw error;
      }
      throw new UnauthorizedException("Token SSO tidak valid/expired");
    }

    const exchangedSub = (payload.user as { id?: unknown } | undefined)?.id;
    if (typeof exchangedSub === "string" && exchangedSub && exchangedSub !== sso.sub) {
      throw new UnauthorizedException("Subjek penukaran tidak cocok dengan klaim JWT");
    }
    return sso;
  }
}
