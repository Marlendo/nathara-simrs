/**
 * @file api.ts (Vite-ized)
 * @path apps/frontend-vite/src/lib/api.ts
 * @description Klien HTTP Axios: base URL same-origin /v1, cookie sesi SSO
 *   httpOnly (withCredentials), tendangan 401/503 jujur + `?next`.
 *   Dibawa verbatim dari FE lama; HANYA env lama→import.meta.env + ensureSession()
 *   untuk beforeLoad SPA. 403 data TIDAK redirect global (SA §12.4 C): ErrorState
 *   inline per kartu; /403 penuh HANYA via ensureSession/requireSession (/v1/auth/me).
 *   DEV-0029: 401 data TIDAK langsung redirect — probe `/v1/auth/internal/me`
 *   dulu. Bila pintu internal masih sah, error diteruskan ke kartu (inline).
 *   Redirect HANYA bila tidak ada sesi pintu manapun. Probe memakai fetch native
 *   (bukan axios) agar tidak masuk interceptor ini / tidak loop.
 *   SA-0022 F2: 401 `/auth/me` (SSO-only, wajar untuk user internal) JUGA wajib
 *   cek pintu internal sebelum redirect. HANYA 401 dari `/auth/internal/me`
 *   yang skip probe (probe-from-probe = rekursi). Dua cookie → SSO menang
 *   deterministik via `ensureActiveSession()`; interceptor tidak pernah
 *   menimpa fallback internal ke atas sesi SSO yang valid.
 *   SA-SIMRS-0015: 429 = kuota throttle, BUKAN sesi invalid → SessionHttpError(429)
 *   (kartu cooldown), JANGAN null → redirect /login (self-sustaining loop).
 *   NOL refresh token lokal, NOL anon key, NOL secret di bundle.
 */

import axios from "axios";

import { readCsrfToken } from "@/lib/csrf";
import { parseRetryAfter } from "@/lib/query-retry";
import type { AuthUser } from "@/lib/types";

/** Mutasi yang memerlukan double-submit CSRF bila cookie `simrs_csrf` ada. */
const CSRF_MUTATION_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

const LOCALHOST_HOSTS = new Set(["localhost", "127.0.0.1"]);

function resolveApiBaseUrl() {
  const configured = import.meta.env.VITE_API_URL?.trim();

  if (typeof window !== "undefined") {
    const pageHost = window.location.hostname;
    let apiHost = "localhost";
    let configuredPort = "";

    if (configured) {
      try {
        const parsed = new URL(configured);
        apiHost = parsed.hostname;
        configuredPort = parsed.port;
      } catch {
        apiHost = "127.0.0.1";
      }
    }

    if (!LOCALHOST_HOSTS.has(pageHost) && LOCALHOST_HOSTS.has(apiHost)) {
      if (!configuredPort || configuredPort === "80" || configuredPort === "443") {
        return `${window.location.origin}/v1`;
      }
      const protocol = window.location.protocol === "https:" ? "https" : "http";
      const apiPort = configuredPort || "4000";
      return `${protocol}://${pageHost}:${apiPort}/v1`;
    }
  }

  if (configured) {
    const normalized = configured.replace(/\/+$/, "");
    return normalized.endsWith("/v1") ? normalized : `${normalized}/v1`;
  }

  if (import.meta.env.DEV) {
    return "http://localhost:4000/v1";
  }

  if (typeof window !== "undefined") {
    return `${window.location.origin}/v1`;
  }

  return "http://localhost:4000/v1";
}

export const api = axios.create({
  baseURL: resolveApiBaseUrl(),
  timeout: 30_000,
  withCredentials: true
});

api.interceptors.request.use((config) => {
  config.withCredentials = true;
  // DEV-SIMRS-0050: semua mutasi axios (termasuk /activate, /reset-password,
  // form publik lain) wajib double-submit bila cookie simrs_csrf yatim/atau
  // masih ada. Tanpa cookie → TIDAK mengirim header (Origin check BE tetap jalan).
  if (CSRF_MUTATION_METHODS.has((config.method ?? "GET").toUpperCase())) {
    const csrf = readCsrfToken();
    if (csrf) {
      const headers = config.headers as
        | { set?: (key: string, value: string) => void }
        | Record<string, string>
        | undefined;
      if (headers && typeof headers.set === "function") headers.set("X-CSRF-Token", csrf);
      else if (headers) (headers as Record<string, string>)["X-CSRF-Token"] = csrf;
    }
  }
  return config;
});

