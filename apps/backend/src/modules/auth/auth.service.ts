/**
 * @file auth.service.ts — SATU pintu SSO (K7-K10 migrasi).
 * [migrasi SSO] Login password/bcrypt, refresh/blacklist lokal, register-patient, MFA lokal DIMATIKAN.
 * Alur: terima Supabase access_token → SupabaseSsoGuard sudah validasi → upsert users by supabase_sub
 * → kembalikan profil read-only. Refresh/revoke = ke IdP prod (login ulang).
 */
import { ForbiddenException, Injectable } from "@nestjs/common";
import { AuditAction, AuditModule, AuditStatus } from "@prisma/client";

import { PrismaService } from "../../shared/prisma/prisma.service";
import { AuditLogsService } from "../audit-logs/audit-logs.service";

import {
  SSO_NAME_FALLBACK,
  SSO_SYNTHETIC_EMAIL_SUFFIX,
  type SsoUser
} from "./supabase-sso.guard";

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogs: AuditLogsService
  ) {}

  /** Upsert mapping lokal dari klaim SSO terverifikasi guard. */
  async ssoLogin(sso: SsoUser) {
    if (sso.role !== "admin" || sso.scope !== "SIMRS") {
      await this.auditLogs.create({
        action: AuditAction.LOGIN_FAILED, module: AuditModule.AUTH, entity: "User",
        status: AuditStatus.FAILED, description: `SSO login ditolak: ${sso.sub}`,
        metadata: { sub: sso.sub, role: sso.role, scope: sso.scope }
      }).catch(() => undefined);
      throw new ForbiddenException("Akses ditolak — hubungi admin");
    }
    const email = (sso.email || "").trim().toLowerCase();
    const claimedName = (sso.name || "").trim();
    // SA-SIMRS-0017: HANYA klaim nyata yang boleh menulis `name`. Fallback
    // (prefix email / "SSO User") dipakai SAJA saat membuat baris baru — tidak
    // pernah menimpa nama baik hasil koreksi admin/backfill (anti-clobber).
    const hasRealName =
      sso.hasRealName === true && claimedName !== "" && claimedName !== SSO_NAME_FALLBACK;
    const nameUpdate = hasRealName ? { name: claimedName } : {};
    const initialName = hasRealName ? claimedName : SSO_NAME_FALLBACK;
    let user = await this.prisma.user
      .findUnique({ where: { supabaseSub: sso.sub }, select: { id: true, name: true } })
      .catch(() => null) as unknown as { id: string; name: string } | null;
    try {
      if (user) {
        user = await this.prisma.user.update({
          where: { id: user.id },
          data: { ...(email ? { email } : {}), ...nameUpdate, lastLoginAt: new Date() }
        });
      } else if (email) {
        const byEmail = await this.prisma.user.findUnique({ where: { email } }).catch(() => null);
        if (byEmail) {
          user = await this.prisma.user.update({
            where: { id: (byEmail as { id: string }).id },
            data: { supabaseSub: sso.sub, ...nameUpdate, lastLoginAt: new Date() }
          });
        } else {
          user = await this.prisma.user.create({
            data: { email, name: initialName, supabaseSub: sso.sub, status: "ACTIVE", lastLoginAt: new Date() }
          });
        }
      } else {
        // Email sintetis TETAP disimpan internal (unique + NOT NULL) — tidak
        // pernah dipakai sebagai prefix nama (prefix = sub = UUID).
        user = await this.prisma.user.create({
          data: {
            email: `${sso.sub}${SSO_SYNTHETIC_EMAIL_SUFFIX}`,
            name: initialName,
            supabaseSub: sso.sub,
            status: "ACTIVE",
            lastLoginAt: new Date()
          }
        });
      }
    } catch {
      // Fallback bila kolom supabaseSub belum termigrate: baca by email saja
      if (email) {
        const fallback = await this.prisma.user.findUnique({ where: { email } }).catch(() => null);
        if (fallback) user = fallback as unknown as { id: string; name: string };
      }
      if (!user) throw new ForbiddenException("Provisioning SSO gagal — hubungi admin");
    }
    await this.auditLogs.create({
      action: AuditAction.LOGIN, module: AuditModule.AUTH, entity: "User",
      status: AuditStatus.SUCCESS, description: `SSO login: ${email || sso.sub}`,
      metadata: { sub: sso.sub, role: sso.role, scope: sso.scope }
    }).catch(() => undefined);
    const persisted = user as { id: string; name: string; email?: string };
    return {
      user: {
        id: persisted.id,
        email: persisted.email ?? email,
        name: persisted.name,
        supabaseSub: sso.sub
      },
      message: "Login SSO berhasil"
    };
  }

  /** Profil read-only dari mapping + klaim SSO (K10). Update via IdP/admin. */
  async me(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, status: true, hospitalId: true, departmentId: true, lastLoginAt: true }
    }).catch(() => null);
    if (!user) throw new ForbiddenException("Profil tidak ditemukan — hubungi admin");
    const name = (user.name || "").trim();
    const syntheticEmail = user.email.toLowerCase().endsWith(SSO_SYNTHETIC_EMAIL_SUFFIX);
    const syntheticPrefix = syntheticEmail ? (user.email.split("@")[0] ?? "") : "";
    // SA-SIMRS-0017: "" menandai nama fallback/sintetis → FE helper memakai
    // "Pengguna SIMRS". Nama asli dikembalikan apa adanya (read-only).
    const displayName =
      !name || name === SSO_NAME_FALLBACK || (syntheticEmail && name === syntheticPrefix) ? "" : name;
    return {
      ...user,
      displayName,
      // Email sintetis disimpan internal (unique), TIDAK untuk tampilan profil.
      hasUsableEmail: !syntheticEmail,
      readOnly: true,
      updateVia: "IdP SSO / admin"
    };
  }
}
