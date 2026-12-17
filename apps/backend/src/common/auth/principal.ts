/**
 * @file principal.ts
 * @path apps/backend/src/common/auth/principal.ts
 * @description [F1 internal auth] Kontrak Principal — SATU request = tepat SATU principal.
 *   Pintu SSO memproduksi ADMIN_SSO; pintu internal memproduksi INTERNAL_STAFF /
 *   INTERNAL_PATIENT. Keduanya TIDAK pernah bercampur (I1-I9, kontrak SA-SIMRS-0020 §1).
 *   F1: MFA DEFERRED (D5) — TIDAK ada field MFA di principal.
 * @see plan/sa_simrs_0020_f1_contract.md §1
 */

export const PRINCIPAL_KINDS = ["ADMIN_SSO", "INTERNAL_STAFF", "INTERNAL_PATIENT"] as const;
export type PrincipalKind = (typeof PRINCIPAL_KINDS)[number];

/** Penanda SSO HANYA untuk ADMIN_SSO (exact-match admin+SIMRS oleh guard kanonis). */
export type SsoPrincipalData = { sub: string; role: "admin"; scope: "SIMRS" };

/** Bentuk kontrak penuh. `sso` null untuk principal internal. */
export interface Principal {
  kind: PrincipalKind;
  /** User.id lokal (cuid) — identitas tunggal, FK AuditLog.actorId (I4). */
  userId: string;
  email: string;
  name: string;
  /** WAJIB non-null untuk INTERNAL_STAFF; dari DB, BUKAN body/query/header (I4/I8). */
  hospitalId: string | null;
  departmentId: string | null;
  /** Role.key lokal, dedupe + terurut. */
  roles: string[];
  /** Permission.key lokal, dedupe + terurut. ADMIN_SSO = ["*"] PENANDA. */
  permissions: string[];
  /** UserSession.id untuk INTERNAL_*; null untuk ADMIN_SSO. */
  sessionId: string | null;
  sso: SsoPrincipalData | null;
}

/**
 * Principal internal SENGAJA menghilangkan field namespace SSO (`sso`) — I2/R6.
 * Tidak ada `role`/`scope` pada objek, walau Role.key lokal bernama admin.
 */
export type InternalPrincipal = Omit<Principal, "sso" | "sessionId"> & {
  kind: "INTERNAL_STAFF" | "INTERNAL_PATIENT";
  sessionId: string;
};

export type SsoPrincipal = Principal & {
  kind: "ADMIN_SSO";
  sso: SsoPrincipalData;
  sessionId: null;
};

/** Alias lokal untuk AuditLoggingInterceptor: actorId = User.id (bukan sub). */
export type InternalRequestUser = InternalPrincipal & {
  localUserId: string;
  /** Status akun selalu ACTIVE setelah loader lolos (I5: tanpa hash/token/PHI). */
  status: string;
};

export function isAdminSsoPrincipal(value: unknown): value is SsoPrincipal {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<Principal>;
  return p.kind === "ADMIN_SSO" && !!p.sso && p.sso.role === "admin" && p.sso.scope === "SIMRS";
}

export function isInternalPrincipal(value: unknown): value is InternalPrincipal {
  if (!value || typeof value !== "object") return false;
  const p = value as Partial<Principal>;
  return (p.kind === "INTERNAL_STAFF" || p.kind === "INTERNAL_PATIENT") && typeof p.sessionId === "string";
}

/**
 * Reserved role untuk pintu internal (defense in depth).
 * `normalizeRoleKey()` case-insensitive → menutup alias legacy lowercase "admin".
 */
export const RESERVED_INTERNAL_ROLE_KEYS = new Set(["SYSTEM_ADMIN", "ADMIN"]);

/**
 * Penanda internal untuk I7 (§1.1): akun tanpa supabaseSub yang ingin di-claim SSO
 * DITOLAK bila punya passwordHash, UserSession, atau Role.key di luar reserved SSO.
 */
export const RESERVED_SSO_ROLE_KEYS = new Set(["SYSTEM_ADMIN", "ADMIN"]);
