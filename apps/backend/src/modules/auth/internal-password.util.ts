/**
 * @file internal-password.util.ts
 * @path apps/backend/src/modules/auth/internal-password.util.ts
 * @description [F2 internal auth] Hash/verifikasi password pintu internal.
 *   Runtime container = Bun (`oven/bun:1-slim`, CMD `bun dist/main.js`, ter-observe
 *   Bun 1.4.5) → WAJIB memakai `Bun.password` (argon2id bawaan). NOL dependency
 *   baru: TIDAK ada library hash eksternal → tidak ada supply-chain audit baru.
 *   Fail-closed bila runtime bukan Bun (JANGAN fallback ke sha256/md5).
 * @see plan/sa_simrs_0020_f1_contract.md §3.1, §9
 * @see https://bun.sh/docs/runtime/hashing (Bun.password.hash/verify)
 */

/** Subset API Bun.password yang dipakai — dideklarasikan lokal agar NOL @types/bun. */
type BunPasswordHashOptions = {
  algorithm: "argon2id";
  memoryCost?: number;
  timeCost?: number;
};

type BunPasswordApi = {
  hash(password: string, options?: BunPasswordHashOptions): Promise<string>;
  verify(password: string, hash: string): Promise<boolean>;
};

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 128;

function passwordApi(): BunPasswordApi {
  const api = (globalThis as unknown as { Bun?: { password?: BunPasswordApi } }).Bun?.password;
  if (!api || typeof api.hash !== "function" || typeof api.verify !== "function") {
    // TIDAK ada fallback hash lemah: runtime wajib Bun. Node → STOP (PM/SA audit).
    throw new Error("internal-auth-runtime-requires-bun-password");
  }
  return api;
}

/** Argon2id (PHC string, salt otomatis) — format tersimpan di User.passwordHash. */
export async function hashInternalPassword(plain: string): Promise<string> {
  return passwordApi().hash(plain, { algorithm: "argon2id" });
}

/** Deteksi algoritma dari hash; hash rusak → false (fail-closed). */
export async function verifyInternalPassword(plain: string, hash: string): Promise<boolean> {
  try {
    return await passwordApi().verify(plain, hash);
  } catch {
    return false;
  }
}

const COMMON_PASSWORDS = new Set([
  "password", "password123", "password1234", "123456789012", "qwerty123456",
  "admin123456", "admin12345", "simrs123456", "nathara123", "welcome123",
  "letmein1234", "abcdefghijkl", "12345678901", "iloveyou1234"
]);

/**
 * Kebijakan password baru (§3.1): 12–128 char, wajib campuran
 * huruf besar/kecil/angka/simbol, bukan password umum, tidak memakai
 * email/nama, dan tidak sama dengan password lama.
 * Mengembalikan null bila lolos, atau kode alasan stabil (TANPA nilai password).
 */
export async function validateInternalPasswordPolicy(
  candidate: string,
  ctx: { email: string; name: string; currentHash: string | null }
): Promise<string | null> {
  if (typeof candidate !== "string" || candidate.length < PASSWORD_MIN_LENGTH) {
    return "password-min-length";
  }
  if (candidate.length > PASSWORD_MAX_LENGTH) return "password-max-length";
  if (!/[a-z]/.test(candidate) || !/[A-Z]/.test(candidate) || !/[0-9]/.test(candidate) || !/[^A-Za-z0-9]/.test(candidate)) {
    return "password-complexity";
  }

  const lower = candidate.toLowerCase();
  if (COMMON_PASSWORDS.has(lower)) return "password-common";

  const emailLocal = (ctx.email || "").split("@")[0]?.toLowerCase() ?? "";
  const nameParts = (ctx.name || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((part) => part.length >= 4);
  if ((emailLocal.length >= 4 && lower.includes(emailLocal)) || nameParts.some((part) => lower.includes(part))) {
    return "password-personal";
  }

  if (ctx.currentHash && (await verifyInternalPassword(candidate, ctx.currentHash))) {
    return "password-reuse";
  }
  return null;
}
