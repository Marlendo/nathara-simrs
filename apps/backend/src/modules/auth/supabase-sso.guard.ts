/**
 * @file supabase-sso.guard.ts
 * @path apps/backend/src/modules/auth/supabase-sso.guard.ts
 * @description Guard SSO Supabase PROD (K2/K3): verify RS256 via JWKS + cache 10 mnt + unknown-kid refresh,
 * cek iss/exp skew 60dtk, exact-match role=='admin' && scope=='SIMRS', selain itu 403 jelas + audit.
 * AUD DICABUT TOTAL per perintah human FINAL 2026-12-07: klaim `aud` TIDAK dibaca/dicek/diajukan ke jose.
 * Satu-satunya patokan otorisasi: role == 'admin' AND scope == 'SIMRS' (exact-match, default-deny 403 + audit).
 * TODO VERIFIKASI_PM_PROD: iss/JWKS URL/claim role/scope/nama/callback BELUM dijawab PM Production (§4 SA).
 * Implementasi WAJIB env-driven + fail-closed bila env hilang. JANGAN hardcode nilai prod.
 */
import { CanActivate, ExecutionContext, ForbiddenException, Injectable, Logger, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createLocalJWKSet, jwtVerify, type JWTPayload } from "jose";

import { PrismaService } from "../../shared/prisma/prisma.service";

import {
  applySsoSessionCookie,
  createSsoSessionCookie,
  getSsoSessionSecrets,
  SSO_COOKIE_NAME,
  verifySsoSessionCookie
} from "./sso-session-cookie.util";

/**
 * SA-SIMRS-0017: fallback terakhir HANYA untuk baris baru tanpa klaim nama.
 * Dua konstanta ini SATU-satunya lokasi literal — FE tidak pernah menyalin string ini.
 */
export const SSO_NAME_FALLBACK = "SSO User";
export const SSO_SYNTHETIC_EMAIL_SUFFIX = "@sso.local";

export type SsoUser = {
  sub: string;
  email: string;
  name: string;
  /** true bila `name` benar-benar berasal dari klaim JWT (bukan fallback). */
  hasRealName: boolean;
  role: string;
  scope: string;
  localUserId?: string;
  /**
   * [F1] Penanda principal kanonis. HANYA guard SSO yang men-set ini;
   * PermissionsGuard short-circuit HANYA bila penanda ini ada (I1/R5/AT-05).
   */
  principalKind: "ADMIN_SSO";
};

type JwksCache = { keys: { kty: string; kid?: string }[]; fetchedAt: number };
let jwksCache: JwksCache | null = null;
let jwksUrlCached = "";
let jwksFailures = 0;
let jwksBlockedUntil = 0;
const KID_UNKNOWN_RE = /kid|JWKS|no applicable key|no matching key|key.*not found|unknown key/i;
const FETCH_FAIL_RE = /fetch failed|ECONN|ENOTFOUND|ETIMEDOUT|timeout|network/i;

/**
 * Label diagnostik kegagalan verifikasi JWT — HANYA kata kunci tetap, TANPA nilai
 * token/code/verifier/key/email. Dipakai exchange service untuk membedakan
 * `jwt-invalid` vs `idp-reject` vs `sub-mismatch` pada 401.
 */
export type SsoJwtFailureReason =
  | "issuer"
  | "kid"
  | "expired"
  | "sub-missing"
  | "jwks-fetch-fail"
  | "verification-failed";

type SsoAuthError = UnauthorizedException & { ssoReason?: SsoJwtFailureReason };

/** Stamp label ke exception tanpa mengubah pesan yang dikembalikan ke klien. */
function withReason(error: UnauthorizedException, reason: SsoJwtFailureReason): UnauthorizedException {
  (error as SsoAuthError).ssoReason = reason;
  return error;
}

