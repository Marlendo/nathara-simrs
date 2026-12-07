/**
 * @file sso-exchange.service.ts — Penukar sso-code BFF (§5.2/§8 sa_simrs_0004).
 * @path apps/backend/src/modules/auth/sso-exchange.service.ts
 * @description POST ke edge `https://api.nathara.ac.id/functions/v1/sso-token`
 *   (SSOT jawaban resmi PM-Production B — layanan SSO terpisah, BUKAN GoTrue
 *   `/auth/v1/token?grant_type=pkce` yang memicu 404 `flow_state_not_found`) dengan
 *   body kontrak `{grant_type: "authorization_code", client_id: "simrs",
 *   redirect_uri: <exact>, code, code_verifier}` + header apikey anon/publishable
 *   (env `SUPABASE_ANON_KEY` dari file VPS — service_role DILARANG TOTAL, nilai TIDAK
 *   pernah dicetak). Token sesi hasil TIDAK pernah dikirim ke browser: divalidasi SATU
 *   kali lewat `SupabaseSsoGuard.verifyAccessToken` (RS256/JWKS + iss + exp/skew +
 *   role=admin & scope=SIMRS exact, TANPA aud), `sub` exchange vs JWT dicocokkan.
 *   Refresh token tidak dipakai/diteruskan. Fail-closed bila anon key hilang.
 */
import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AuditAction, AuditModule, AuditStatus } from "@prisma/client";

import { AuditLogsService } from "../audit-logs/audit-logs.service";

import { SupabaseSsoGuard, type SsoUser } from "./supabase-sso.guard";

/**
 * Kontrak SSOT PM-Production (B): SIMRS adalah client `simrs` di portal SSO terpisah.
 * `redirect_uri` HARUS persis sama dengan yang dikirim saat initiate (flow.ts).
 * BUKAN allowlist — identifier publik, bukan secret.
 */
const SSO_TOKEN_URL = "https://api.nathara.ac.id/functions/v1/sso-token";
const SSO_CLIENT_ID = "simrs";
const SSO_CALLBACK_URL = "https://simrs.nathara.ac.id/auth/callback";

type TokenResponse = {
  access_token?: unknown;
  token?: unknown;
  id_token?: unknown;
  user?: { id?: unknown };
};

/**
 * Ambil HANYA kode error upstream (mis. `invalid_grant`) untuk label log.
 * Body respons TIDAK pernah dicatat — `error_description`/token/verifier dibuang.
 */
async function upstreamErrorCode(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as Record<string, unknown> | null;
    if (!body || typeof body !== "object") return "unknown";
    const raw = body.error_code ?? body.error ?? body.code;
    const code = typeof raw === "string" ? raw.trim() : "";
    return /^[a-z0-9_.-]{1,64}$/i.test(code) ? code : "unknown";
  } catch {
    return "unknown";
  }
}

@Injectable()
export class SsoExchangeService {
  private readonly logger = new Logger(SsoExchangeService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly guard: SupabaseSsoGuard,
    private readonly auditLogs: AuditLogsService
  ) {}

  /** Tukar `code` PKCE menjadi `SsoUser` tervalidasi — TANPA token dikembalikan ke browser. */
  async exchange(input: { code: string; codeVerifier: string; state: string }): Promise<SsoUser> {
    const anonKey = this.config.get<string>("SUPABASE_ANON_KEY")?.trim();
    if (!anonKey) {
      throw new ServiceUnavailableException("Konfigurasi SSO belum lengkap (anon key) — fail-closed");
    }

    let response: Response;
    try {
      // Edge sso-token milik portal SSO (SSOT PM-Production B). BUKAN GoTrue token.
      // redirect_uri HARUS literal sama dengan SSO_CALLBACK_URL saat authorize.
      // NOL refresh_token, NOL client_secret, NOL service_role, NOL secret di log.
      response = await fetch(SSO_TOKEN_URL, {
        method: "POST",
        headers: { apikey: anonKey, "content-type": "application/json" },
        body: JSON.stringify({
          grant_type: "authorization_code",
          client_id: SSO_CLIENT_ID,
          redirect_uri: SSO_CALLBACK_URL,
          code: input.code,
          code_verifier: input.codeVerifier
        })
      });
    } catch {
      throw new ServiceUnavailableException("Penukar kode SSO tidak terjangkau — fail-closed");
    }
    if (!response.ok) {
      const errorCode = await upstreamErrorCode(response);
      // Label tanpa nilai: status + kode error upstream SAJA (bukan body/token/code/verifier).
      this.logger.warn(`sso-auth-reject label=idp-reject status=${response.status} error=${errorCode}`);
      throw new UnauthorizedException("Penukaran kode SSO ditolak IdP");
    }

    let payload: TokenResponse;
    try {
      payload = (await response.json()) as TokenResponse;
    } catch {
      throw new UnauthorizedException("Respons penukaran kode SSO tidak valid");
    }
    // Edge dapat mengembalikan `access_token`, `token`, atau `id_token` (pola sibling).
    // Pesan ke klien sengaja DIPERTAHANKAN identik.
    const candidate = payload?.access_token ?? payload?.token ?? payload?.id_token;
    const accessToken = typeof candidate === "string" ? candidate : "";
    if (!accessToken) {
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
      // Guard sudah mencatat `label=jwt-invalid reason=<label>` — TANPA nilai token/email.
      throw new UnauthorizedException("Token SSO tidak valid/expired");
    }

    const exchangedSub = (payload.user as { id?: unknown } | undefined)?.id;
    if (typeof exchangedSub === "string" && exchangedSub && exchangedSub !== sso.sub) {
      // Label tanpa nilai: sub hasil tukar vs klaim JWT tidak dicatat (hanya kategori).
      this.logger.warn("sso-auth-reject label=sub-mismatch");
      throw new UnauthorizedException("Subjek penukaran tidak cocok dengan klaim JWT");
    }
    return sso;
  }
}
