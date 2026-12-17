/**
 * @file rbac-seed.ts
 * @path packages/db/prisma/rbac-seed.ts
 * @description [F4] Seed RBAC NON-DEMO (idempotent): role + permission + matriks
 *   RolePermission dari referensi ROLE_SEEDS lama. TANPA user demo, TANPA password,
 *   TANPA `SEED_DEFAULT_PASSWORD`, TANPA data pasien/klinis.
 *
 *   DEFAULT = DRY-RUN (cetak matriks untuk review, NOL tulis DB).
 *   Penulisan HANYA dengan `bun run rbac:seed -- --apply` setelah approval human.
 *
 * @see plan/sa_simrs_0020_f1_contract.md §5 (Seed RBAC F4)
 * @see plan/sa_simrs_0019_internal_auth.md §1.3 (ROLE_SEEDS sebagai referensi)
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { PrismaClient } from "@prisma/client";

/** Referensi katalog permission — disalin dari seed.demo.DISABLED.ts (tanpa user). */
/** [SA-SIMRS-0024] Reserved TIDAK pernah masuk HospitalRole (case-insensitive). */
const RESERVED_ROLE_KEYS = new Set(["SYSTEM_ADMIN", "ADMIN"]);

const PERMISSION_KEYS = [
  "users.read", "users.write", "users.delete", "users.manage-roles", "users.force-logout",
  "roles.read", "roles.write", "permissions.read",
  "hospitals.read", "hospitals.write",
  "departments.read", "departments.write",
  "patients.read", "patients.write", "patients.delete", "patients.export",
  "doctors.read", "doctors.write",
  "appointments.read", "appointments.write", "appointments.cancel",
  "queues.read", "queues.write", "visits.read", "visits.write", "visits.manage-queue",
  "medical-records.read", "medical-records.write", "medical-records.finalize", "medical-records.read-restricted",
  "pharmacy.read", "pharmacy.write", "pharmacy.dispense", "pharmacy.inventory",
  "medicines.read", "medicines.write",
  "laboratory.read", "laboratory.write", "laboratory.verify",
  "radiology.read", "radiology.write", "radiology.verify",
  "billing.read", "billing.write", "billing.approve", "billing.export",
  "files.read", "files.write",
  "reports.read", "reports.export",
  "audit.read", "audit.export",
  "system-logs.read", "system-logs.export",
  "backup.create", "backup.restore", "backup.delete", "backup.download", "backup.schedule",
  "system.config", "system.maintenance", "system.key-rotation"
] as const;

export const ROLE_SEEDS: ReadonlyArray<{
  key: string;
  name: string;
  description: string;
  permissions: readonly string[];
}> = [
  {
    key: "SYSTEM_ADMIN",
    name: "Admin Sistem",
    description: "Super admin teknis seluruh sistem (cadangan principal SSO)",
    permissions: [...PERMISSION_KEYS]
  },
  {
    key: "HOSPITAL_ADMIN",
    name: "Admin Rumah Sakit",
    description: "Manajer operasional RS (akun internal, tenant hospitalId)",
    permissions: [
      "users.read", "users.write", "departments.read", "departments.write",
      "patients.read", "patients.write", "doctors.read", "doctors.write",
      "appointments.read", "appointments.write", "queues.read", "queues.write",
      "visits.read", "billing.read", "billing.write", "billing.export",
      "medicines.read", "laboratory.read", "radiology.read", "pharmacy.read",
      "reports.read", "reports.export", "audit.read", "audit.export",
      "hospitals.read", "files.read", "files.write"
    ]
  },
  {
    key: "DOCTOR",
    name: "Dokter",
    description: "Tenaga medis",
    permissions: [
      "patients.read", "doctors.read", "appointments.read", "appointments.write",
      "queues.read", "visits.read", "visits.write",
      "medical-records.read", "medical-records.write", "medical-records.finalize",
      "pharmacy.read", "medicines.read",
      "laboratory.read", "laboratory.write", "radiology.read", "radiology.write",
      "files.read", "files.write"
    ]
  },
  {
    key: "NURSE",
    name: "Perawat",
    description: "Tenaga keperawatan",
    permissions: [
      "patients.read", "queues.read", "visits.read", "visits.write",
      "medical-records.read", "medical-records.write", "appointments.read"
    ]
  },
  {
    key: "CASHIER",
    name: "Kasir",
    description: "Pemroses pembayaran",
    permissions: ["patients.read", "billing.read", "billing.write", "billing.approve", "reports.read"]
  },
  {
    key: "PHARMACIST",
    name: "Apoteker",
    description: "Pengelola farmasi",
    permissions: [
      "patients.read", "pharmacy.read", "pharmacy.write", "pharmacy.dispense",
      "pharmacy.inventory", "medicines.read", "medicines.write"
    ]
  },
  {
    key: "RADIOLOGIST",
    name: "Radiologis",
    description: "Spesialis radiologi",
    permissions: ["patients.read", "radiology.read", "radiology.write", "radiology.verify", "files.read", "files.write"]
  },
  {
    key: "LAB_ANALYST",
    name: "Analis Lab",
    description: "Analis laboratorium",
    permissions: ["patients.read", "laboratory.read", "laboratory.write", "laboratory.verify", "files.read", "files.write"]
  },
  {
    key: "RECEPTIONIST",
    name: "Resepsionis",
    description: "Front desk dan registrasi",
    permissions: [
      "patients.read", "patients.write", "doctors.read",
      "appointments.read", "appointments.write", "queues.read", "queues.write",
      "visits.read", "billing.read", "files.read"
    ]
  },
  {
    key: "PATIENT",
    name: "Pasien",
    description: "Portal pasien (default NON-AKTIF — tidak diaktifkan F4)",
    permissions: [
      "appointments.read", "appointments.write", "visits.read", "billing.read",
      "medical-records.read", "doctors.read", "laboratory.read"
    ]
  }
];