/** Klasifikasi error jose/guard menjadi label tetap. Pesan error TIDAK pernah ikut dilog. */
export function ssoJwtFailureReason(error: unknown): SsoJwtFailureReason {
  const stamped = (error as SsoAuthError | null | undefined)?.ssoReason;
  if (stamped) return stamped;
  const code = (error as { code?: unknown } | null | undefined)?.code;
  const msg = error instanceof Error ? error.message : "";
  if (code === "ERR_JWT_EXPIRED") return "expired";
  if (code === "ERR_JWT_CLAIM_VALIDATION_FAILED" && /\biss\b/i.test(msg)) return "issuer";
  if (code === "ERR_JWKS_NO_MATCHING_KEY" || code === "ERR_JWKS_MULTIPLE_MATCHING_KEYS") return "kid";
  if (code === "ERR_JWS_INVALID" || code === "ERR_JWS_SIGNATURE_VERIFICATION_FAILED" || code === "ERR_JWKS_INVALID") return "kid";
  // Fetch/circuit dicek SEBELUM regex kid: pesan "JWKS prod HTTP …" mengandung kata JWKS.
  if (FETCH_FAIL_RE.test(msg) || /JWKS prod|JWKS circuit/i.test(msg)) return "jwks-fetch-fail";
  if (KID_UNKNOWN_RE.test(msg)) return "kid";
  if (/\bissuer\b|\biss\b/i.test(msg)) return "issuer";
  if (/\bexp\b|expired/i.test(msg)) return "expired";
  if (/Klaim sub hilang/i.test(msg)) return "sub-missing";
  return "verification-failed";
}

async function fetchJwks(jwksUrl: string) {
  const res = await fetch(jwksUrl, { headers: { accept: "application/json" } });
  if (!res.ok) throw new UnauthorizedException(`JWKS prod HTTP ${res.status} — fail-closed`);
  const data = (await res.json()) as { keys?: unknown };
  if (!data || !Array.isArray(data.keys) || data.keys.length === 0) {
    throw new UnauthorizedException("JWKS prod kosong — fail-closed");
  }
  return data.keys as JwksCache["keys"];
}

function getEnv(config: ConfigService) {
  const jwksUrl = config.get<string>("SUPABASE_JWKS_URL")?.trim();
  const issuer = config.get<string>("SUPABASE_ISSUER")?.trim();
  // AUD DICABUT TOTAL (human FINAL 2026-12-07): SUPABASE_AUDIENCE tidak dibaca — jose tanpa opts.audience.
  const skew = Number(config.get("SSO_CLOCK_SKEW_S", 60));
  const ttlMs = Number(config.get("SSO_JWKS_TTL_MS", 10 * 60 * 1000));
  if (!jwksUrl || !issuer) {
    throw new UnauthorizedException("Konfigurasi SSO hilang (SUPABASE_JWKS_URL/SUPABASE_ISSUER) — fail-closed");
  }
  return { jwksUrl, issuer, skew: Number.isSafeInteger(skew) ? skew : 60, ttlMs: ttlMs > 0 ? ttlMs : 600000 };
}

function extractRoleScope(payload: JWTPayload): { role: string; scope: string } | null {
  const rec = payload as Record<string, unknown>;
  const pick = (v: unknown): string | null => (typeof v === "string" ? v.trim() : null);
  // Kandidat lokasi klaim (TODO VERIFIKASI_PM_PROD: PM tentukan SATU lokasi kanonis):
  const role = pick(rec.role) ?? pick((rec.app_metadata as Record<string, unknown> | undefined)?.role) ?? pick((rec.user_metadata as Record<string, unknown> | undefined)?.role);
  const scopeRaw = rec.scope ?? (rec.app_metadata as Record<string, unknown> | undefined)?.scope ?? (rec.user_metadata as Record<string, unknown> | undefined)?.scope ?? rec.scopes;
  let scope = "";
  if (typeof scopeRaw === "string") scope = scopeRaw.trim();
  else if (Array.isArray(scopeRaw)) scope = scopeRaw.filter((s): s is string => typeof s === "string").join(" ").trim();
  if (role !== "admin" || scope.split(/[\s,]+/).includes("SIMRS") === false || scope === "") return null;
  // exact-match: role HARUS 'admin' dan scope list HARUS memuat 'SIMRS' exact
  if (role !== "admin") return null;
  const parts = scope.split(/[\s,]+/);
  if (!parts.includes("SIMRS")) return null;
  return { role, scope: "SIMRS" };
}

/**
 * SA-SIMRS-0017: baca klaim NAMA — top-level dulu (full_name → name → display_name
 * → displayName), lalu `user_metadata`, lalu `app_metadata`. Trim + abaikan string
 * kosong. TIDAK ada fallback di sini: `hasRealName=false` menandai bahwa `name`
 * hasil fallback (prefix email / last resort) dan TIDAK boleh menimpa nama baik di DB.
 */
