/**
 * @file csrf.guard.ts
 * @path apps/backend/src/modules/auth/csrf.guard.ts
 * @description [F1 internal auth] CSRF double-submit + Origin/Sec-Fetch-Site
 *   (kontrak §4). Mutasi non-GET/HEAD/OPTIONS ke pintu internal wajib mengirim
 *   X-CSRF-Token = nilai cookie simrs_csrf, atau 400 csrf-invalid. Origin asing
 *   / tanpa keduanya → 403 csrf-origin. SESUATU token dibandingkan memakai
 *   timingSafeEqual dengan length guard (fail-closed beda panjang).
 * @see plan/sa_simrs_0020_f1_contract.md §4
 */

import { timingSafeEqual } from "node:crypto";

import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { authError } from "./internal-auth.errors";
import { INTERNAL_CSRF_COOKIE, readCookieHeader } from "./internal-session-cookie.util";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

@Injectable()
export class CsrfGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  private allowedOrigins(): Set<string> {
    const allowed = new Set<string>();
    const appUrl = this.config.get<string>("APP_URL", "https://simrs.nathara.ac.id");
    if (appUrl) allowed.add(appUrl.trim().replace(/\/+$/, ""));
    const cors = this.config.get<string | string[]>("CORS_ORIGIN", "*");
    const values = Array.isArray(cors) ? cors : [cors];
    for (const value of values) {
      if (typeof value === "string" && value.trim() && value !== "*") {
        allowed.add(value.trim().replace(/\/+$/, ""));
      }
    }
    return allowed;
  }

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{ headers: Record<string, string | undefined>; method?: string }>();
    const method = (req.method ?? "GET").toUpperCase();
    if (SAFE_METHODS.has(method)) return true;

    const cookieToken = readCookieHeader(req.headers?.cookie, INTERNAL_CSRF_COOKIE);
    const headerToken = req.headers?.["x-csrf-token"]?.trim() || null;

    // Publik (login/forgot/reset F2, logout tanpa sesi): tanpa cookie/token →
    // lolos double-submit, tetap kena Origin check (kontrak §4).
    if (cookieToken || headerToken) {
      if (!cookieToken || !headerToken) throw authError.csrfInvalid();
      const a = Buffer.from(cookieToken);
      const b = Buffer.from(headerToken);
      if (a.length !== b.length || !timingSafeEqual(a, b)) throw authError.csrfInvalid();
    }

    const origin = req.headers?.origin?.trim();
    const fetchSite = req.headers?.["sec-fetch-site"]?.trim();
    if (origin) {
      if (!this.allowedOrigins().has(origin.replace(/\/+$/, ""))) throw authError.csrfOrigin();
    } else if (fetchSite) {
      if (fetchSite !== "same-origin") throw authError.csrfOrigin();
    } else {
      throw authError.csrfOrigin();
    }
    return true;
  }
}