/** Baca .env HANYA untuk koneksi; nilai tidak pernah dicetak. */
function databaseUrlFromEnvFile(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  try {
    const text = readFileSync(resolve(process.cwd(), ".env"), "utf8");
    for (const line of text.split(/\r?\n/)) {
      const match = /^\s*DATABASE_URL\s*=\s*(.*)\s*$/.exec(line);
      if (!match) continue;
      return match[1]?.trim().replace(/^["']|["']$/g, "") || undefined;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

function printMatrix(): void {
  console.log("[rbac:seed] Matriks role → permission (referensi ROLE_SEEDS, NON-DEMO)");
  for (const role of ROLE_SEEDS) {
    console.log(`  ${role.key.padEnd(16)} ${String(role.permissions.length).padStart(2)} izin  ${role.permissions.join(", ")}`);
  }
  const unknowns = ROLE_SEEDS.flatMap((role) => role.permissions.filter((key) => !(PERMISSION_KEYS as readonly string[]).includes(key)));
  console.log(`[rbac:seed] Ringkasan: ${ROLE_SEEDS.length} role, ${PERMISSION_KEYS.length} permission, ${unknowns.length} kunci di luar katalog`);
  console.log("[rbac:seed] TIDAK ada user/password/demo yang dibuat; portal pasien tetap NON-AKTIF.");
}

async function apply(): Promise<void> {
  const url = databaseUrlFromEnvFile();
  if (!url) throw new Error("DATABASE_URL tidak tersedia — set via env atau file .env (nilai tidak dicetak)");
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  try {
    await prisma.$transaction(async (tx) => {
      const permissionIds: Record<string, string> = {};
      for (const key of PERMISSION_KEYS) {
        const [module, action] = key.split(".");
        const row = await tx.permission.upsert({
          where: { key },
          update: { name: key, module, action },
          create: { key, name: key, module, action, description: key }
        });
        permissionIds[key] = row.id;
      }

      for (const seed of ROLE_SEEDS) {
        const role = await tx.role.upsert({
          where: { key: seed.key },
          update: { name: seed.name, description: seed.description, isSystem: true },
          create: { key: seed.key, name: seed.name, description: seed.description, isSystem: true }
        });
        // Idempotent: matriks ditetapkan ulang persis (default deny untuk yang tak tercantum).
        await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
        const grants = seed.permissions
          .map((key) => permissionIds[key])
          .filter((id): id is string => Boolean(id))
          .map((permissionId) => ({ roleId: role.id, permissionId }));
        if (grants.length) await tx.rolePermission.createMany({ data: grants, skipDuplicates: true });
      }

      // [SA-SIMRS-0024] Fan-out ketersediaan peran (aditif + idempotent).
      // Hanya menambah baris yang belum ada; TIDAK menghidupkan ulang enabled=false.
      const hospitals = await tx.hospital.findMany({ select: { id: true } });
      const nonReservedSeeds = ROLE_SEEDS.filter(
        (seed) => !RESERVED_ROLE_KEYS.has(seed.key.toUpperCase())
      );
      const provisioned = nonReservedSeeds.length
        ? await tx.role.findMany({
            where: { key: { in: nonReservedSeeds.map((seed) => seed.key) } },
            select: { id: true }
          })
        : [];
      if (hospitals.length && provisioned.length) {
        await tx.hospitalRole.createMany({
          data: hospitals.flatMap((hospital) =>
            provisioned.map((role) => ({ hospitalId: hospital.id, roleId: role.id, createdBy: null }))
          ),
          skipDuplicates: true
        });
      }
    });
    console.log("[rbac:seed] APPLY selesai — role/permission/matriks tersinkron (idempotent).");
  } finally {
    await prisma.$disconnect();
  }
}

async function main(): Promise<void> {
  const applyFlag = process.argv.includes("--apply");
  printMatrix();
  if (!applyFlag) {
    console.log("[rbac:seed] MODE = DRY-RUN (default). Tidak ada satu pun tulisan ke DB.");
    console.log("[rbac:seed] Untuk menulis butuh approval human + flag eksplisit: bun run rbac:seed -- --apply");
    return;
  }
  console.log("[rbac:seed] MODE = APPLY — menulis RBAC master (tanpa user demo).");
  await apply();
}

main().catch((error: unknown) => {
  console.error(`[rbac:seed] gagal: ${error instanceof Error ? error.message : "unknown"}`);
  process.exitCode = 1;
});