const LOGIN_SKIP_PREFIXES = ["/login", "/auth/callback", "/403", "/maintenance", "/api/"];
/**
 * SA-0022 F2: HANYA probe pintu internal yang boleh skip `hasValidInternalDoor()`.
 * Memprobe `/auth/internal/me` dari interceptor saat menangani 401
 * `/auth/internal/me` sendiri = rekursi → karenanya di-skip. `/auth/me`
 * (SSO-only) sengaja TIDAK masuk: 401-nya WAJAR untuk user internal, jadi tetap
 * cek pintu internal dulu sebelum redirect. Probe memakai fetch native → tidak
 * masuk interceptor ini → tidak loop.
 */
const INTERNAL_SELF_PROBE_PATH = "/auth/internal/me";
let sessionRedirecting = false;
let internalDoorProbe: Promise<boolean> | null = null;
/** SA-0025: hasil probe dipakai ulang 5 detik — satu 401 tidak memicu banjir probe. */
const INTERNAL_DOOR_CACHE_MS = 5_000;
let internalDoorResult: { at: number; valid: boolean } | null = null;

/**
 * DEV-0029: cek pintu internal berbasis COOKIE (bukan `activeDoor` di memori —
 * state memori hilang saat reload). `fetch` native sengaja dipakai: tidak melalui
 * interceptor axios ini, jadi tidak ada rekursi 401 → probe → 401.
 * 200 = sesi internal sah; semua status lain = tidak ada pintu internal.
 */
function hasValidInternalDoor(): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  if (internalDoorProbe) return internalDoorProbe;
  if (
    internalDoorResult &&
    Date.now() - internalDoorResult.at < INTERNAL_DOOR_CACHE_MS
  ) {
    return Promise.resolve(internalDoorResult.valid);
  }
  internalDoorProbe = (async () => {
    try {
      const res = await fetch("/v1/auth/internal/me", {
        method: "GET",
        credentials: "include",
        headers: { accept: "application/json" }
      });
      return res.status === 200;
    } catch {
      return false;
    }
  })()
    .then((valid) => {
      internalDoorResult = { at: Date.now(), valid };
      return valid;
    })
    .finally(() => {
      internalDoorProbe = null;
    });
  return internalDoorProbe;
}

function sessionErrorReason(err: unknown): "session-expired" | "session-invalid" {
  const message = (err as { response?: { data?: { message?: unknown } } })?.response?.data?.message;
  const text = typeof message === "string" ? message : "";
  return /kedaluwarsa|expired/i.test(text) ? "session-expired" : "session-invalid";
}

function redirectToLogin(reason: "session-expired" | "session-invalid"): void {
  if (typeof window === "undefined" || sessionRedirecting) return;
  const pathname = window.location.pathname;
  if (LOGIN_SKIP_PREFIXES.some((prefix) => pathname.startsWith(prefix))) return;
  sessionRedirecting = true;
  const url = new URL("/login", window.location.origin);
  url.searchParams.set("next", pathname);
  url.searchParams.set("error", reason);
  window.location.assign(url.toString());
}

function redirectToMaintenance(): void {
  if (typeof window === "undefined" || sessionRedirecting) return;
  if (window.location.pathname.startsWith("/maintenance")) return;
  sessionRedirecting = true;
  window.location.assign("/maintenance");
}