function extractName(payload: JWTPayload): { rawName: string; hasRealName: boolean } {
  const rec = payload as Record<string, unknown>;
  const pick = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
  const meta = (key: "user_metadata" | "app_metadata"): Record<string, unknown> =>
    (rec[key] as Record<string, unknown> | undefined) ?? {};
  const userMeta = meta("user_metadata");
  const appMeta = meta("app_metadata");
  const keys = ["full_name", "name", "display_name", "displayName"] as const;
  const candidates: unknown[] = [
    ...keys.map((k) => rec[k]),
    ...keys.map((k) => userMeta[k]),
    ...keys.map((k) => appMeta[k])
  ];
  for (const candidate of candidates) {
    const value = pick(candidate);
    if (value) return { rawName: value, hasRealName: true };
  }
  return { rawName: "", hasRealName: false };
}

@Injectable()
export class SupabaseSsoGuard implements CanActivate {
  private readonly logger = new Logger(SupabaseSsoGuard.name);

  constructor(
    private readonly config: ConfigService,
    private readonly prisma: PrismaService
  ) {}

  /**
   * SA-SIMRS-0018: petakan `sub` SSO → `User.id` lokal (cuid) untuk SETIAP request
   * Bearer. DIPANGGIL sekali per request, TIDAK di-cache — hanya JWKS yang boleh
   * di-cache. `sub` BUKAN FK `AuditLog.actorId` (FK ke User.id lokal).
   */
  private async resolveLocalUserId(sub: string): Promise<string> {
    const user = await this.prisma.user.findUnique({
      where: { supabaseSub: sub },
      select: { id: true }
    });
    if (!user) {
      throw new UnauthorizedException("Akun SSO belum terdaftar di SIMRS — hubungi admin");
    }
    return user.id;
  }

  /** Baca cookie sesi signed `simrs_sso` dari header mentah (tanpa cookie-parser). */
  private readSessionCookie(req: { headers: Record<string, string | undefined> }): string | null {
    const header = req.headers?.cookie ?? req.headers?.["cookie"];
    if (!header) return null;
    for (const part of header.split(";")) {
      const idx = part.indexOf("=");
      if (idx < 0) continue;
      const name = part.slice(0, idx).trim();
      if (name !== SSO_COOKIE_NAME) continue;
      try {
        return decodeURIComponent(part.slice(idx + 1).trim());
      } catch {
        return part.slice(idx + 1).trim();
      }
    }
    return null;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const http = context.switchToHttp();
    const req = http.getRequest<{
      headers: Record<string, string>;
      cookies?: Record<string, string>;
      user?: SsoUser;
    }>();
    const res = http.getResponse<{
      append?: (key: string, value: string) => void;
      setHeader?: (key: string, value: string) => void;
    }>();
    const auth = req.headers?.authorization ?? req.headers?.["authorization"];
    // OPSI A: Bearer tetap didukung; bila tanpa Bearer, coba cookie sesi signed.
    if (auth?.startsWith("Bearer ")) {
      const token = auth.slice(7).trim();
      if (!token) throw new UnauthorizedException("Token SSO hilang");
      const { sub, email, name, hasRealName, role, scope } = await this.verifyAccessToken(token);
      const localUserId = await this.resolveLocalUserId(sub);
      // I1: penanda ADMIN_SSO HANYA diproduksi pintu SSO setelah verifikasi lengkap.
      req.user = { sub, email, name, hasRealName, role, scope, localUserId, principalKind: "ADMIN_SSO" };
      return true;
    }
    const cookieRaw = req.cookies?.[SSO_COOKIE_NAME] ?? this.readSessionCookie(req);
    if (!cookieRaw) throw new UnauthorizedException("Token SSO hilang");
    // Cookie mentah lama (user-id tanpa `v1.`) DITOLAK di verify (401, bukan bypass).
    // M4: verifikasi menerima secret aktif + (masih dalam grace) secret lama.
    const secrets = getSsoSessionSecrets(this.config);
    const activeSecret = secrets[0] as string; // selalu ada (fail-closed di getSsoSessionSecret)
    const skew = Number(this.config.get("SSO_CLOCK_SKEW_S", 60));
    const session = verifySsoSessionCookie(cookieRaw, secrets, Number.isSafeInteger(skew) ? skew : 60);
    // SA-SIMRS-0018: cookie menyimpan `uid` = User.id lokal yang ditandatangani
    // saat exchange/login — sudah merupakan identitas lokal yang valid untuk FK.
    // I1: cookie SSO tervalidasi (signature + exact admin/SIMRS via verify) → ADMIN_SSO.
    req.user = {
      sub: session.sub,
      email: "",
      name: "",
      hasRealName: false,
      role: session.role,
      scope: session.scope,
      localUserId: session.uid,
      principalKind: "ADMIN_SSO"
    };
    // M1 sliding H2: setiap request ber-cookie valid memperbarui iat/exp + Max-Age.
    // Tanda tangani SELALU dengan secret aktif — cookie lama (grace) otomatis
    // bermigrasi tanpa tendangan. Bearer tidak menyentuh cookie.
    applySsoSessionCookie(
      res,
      createSsoSessionCookie(
        { sub: session.sub, uid: session.uid, role: session.role, scope: session.scope },
        activeSecret
      )
    );
    return true;
  }

