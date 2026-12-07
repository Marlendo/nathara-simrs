/**
 * @file clinical-access.service.ts
 * @path apps/backend/src/modules/clinical-access/clinical-access.service.ts
 * @description [F7 / AC-3] Otorisasi klinis per route DI ATAS guard SSO kanonis.
 * Bukan guard baru: SupabaseSsoGuard tetap pintu depan (admin+SIMRS exact), lalu
 * matriks menolak 403 bila route tidak punya baris (default-deny) atau peran internal
 * tidak berwenang. Peran dibaca dari UserRole/Role yang SUDAH ADA (bukan klaim baru).
 * DITAHAN (roadmap Fase 7 DITAHAN #3): apakah peran klinis = klaim SSO atau tabel
 * internal — implementasi memakai tabel internal di balik guard, sesuai usulan SA,
 * dan prinsipal SSO admin tetap diizinkan guard (tanpa regresi F1–F6).
 * PATIENT = NON-AKTIF (portal pasien dimatikan) — selalu ditolak.
 */

import { ForbiddenException, Injectable } from "@nestjs/common";

import { PrismaService } from "../../shared/prisma/prisma.service";

import {
  CLINICAL_CONTROLLERS,
  CLINICAL_ROLE_MATRIX,
  findMatrixRow,
  isSsoAdminPrincipal,
  MATRIX_STATUS,
  PATIENT_ROLE,
  SSO_ADMIN_PRINCIPAL
} from "./clinical-role-matrix";

export type ClinicalActor = {
  sub: string;
  localUserId?: string;
  role?: string;
  scope?: string;
};

function prefixOf(key: string): string {
  return (key.split(" ")[1] ?? "").split("/").filter(Boolean)[0] ?? "";
}

@Injectable()
export class ClinicalAccessService {
  constructor(private readonly prisma: PrismaService) {}

  /** Peran internal dari UserRole/Role — TANPA menambah klaim SSO baru. */
  private async resolveRoles(actor: ClinicalActor): Promise<string[]> {
    const where = actor.localUserId
      ? { id: actor.localUserId }
      : { supabaseSub: actor.sub };
    const user = await this.prisma.user
      .findUnique({
        where,
        select: { roles: { select: { role: { select: { key: true } } } } }
      })
      .catch(() => null);
    return (user?.roles ?? []).map((entry) => entry.role.key.toUpperCase());
  }

  /** Lempar 403 bila tidak ada baris matriks (default-deny) / peran tak berwenang. */
  async authorize(actor: ClinicalActor | undefined, key: string): Promise<void> {
    const row = findMatrixRow(key);
    if (!row) {
      if (CLINICAL_CONTROLLERS.has(prefixOf(key))) {
        throw new ForbiddenException(
          `Route klinis ${key} belum memiliki baris matriks — akses ditolak (default-deny Fase 7)`
        );
      }
      return; // route di luar scope klinis Fase 7 — tidak diatur matriks
    }
    if (!actor) throw new ForbiddenException("Identitas SSO tidak ditemukan — akses ditolak");

    const roles = await this.resolveRoles(actor);
    if (roles.includes(PATIENT_ROLE)) {
      throw new ForbiddenException("Akses pasien non-aktif — gunakan layanan publik, bukan SIMRS internal");
    }
    // Pintu depan sudah divalidasi SupabaseSsoGuard: role admin + scope SIMRS exact.
    if (isSsoAdminPrincipal(actor)) return;

    const allowed = row.roles.some((role) => roles.includes(role));
    if (!allowed) {
      throw new ForbiddenException(
        `Akses ditolak — peran tidak memiliki kewenangan untuk ${key} (matriks peran klinis Fase 7)`
      );
    }
  }

  /** Dokumentasi hidup: peta kewenangan yang dipakai interceptor (transparan untuk audit). */
  getMatrix() {
    return {
      status: MATRIX_STATUS,
      canonicalGuard: "SupabaseSsoGuard: role=='admin' && scope=='SIMRS' exact (default-deny 403)",
      ssoAdminPrincipal: SSO_ADMIN_PRINCIPAL,
      patientAccess: "NON_AKTIF — PATIENT selalu ditolak",
      defaultPolicy: "DENY — route klinis tanpa baris matriks ditolak 403",
      source: "plan/sa_simrs_0006_roadmap_fase.md Fase 7 · HOSPITAL_ASSIGNABLE_ROLES (kode)",
      note: "Daftar peran/aktor final = DITAHAN pemilik dokumen (§8 celah 8); baris bersifat konservatif",
      totalRows: CLINICAL_ROLE_MATRIX.length,
      rows: CLINICAL_ROLE_MATRIX
    };
  }
}