api.interceptors.response.use(
  (res) => res,
  async (err) => {
    const status = err?.response?.status;
    const original = err?.config;
    if (status === 401) {
      const requestPath = String(original?.url ?? "").split("?")[0] || "<unknown>";
      const isInternalSelfProbe = requestPath.includes(INTERNAL_SELF_PROBE_PATH);
      // SA-0022 F2: 401 /auth/me, /auth/profile, atau endpoint data dengan pintu
      // internal yang masih valid = kegagalan otorisasi/data, BUKAN sesi invalid.
      // Lempar ke caller agar ErrorState inline per kartu tampil — JANGAN tendang
      // user (penyebab loop login). HANYA 401 dari /auth/internal/me yang skip
      // probe (anti-rekursi). Deteksi pintu berbasis cookie via fetch native.
      const internalDoorValid = !isInternalSelfProbe && (await hasValidInternalDoor());
      if (internalDoorValid) {
        if (import.meta.env.DEV) console.warn("[api] 401, pintu internal aktif", requestPath);
        throw err;
      }
      redirectToLogin(sessionErrorReason(err));
      throw err;
    }
    // 403 = izin data (listPatients/queues/dsb.), BUKAN sesi invalid. Jangan
    // window.location.assign("/403"): ErrorState inline per kartu sudah ada.
    // /403 penuh HANYA untuk ensureSession/requireSession yang melempar
    // SessionHttpError(403) dari GET /v1/auth/me (native fetch, router redirect).
    if (status === 403) {
      if (import.meta.env.DEV) {
        // Konteks endpoint: path saja, tanpa query/body/nilai (TANPA secret/PII).
        console.warn("[api] 403 data", String(original?.url ?? "").split("?")[0] || "<unknown>");
      }
      throw err;
    }
    if (status === 503 && typeof window !== "undefined") {
      const requestUrl = String(original?.url ?? "");
      const isSettingsRequest = requestUrl.includes("/system/settings");
      const code = (err?.response?.data as { error?: { code?: string } })?.error?.code;
      if (
        code === "MAINTENANCE_MODE" &&
        !isSettingsRequest &&
        !window.location.pathname.startsWith("/maintenance") &&
        !window.location.pathname.startsWith("/system-admin/settings")
      ) {
        redirectToMaintenance();
        return new Promise(() => {});
      }
    }
    throw err;
  }
);

/** Status HTTP session untuk cabang guard beforeLoad (403/503 → halaman khusus). */
export class SessionHttpError extends Error {
  /** SA-0025: cooldown UI memakai Retry-After server bila tersedia. */
  constructor(
    readonly status: number,
    readonly retryAfterMs?: number
  ) {
    super(`session-http-${status}`);
  }
}

type SessionCache = { user: AuthUser | null; promise: Promise<AuthUser | null> | null };
const sessionCache: SessionCache = { user: null, promise: null };

/**
 * Guard `beforeLoad`: GET /v1/auth/me same-origin (cookie httpOnly),
 * cache in-memory (bukan cache decision). 401 → null (redirect /login?next),
 * 403 → SessionHttpError(403) → /403, 503 → SessionHttpError(503) → /maintenance,
 * 429 → SessionHttpError(429) → kartu cooldown (BUKAN /login, BUKAN re-SSO).
 */
export function ensureSession(): Promise<AuthUser | null> {
  if (sessionCache.user) return Promise.resolve(sessionCache.user);
  if (sessionCache.promise) return sessionCache.promise;
  sessionCache.promise = fetch("/v1/auth/me", {
    credentials: "include",
    headers: { accept: "application/json" }
  })
    .then(async (res) => {
      if (res.status === 401) return null;
      if (res.status === 403) throw new SessionHttpError(403);
      if (res.status === 503) throw new SessionHttpError(503);
      // SA-SIMRS-0015: 429 = bucket throttle penuh, sesi MASIH VALID. Kembalikan
      // null ⇒ router redirect `session-invalid` ⇒ user login ulang ⇒ bucket makin
      // penuh (loop). Lempar error agar errorComponent menampilkan cooldown.
      if (res.status === 429) {
        const after = parseRetryAfter(res.headers?.get?.("retry-after") ?? null);
        throw new SessionHttpError(429, after ?? undefined);
      }
      if (!res.ok) return null;
      const payload = (await res.json()) as { success?: boolean; data?: AuthUser } & AuthUser;
      const user = payload?.success === true ? (payload.data as AuthUser) : payload;
      sessionCache.user = user;
      return user;
    })
    .finally(() => {
      sessionCache.promise = null;
    });
  return sessionCache.promise;
}

/** invalidate cache sesi (logout / pergantian sesi). */
export function invalidateSession(): void {
  sessionCache.user = null;
  sessionCache.promise = null;
  internalDoorResult = null;
}
