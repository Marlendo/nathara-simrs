/**
 * @file pkce.ts — SSO initiate + callback client-side (SA-SIMRS-0010 §6.3).
 * @path apps/frontend-vite/src/lib/sso/pkce.ts
 * @description WebCrypto (getRandomValues + subtle.digest SHA-256), TANPA
 *   node:crypto/Buffer, TANPA secret/anon key, TANPA log token/code/verifier.
 *   state/verifier/next HANYA di sessionStorage + TTL 1800 dtk, hapus di finally.
 *   origin exchange = same-origin /v1 (nginx proxy → BE). TANPA aud, scope KOSONG.
 */

/** CLIENT_ID / callback publik — identifier, BOLEH di bundle. */
export const SSO_CLIENT_ID = "simrs";
export const SSO_AUTHORIZE_URL = "https://sso.nathara.ac.id/login";
export const SSO_CALLBACK_URL = "https://simrs.nathara.ac.id/auth/callback";

/** grace alur IdP = 1800 dtk (nilai aktual code lama; JANGAN turunkan ke 600). */
export const SSO_FLOW_MAX_AGE_S = 30 * 60;

/** SA-SIMRS-0014: cooldown 429 — user HARUS berhenti ±60 dtk sebelum initiate BARU. */
export const SSO_THROTTLE_COOLDOWN_S = 60;

const STORE_PREFIX = "simrs.pkce";
export const KEY_STATE = `${STORE_PREFIX}.state`;
export const KEY_VERIFIER = `${STORE_PREFIX}.verifier`;
export const KEY_NEXT = `${STORE_PREFIX}.next`;
export const KEY_SAVED_AT = `${STORE_PREFIX}.savedAt`;

/**
 * Prefix halaman SIMRS yang boleh jadi tujuan `next` (copy verbatim flow.ts).
 * [SA-SIMRS-0026] `hospital-admin` DIPERTAHANKAN di allowlist bukan karena halaman
 * itu masih ada, melainkan karena bookmark lama harus melewati tombstone yang
 * meredirect ke area baru — jangan dihapus dari regex ini pada FASE A.
 */
const SAFE_NEXT_RE =
  /^\/(dashboard|admin|doctor|staff|appointments|patients|visits|medical-records|prescriptions|billing|files|laboratory|radiology|reports|hospital-admin|system-admin)(\/|$)/;
const DENIED_NEXT_RE = /^\/(login|auth|signup|patient-login|portal|patient)(\/|$)/;

/** ERROR_COPY verbatim dari app/login/page.tsx (UI/UX tak berubah). */
export const ERROR_COPY: Record<string, string> = {
  "sso-not-configured": "SSO belum dikonfigurasi di server — hubungi admin. (sso-not-configured)",
  "sso-state": "Tautan login sudah tidak berlaku (>30 menit di layar SSO) — klik Masuk via SSO sekali lagi untuk memulai yang baru. (sso-state)",
  "session-expired": "Sesi 12 jam sudah habis — masuk ulang via SSO. Pekerjaan Anda tidak hilang; Anda akan kembali ke halaman semula.",
  "session-invalid": "Sesi tidak ditemukan/tidak valid (cookie hilang/rusak atau secret dirotasi) — masuk ulang via SSO sekali saja.",
  "sso-failed": "Verifikasi SSO gagal — ulangi atau hubungi admin. (sso-failed)",
  "too-many-attempts": "Terlalu banyak permintaan, tunggu ±60 detik lalu 1x initiate baru. Jangan refresh/klik berulang. (too-many-attempts)",
  forbidden: "Akses ditolak (403) — akun wajib role admin + scope SIMRS exact. Hubungi admin.",
  "sso-cancelled": "Login SSO dibatalkan — silakan coba lagi."
};

