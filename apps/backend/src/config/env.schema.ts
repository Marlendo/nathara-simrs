/**
 * @file env.schema.ts — migrasi SSO+R2 (K12): JWT_* + MINIO_* + SEED_* DIHAPUS dari schema.
 * Baru: SUPABASE_JWKS_URL/ISSUER, SSO_*, R2_*, DATABASE_URL sentral.
 * AUD DICABUT TOTAL (human FINAL 2026-12-07): SUPABASE_AUDIENCE dihapus dari schema — guard tidak baca aud.
 */
import { z } from "zod";

const csvToArray = z.string().transform((value: string) =>
  value.split(",").map((v: string) => v.trim()).filter(Boolean));

// String kosong (mis. REDIS_URL: ${REDIS_URL:-} di compose saat unset) = tidak diset.
const emptyToUndefined = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value: unknown) => (typeof value === "string" && value.trim() === "" ? undefined : value), schema);

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  SWAGGER_PATH: z.string().trim().min(1).default("docs"),
  CORS_ORIGIN: z.union([z.literal("*"), csvToArray]).default("*"),
  APP_URL: z.string().trim().default("https://simrs.nathara.ac.id"),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: emptyToUndefined(z.string().min(1).optional()),
  // SSO Supabase PROD (env-driven + fail-closed; JANGAN hardcode nilai prod)
  // TODO VERIFIKASI_PM_PROD: iss/JWKS URL eksak dari PM Production (aud DICABUT TOTAL 2026-12-07).
  SUPABASE_URL: z.string().trim().default("https://api.nathara.ac.id"),
  SUPABASE_JWKS_URL: z.string().trim().min(1),
  SUPABASE_ISSUER: z.string().trim().min(1),
  // anon/publishable key (file VPS via env) untuk tukar-code BFF PKCE.
  // service_role DILARANG TOTAL; kosong = fail-closed di SsoExchangeService.
  SUPABASE_ANON_KEY: emptyToUndefined(z.string().trim().min(1).optional()),
  SSO_JWKS_TTL_MS: z.coerce.number().int().positive().default(600000),
  SSO_CLOCK_SKEW_S: z.coerce.number().int().nonnegative().default(60),
  // H2 OPSI A: secret HMAC cookie sesi `simrs_sso` (file VPS via env, ≥32 char).
  // Opsional di schema agar boot/health tetap hijau; HILANG = fail-closed saat
  // terbitkan/verifikasi sesi (401/503 jujur, NOL fallback cookie mentah).
  SSO_SESSION_SECRET: emptyToUndefined(z.string().trim().min(1).optional()),
  // [F1 internal auth] TTL sesi internal — NAMA + default numerik, BUKAN secret.
  INTERNAL_SESSION_IDLE_TTL_S: z.coerce.number().int().positive().default(1800),
  INTERNAL_SESSION_ABSOLUTE_TTL_S: z.coerce.number().int().positive().default(28800),
  INTERNAL_SESSION_TOUCH_THROTTLE_S: z.coerce.number().int().positive().default(60),
  // [F2 internal auth] Lockout — NAMA + default numerik, BUKAN secret.
  INTERNAL_LOCKOUT_THRESHOLD: z.coerce.number().int().positive().default(5),
  INTERNAL_LOCKOUT_BASE_S: z.coerce.number().int().positive().default(900),
  INTERNAL_LOCKOUT_MAX_S: z.coerce.number().int().positive().default(86400),
  // Storage R2 PROD (bucket nathara-simrs; TANPA nilai asli di code/log)
  R2_ENDPOINT: z.string().trim().min(1),
  R2_ACCESS_KEY_ID: z.string().trim().min(1),
  R2_SECRET_ACCESS_KEY: z.string().trim().min(1),
  R2_BUCKET: z.string().trim().default("nathara-simrs"),
  R2_PUBLIC_URL: z.string().trim().optional(),
  ENCRYPTION_KEY: z.string().optional(),
  ENCRYPTION_SEARCH_KEY: z.string().optional(),
  BACKUP_ENCRYPTION_KEY: z.string().optional(),
  MAX_CONCURRENT_SESSIONS: z.coerce.number().int().positive().default(3),
  PROMETHEUS_METRICS_ENABLED: z.union([z.boolean(), z.string()]).transform((v) => String(v).toLowerCase() === "true").default(true),
  LOG_LEVEL: z.enum(["error", "warn", "info", "debug", "verbose"]).default("info")
});
export type AppEnv = z.infer<typeof envSchema>;
export function validateEnv(config: Record<string, unknown>) {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const formatted = parsed.error.issues.map((issue: { path: (string | number)[]; message: string }) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}
