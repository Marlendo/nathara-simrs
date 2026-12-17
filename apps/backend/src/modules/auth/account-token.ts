/**
 * @file account-token.ts
 * @path apps/backend/src/modules/auth/account-token.ts
 * @description [Batch 2 / C2-a] Helper BERSAMA penerbitan token aktivasi/reset
 *   akun internal. Dipakai AdminUsersService (F4 invite/reset) DAN UsersService
 *   (POST /v1/users). Token mentah kembar tampil SATU kali ke admin; DB hanya
 *   menyimpan SHA-256 + expiry 24 jam. Regenerasi langsung mengubah token lama
 *   menjadi terpakai (`usedAt`) di transaksi yang sama dengan token baru.
 *   TIDAK ada password default, TIDAK ada email/SMTP, TIDAK ada nilai token
 *   yang ditulis ke log.
 * @see plan/sa_simrs_0021_batch2.md §3 (C2-a, C2-b, C2-c)
 */

import {
  issueAuthToken,
  type AuthTokenKind,
  type IssuedAuthToken
} from "./internal-auth-token.util";

/**
 * Bentuk minimal delegate Prisma — kompatibel dengan `prisma.userAuthToken`
 * maupun `tx.userAuthToken` di dalam `$transaction`.
 */
export type AuthTokenDelegate = {
  create(args: {
    data: {
      userId: string;
      kind: string;
      tokenHash: string;
      expiresAt: Date;
      createdBy: string | null;
    };
  }): Promise<unknown>;
  updateMany(args: {
    where: { userId: string; kind: string | { in: string[] }; usedAt: null };
    data: { usedAt: Date };
  }): Promise<{ count: number }>;
};

/** Payload sekali tampil — FE tidak boleh menyimpannya ke storage/console. */
export type AccountTokenOnce = {
  token: string;
  link: string;
  expiresAt: string;
};

export function issueAccountToken(appUrl: string, kind: AuthTokenKind, now?: Date): IssuedAuthToken {
  return issueAuthToken(appUrl, kind, now);
}

export async function persistAccountToken(
  delegate: AuthTokenDelegate,
  userId: string,
  kind: AuthTokenKind,
  issued: IssuedAuthToken,
  createdBy: string | null
): Promise<void> {
  await delegate.create({
    data: {
      userId,
      kind,
      tokenHash: issued.tokenHash,
      expiresAt: issued.expiresAt,
      createdBy
    }
  });
}

/**
 * Regenerasi = semua token terbuka milik user (jenis yang diizinkan) langsung
 * tidak terpakai. Dipanggil SEBELUM token baru dibuat, di transaksi yang sama.
 */
export async function invalidateOpenAccountTokens(
  delegate: AuthTokenDelegate,
  userId: string,
  kinds: readonly AuthTokenKind[],
  now: Date
): Promise<number> {
  const result = await delegate.updateMany({
    where: { userId, kind: { in: [...kinds] }, usedAt: null },
    data: { usedAt: now }
  });
  return result.count;
}

export function accountTokenOnce(issued: IssuedAuthToken): AccountTokenOnce {
  return {
    token: issued.token,
    link: issued.link,
    expiresAt: issued.expiresAt.toISOString()
  };
}
