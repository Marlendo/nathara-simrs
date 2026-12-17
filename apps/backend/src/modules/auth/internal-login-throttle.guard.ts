/**
 * @file internal-login-throttle.guard.ts
 * @path apps/backend/src/modules/auth/internal-login-throttle.guard.ts
 * @description [F2 internal auth] Throttle KHUSUS pintu internal login:
 *   bucket IP 10/menit + bucket akun 5/menit. Terisolasi dari bucket `login`
 *   yang dipakai pintu SSO (§2.4): TIDAK menyentuh jalur SSO sama sekali.
 *   Key = SHA-256(ip / email) → TIDAK ada PII mentah di memori atau log.
 *   In-memory single-instance (risk #9 kontrak); bila multi-replica → Redis
 *   sentral (perlu approval). NOL dependency baru (node:crypto).
 * @see plan/sa_simrs_0020_f1_contract.md §2.4, §11 risk 9
 */

import { createHash } from "node:crypto";

import { CanActivate, ExecutionContext, Injectable } from "@nestjs/common";

import { authError } from "./internal-auth.errors";

type HitMap = Map<string, number[]>;

const WINDOW_MS = 60_000;
const IP_LIMIT = 10;
const ACCOUNT_LIMIT = 5;
const MAX_TRACKED_KEYS = 10_000;

function key(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function normalizedEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function checkBucket(bucket: HitMap, id: string, limit: number, now: number): void {
  const recent = (bucket.get(id) ?? []).filter((at) => now - at < WINDOW_MS);
  if (recent.length >= limit) {
    const oldest = recent[0] ?? now;
    throw authError.tooManyAttempts(Math.max(1, Math.ceil((WINDOW_MS - (now - oldest)) / 1000)));
  }
  recent.push(now);
  bucket.set(id, recent);
}

function prune(bucket: HitMap, now: number): void {
  if (bucket.size <= MAX_TRACKED_KEYS) return;
  for (const [id, hits] of bucket) {
    if (hits.every((at) => now - at >= WINDOW_MS)) bucket.delete(id);
  }
}

@Injectable()
export class InternalLoginThrottleGuard implements CanActivate {
  private readonly byIp: HitMap = new Map();
  private readonly byAccount: HitMap = new Map();

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      ip?: string;
      headers?: Record<string, string | string[] | undefined>;
      body?: { email?: unknown };
    }>();
    const forwarded = req.headers?.["x-forwarded-for"];
    const rawIp = typeof forwarded === "string" ? forwarded.split(",")[0]?.trim() ?? "" : "";
    const ip = req.ip || rawIp || "unknown";
    const email = normalizedEmail(req.body?.email);
    const now = Date.now();

    // Akun lebih ketat dicek lebih dulu; IP tetap dihitung pada setiap percobaan.
    checkBucket(this.byAccount, key(email || `no-email:${ip}`), ACCOUNT_LIMIT, now);
    checkBucket(this.byIp, key(ip), IP_LIMIT, now);
    prune(this.byAccount, now);
    prune(this.byIp, now);
    return true;
  }
}