function b64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** state 32 byte acak → 43 char base64url, sekali pakai. */
export async function createState(): Promise<string> {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

/**
 * PKCE S256: verifier 64 byte acak → 86 char base64url (kontrak DTO BE
 * `@Matches(/^[A-Za-z0-9_-]{86}$/)` dipertahankan 1:1), challenge SHA-256.
 */
export async function createPkcePair(): Promise<{ verifier: string; challenge: string }> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(64)));
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return { verifier, challenge: b64url(new Uint8Array(digest)) };
}

/**
 * `next` aman: tolak `//evil`, skema absolut, backslash, `..`, route non-allowlist,
 * serta /login|/auth/*|/signup|/patient-login|/portal/*|/patient/*. Default /dashboard.
 */
export function safeNext(raw: string | null | undefined): string {
  if (!raw || typeof raw !== "string") return "/dashboard";
  if (raw.startsWith("//") || raw.includes("\\") || raw.includes("..")) return "/dashboard";
  if (/^[a-z][a-z0-9+.-]*:/i.test(raw)) return "/dashboard";
  if (DENIED_NEXT_RE.test(raw)) return "/dashboard";
  if (raw === "/") return raw;
  if (!SAFE_NEXT_RE.test(raw)) return "/dashboard";
  return raw;
}

/**
 * [DEV-SIMRS-0031 / SA-SIMRS-0026] Tujuan pasca-login SSO.
 * `ADMIN_SSO` tetap mendarat di `/system-admin` (landing default), walaupun
 * `/dashboard` kini boleh dibuka (door `any`). `next` ke `/hospital-admin/*`
 * diganti `/system-admin` agar tidak melalui tombstone internal. Area lain yang diizinkan
 * (`/system-admin/*`, `/admin`, klinis) tetap dipertahankan lewat `safeNext`.
 * `safeNext` itu sendiri TIDAK diubah — dipakai jalur login internal yang
 * sah untuk `HOSPITAL_ADMIN`.
 */
export function ssoSafeNext(raw: string | null | undefined): string {
  const next = safeNext(raw);
  if (next === "/" || next === "/dashboard" || next.startsWith("/hospital-admin")) {
    return "/system-admin";
  }
  return next;
}

/** URL authorize dengan konteks PKCE penuh — TANPA `aud`, scope KOSONG. */
export function buildAuthorizeUrl(input: { state: string; codeChallenge: string }): string {
  const params = new URLSearchParams({
    response_type: "code",
    client_id: SSO_CLIENT_ID,
    redirect_uri: SSO_CALLBACK_URL,
    scope: "",
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256"
  });
  return `${SSO_AUTHORIZE_URL}?${params.toString()}`;
}

let initiateInflight: Promise<void> | null = null;

/** Initiate: simpan state/verifier/next di sessionStorage, redirect ke IdP. */
export function initiateSso(rawNext: string | null | undefined): Promise<void> {
  if (initiateInflight) return initiateInflight;
  initiateInflight = (async () => {
    // [DEV-SIMRS-0031] SSO = ADMIN_SSO → resolver khusus (landing /system-admin).
    const next = ssoSafeNext(rawNext);
    const state = await createState();
    const { verifier, challenge } = await createPkcePair();
    const store = window.sessionStorage;
    store.setItem(KEY_STATE, state);
    store.setItem(KEY_VERIFIER, verifier);
    store.setItem(KEY_NEXT, next);
    store.setItem(KEY_SAVED_AT, String(Date.now()));
    window.location.assign(buildAuthorizeUrl({ state, codeChallenge: challenge }));
  })().finally(() => {
    initiateInflight = null;
  });
  return initiateInflight;
}

/** Hapus state/verifier/next pasca-callback (sukses maupun gagal). */
export function clearPkceFlow(): void {
  const store = window.sessionStorage;
  for (const key of [KEY_STATE, KEY_VERIFIER, KEY_NEXT, KEY_SAVED_AT]) store.removeItem(key);
}

/** UX anti-double-klik + replay sekali pakai (TTL 1800 dtk, bukan otoritas lintas-tab). */
const claimedStates = new Map<string, number>();
const inflightStates = new Map<string, Promise<ExchangeResult>>();

export type ExchangeResult =
  | { ok: true; next: string }
  | { ok: false; error: string; next: string };