  /**
   * Verifikasi access_token JWT prod (dipakai jalur Bearer DAN penukar-code BFF).
   * Publik untuk dipanggil SsoExchangeService — SATU lokasi kanonis validasi
   * RS256/JWKS + iss + exp/skew + role/scope exact. TANPA `aud` (dikunci 2026-12-07).
   * Audit 401: satu baris `sso-auth-reject label=jwt-invalid reason=<label>` —
   * TANPA token/code/verifier/key/email di log; 403 (role/scope) sengaja tidak dilog di sini.
   */
  async verifyAccessToken(token: string): Promise<SsoUser> {
    try {
      return await this.verifyToken(token);
    } catch (error) {
      if (!(error instanceof ForbiddenException)) {
        this.logger.warn(`sso-auth-reject label=jwt-invalid reason=${ssoJwtFailureReason(error)}`);
      }
      throw error;
    }
  }

  private async verifyToken(token: string): Promise<SsoUser> {
    const env = getEnv(this.config);
    const verifyOnce = async (force: boolean) => {
      const fresh = jwksCache && jwksUrlCached === env.jwksUrl && Date.now() - jwksCache.fetchedAt < env.ttlMs;
      let keys: JwksCache["keys"];
      if (fresh && !force) keys = jwksCache!.keys;
      else {
        if (Date.now() < jwksBlockedUntil) throw new UnauthorizedException("JWKS circuit terbuka — fail-closed");
        try {
          keys = await fetchJwks(env.jwksUrl);
          jwksCache = { keys, fetchedAt: Date.now() };
          jwksUrlCached = env.jwksUrl;
          jwksFailures = 0; jwksBlockedUntil = 0;
        } catch (e) {
          const msg = e instanceof Error ? e.message : "";
          if (FETCH_FAIL_RE.test(msg)) {
            jwksFailures += 1;
            if (jwksFailures >= 3) jwksBlockedUntil = Date.now() + 30_000;
          }
          throw e;
        }
      }
      // AUD DICABUT TOTAL: hanya iss + clockTolerance; NOL opts.audience ke jose.
      const opts: { issuer: string; clockTolerance: number } = { issuer: env.issuer, clockTolerance: env.skew };
      const { payload } = await jwtVerify(token, createLocalJWKSet({ keys }), opts);
      return payload;
    };
    let payload: JWTPayload;
    try { payload = await verifyOnce(false); }
    catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (KID_UNKNOWN_RE.test(msg)) {
        try { payload = await verifyOnce(true); }
        catch (refreshError) {
          throw withReason(new UnauthorizedException("Token SSO tidak valid"), ssoJwtFailureReason(refreshError));
        }
      } else if (e instanceof UnauthorizedException) throw withReason(e, ssoJwtFailureReason(e));
      else throw withReason(new UnauthorizedException("Token SSO tidak valid/expired"), ssoJwtFailureReason(e));
    }
    const sub: unknown = payload.sub;
    if (typeof sub !== "string" || !sub) throw new UnauthorizedException("Klaim sub hilang");
    if (typeof payload.exp !== "number") throw new UnauthorizedException("Klaim exp hilang");
    const mapped = extractRoleScope(payload);
    if (!mapped) throw new ForbiddenException("Akses ditolak — hubungi admin (bukan admin+SIMRS)");
    const rec = payload as Record<string, unknown>;
    const email: string = typeof rec.email === "string" ? rec.email.trim().toLowerCase() : "";
    const { rawName, hasRealName } = extractName(payload);
    // SA-SIMRS-0017: email sintetis <sub>@sso.local TIDAK boleh jadi prefix nama
    // (prefix = sub = UUID yang bocor ke UI). Fallback last resort saja.
    const emailPrefix = email && !email.endsWith(SSO_SYNTHETIC_EMAIL_SUFFIX) ? (email.split("@")[0] ?? "") : "";
    const name: string = rawName || emailPrefix || SSO_NAME_FALLBACK;
    // verifyToken hanya lolos setelah exact-match admin+SIMRS → principal ADMIN_SSO.
    return { sub, email, name, hasRealName, role: mapped.role, scope: mapped.scope, principalKind: "ADMIN_SSO" };
  }
}