function claimState(state: string): boolean {
  const now = Date.now();
  for (const [key, at] of claimedStates) {
    if (now - at > SSO_FLOW_MAX_AGE_S * 1000) claimedStates.delete(key);
  }
  if (claimedStates.has(state) || inflightStates.has(state)) return false;
  claimedStates.set(state, now);
  return true;
}

function mapExchangeError(status: number, message: string): string {
  if (status === 403) return "forbidden";
  // SA-SIMRS-0014: 429 = throttle, BUKAN verifikasi gagal. Copy + cooldown khusus.
  if (status === 429) return "too-many-attempts";
  if (status === 503 || /belum dikonfigurasi/i.test(message)) return "sso-not-configured";
  return "sso-failed";
}

/**
 * Callback: cocokkan state, tukar code same-origin, hapus data di finally,
 * buang `?code&state` dari URL/history, kembali ke `safeNext`.
 */
export function handleSsoCallback(params: {
  code: string | null;
  state: string | null;
  error?: string | null;
  next?: string | null;
}): Promise<ExchangeResult> {
  const store = window.sessionStorage;
  // SA-SIMRS-0014: next aktual (aman) ikut ke semua cabang, termasuk error —
  // callback TIDAK pernah lagi menulis `next: ""` hardcoded.
  // [DEV-SIMRS-0031] resolver SSO memaksa /system-admin untuk next terlarang.
  const next = ssoSafeNext(store.getItem(KEY_NEXT) ?? params.next ?? "");

  if (params.error) {
    clearPkceFlow();
    history.replaceState(null, "", "/auth/callback");
    return Promise.resolve({ ok: false, error: "sso-cancelled", next });
  }

  const code = params.code ?? "";
  const returnedState = params.state ?? "";
  const flowState = store.getItem(KEY_STATE) ?? "";
  const codeVerifier = store.getItem(KEY_VERIFIER) ?? "";
  const savedAt = Number(store.getItem(KEY_SAVED_AT) ?? "0");
  const expired = !savedAt || Date.now() - savedAt > SSO_FLOW_MAX_AGE_S * 1000;

  if (!code || !returnedState || !flowState || !codeVerifier || returnedState !== flowState || expired) {
    clearPkceFlow();
    history.replaceState(null, "", "/auth/callback");
    return Promise.resolve({ ok: false, error: "sso-state", next });
  }

  const inflight = inflightStates.get(returnedState);
  if (inflight) {
    // Double-submit saat exchange pertama berjalan → tunggu hasilnya, TANPA POST kedua.
    return inflight.then((result) => {
      history.replaceState(null, "", "/auth/callback");
      return result;
    });
  }
  if (!claimState(returnedState)) {
    clearPkceFlow();
    history.replaceState(null, "", "/auth/callback");
    return Promise.resolve({ ok: false, error: "sso-state", next });
  }

  const task = (async (): Promise<ExchangeResult> => {
    try {
      const response = await fetch("/v1/auth/sso/exchange", {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, state: returnedState, codeVerifier })
      });
      if (!response.ok) {
        let message = "";
        try {
          const payload = (await response.json()) as { error?: { message?: string } };
          message = payload?.error?.message ?? "";
        } catch {
          message = "";
        }
        return { ok: false, error: mapExchangeError(response.status, message), next };
      }
      return { ok: true, next };
    } catch {
      // Network/parse failure — BUKAN throttle (429 sudah dibedakan di atas).
      return { ok: false, error: "sso-failed", next };
    } finally {
      clearPkceFlow();
      history.replaceState(null, "", "/auth/callback");
      inflightStates.delete(returnedState);
    }
  })();
  inflightStates.set(returnedState, task);
  return task;
}

/** Pesan error jujur untuk tampilan (tanpa token/code/state). */
export function errorCopy(error: string | null | undefined): string {
  if (!error) return "";
  return ERROR_COPY[error] ?? `SSO gagal (${error}) — ulangi atau hubungi admin.`;
}
