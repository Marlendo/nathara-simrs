/**
 * @file seed.minimal.DISABLED.ts
 * @path packages/db/prisma/archive/seed.minimal.DISABLED.ts
 * @description TEMPLATE seed minimal Hospital + admin awal — DILARANG dijalankan apa adanya.
 *  Status: NAMA_RS TERISI dari SSOT pm_simrs_0008 ("Rumah Sakit Nathara Simulasi",
 *  RS_CODE usulan DEV "RSNS-SIMULASI"); MASIH MENUNGGU DATA HUMAN: ADMIN_SUB + ADMIN_EMAIL
 *  (+ kontak RS: address/phone/email + ADMIN_NAME bila beda dari default).
 *  Tanpa password — seed demo (@simrs.local + SEED_DEFAULT_PASSWORD/bcrypt) DILARANG (K11 migrasi SSO).
 *  File ini .DISABLED agar TIDAK dieksekusi oleh `prisma db seed` / build. JANGAN rename ke .ts
 *  sebelum placeholder __ADMIN_SUB__/__ADMIN_EMAIL__ (+ kontak RS) diganti nilai human
 *  via file VPS (JANGAN via chat). NAMA_RS/RS_CODE sudah terisi dari SSOT pm_simrs_0008.
 *
 * CARA JALAN EKSPILISIT (menunggu data human — JANGAN dijalankan sebelum G-E hijau):
 *  1. HUMAN berikan via file VPS (bukan chat): NAMA_RS prod + ADMIN_SUB (supabase sub UUID)
 *     + ADMIN_EMAIL prod. Contoh kunci file: ~/staging/docker/.env atau file khusus simrs-seed.env
 *     (chmod 600, tanpa nilai di log/chat).
 *  2. DEV: copy file ini ke lokasi sekali-pakai di luar repo, mis:
 *       cp packages/db/prisma/archive/seed.minimal.DISABLED.ts /tmp/simrs-seed-minimal.ts
 *     NAMA_RS + RS_CODE SUDAH terisi (SSOT pm_simrs_0008); ganti placeholder tersisa:
 *       __RS_ADDRESS__ -> alamat RS (wajib schema; minta human)
 *       __RS_PHONE__   -> telepon RS (wajib schema; minta human)
 *       __RS_EMAIL__   -> email RS (wajib schema; minta human)
 *       __ADMIN_SUB__  -> supabase_sub admin awal (UUID dari Supabase prod)
 *       __ADMIN_EMAIL__-> email admin awal (milik institusi, bukan @simrs.local demo)
 *       __ADMIN_NAME__ -> nama admin awal (default: "Administrator SIMRS")
 *  3. Jalankan sekali-pakai dengan DATABASE_URL sentral (cluster staging-postgres-18,
 *     DB simrs / USER simrs_app via ~/staging/docker/.env — JANGAN hardcode):
 *       cd /home/marlendo/nathara/nathara-simrs/packages/db
 *       DATABASE_URL="<dari file VPS>" bun x prisma db execute --schema prisma/schema.prisma \
 *         --stdin < /tmp/simrs-seed-minimal.sql
 *     ATAU via prisma-client sekali-pakai:
 *       DATABASE_URL="<dari file VPS>" bun /tmp/simrs-seed-minimal.ts
 *  4. Verifikasi: SELECT code,name FROM "Hospital"; SELECT email,"supabaseSub" FROM "User"
 *     WHERE email='<ADMIN_EMAIL>'; pastikan 1 row tiap tabel, passwordHash IS NULL.
 *  5. Hapus file sekali-pakai /tmp/simrs-seed-minimal.* setelah sukses. JANGAN commit nilai
 *     human ke repo. Seed demo DILARANG dijalankan.
 *
 * KONTRAK SKEMA (packages/db/prisma/schema.prisma):
 *  - Hospital: code UNIQUE wajib, name/address/phone/email wajib.
 *  - User: email UNIQUE wajib, supabaseSub UNIQUE (nullable tahap-1, diisi di sini),
 *    passwordHash DIBIARKAN NULL (login lokal mati total), hospitalId -> Hospital.
 *  - Role/permission: gunakan Role SYSTEM_ADMIN/HOSPITAL_ADMIN yang SUDAH ada bila tersedia;
 *    template ini TIDAK membuat role baru (hindari duplikasi seed demo).
 *
 * @see plan/pm_simrs_0004_gap_to_live.md §2 G-E (Hospital 0 row)
 * @see plan/sec_simrs_0002_gapfix.md §L4 + §M3 (kontrak klaim menunggu PM Production)
 */

// ── PLACEHOLDER (ganti sebelum jalan; JANGAN commit nilai asli) ──
const NAMA_RS = "Rumah Sakit Nathara Simulasi"; // SSOT pm_simrs_0008 (2026-12-01)
const RS_CODE = "RSNS-SIMULASI"; // usulan DEV — kunci stabil; human boleh ganti SEKALI sebelum jalan pertama
const RS_ADDRESS = "__RS_ADDRESS__"; // alamat RS prod (wajib schema; minta human)
const RS_PHONE = "__RS_PHONE__"; // telepon RS prod (wajib schema; minta human)
const RS_EMAIL = "__RS_EMAIL__"; // email RS prod (wajib schema; minta human)
const ADMIN_SUB = "__ADMIN_SUB__"; // supabase_sub UUID admin awal (dari Supabase prod)
const ADMIN_EMAIL = "__ADMIN_EMAIL__"; // email admin awal (bukan @simrs.local)
const ADMIN_NAME = "__ADMIN_NAME__"; // nama admin awal (minta human; default: "Administrator SIMRS")

// ── TEMPLATE PRISMA (sekali-pakai; JANGAN dijalankan dari path .DISABLED ini) ──
/*
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  if ([NAMA_RS, RS_CODE, ADMIN_SUB, ADMIN_EMAIL].some((v) => v.startsWith("__"))) {
    throw new Error("[seed-minimal] PLACEHOLDER belum diganti data human (G-E). STOP.");
  }

  const hospital = await prisma.hospital.upsert({
    where: { code: RS_CODE },
    update: { name: NAMA_RS },
    create: {
      code: RS_CODE,
      name: NAMA_RS,
      address: RS_ADDRESS,
      phone: RS_PHONE,
      email: RS_EMAIL,
      status: "ACTIVE",
    },
  });

  // Role: pakai yang sudah ada (dibuat seed awal/migrasi). Gagal tegas bila belum ada —
  // DEV dilarang mengarang role baru di luar kontrak (eskalasi ke PM bila kosong).
  const role =
    (await prisma.role.findUnique({ where: { key: "HOSPITAL_ADMIN" } })) ??
    (await prisma.role.findUnique({ where: { key: "SYSTEM_ADMIN" } }));
  if (!role) throw new Error("[seed-minimal] Role HOSPITAL_ADMIN/SYSTEM_ADMIN belum ada. STOP + eskalasi PM.");

  const admin = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL },
    update: { supabaseSub: ADMIN_SUB, name: ADMIN_NAME, hospitalId: hospital.id, status: "ACTIVE" },
    create: {
      email: ADMIN_EMAIL,
      name: ADMIN_NAME,
      supabaseSub: ADMIN_SUB,
      passwordHash: null, // TANPA password — login lokal mati total (SSO satu-satunya jalan)
      status: "ACTIVE",
      hospitalId: hospital.id,
    },
  });

  await prisma.userRole.upsert({
    where: { userId_roleId: { userId: admin.id, roleId: role.id } },
    update: {},
    create: { userId: admin.id, roleId: role.id },
  });

  console.log(`[seed-minimal] OK hospital=${hospital.code} admin=${admin.email} role=${role.key}`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
*/

// ── ALTERNATIF SQL (bila prisma-client tak tersedia di host eksekusi) ──
/*
-- TEMPLATE SQL — NAMA_RS/RS_CODE sudah terisi; ganti placeholder __RS_ADDRESS__/__RS_PHONE__/
-- __RS_EMAIL__/__ADMIN_SUB__/__ADMIN_EMAIL__/__ADMIN_NAME__ sebelum jalan; JANGAN jalankan apa adanya.
-- Prasyarat: Role HOSPITAL_ADMIN/SYSTEM_ADMIN sudah ada (cek dulu).
-- Eksekusi: psql "$DATABASE_URL" -f /tmp/simrs-seed-minimal.sql
-- (DATABASE_URL dari file VPS sentral; JANGAN hardcode/tampilkan nilai.)

INSERT INTO "Hospital" (id, code, name, address, phone, email, status, "createdAt", "updatedAt")
VALUES (gen_random_uuid()::text, 'RSNS-SIMULASI', 'Rumah Sakit Nathara Simulasi', '__RS_ADDRESS__', '__RS_PHONE__', '__RS_EMAIL__', 'ACTIVE', NOW(), NOW())
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, "updatedAt" = NOW();

-- Admin awal TANPA password (passwordHash NULL), supabaseSub dari human:
--   1) pastikan "Role" key HOSPITAL_ADMIN/SYSTEM_ADMIN ada, catat id-nya sebagai __ROLE_ID__;
--   2) ganti __ADMIN_SUB__/__ADMIN_EMAIL__/__ADMIN_NAME__ lalu jalankan:
INSERT INTO "User" (id, email, name, "supabaseSub", "passwordHash", status, "hospitalId", "createdAt", "updatedAt")
SELECT gen_random_uuid()::text, '__ADMIN_EMAIL__', '__ADMIN_NAME__', '__ADMIN_SUB__', NULL, 'ACTIVE', h.id, NOW(), NOW()
FROM "Hospital" h WHERE h.code = 'RSNS-SIMULASI'
ON CONFLICT (email) DO UPDATE SET "supabaseSub" = EXCLUDED."supabaseSub", "updatedAt" = NOW();

INSERT INTO "UserRole" ("userId", "roleId", "assignedAt")
SELECT u.id, r.id, NOW() FROM "User" u, "Role" r
WHERE u.email = '__ADMIN_EMAIL__' AND r.key IN ('HOSPITAL_ADMIN','SYSTEM_ADMIN')
ON CONFLICT DO NOTHING;
*/

throw new Error("[seed-minimal] FILE DISABLED — JANGAN dijalankan. NAMA_RS/RS_CODE sudah terisi; masih tunggu data human (ADMIN_SUB + ADMIN_EMAIL + kontak RS).");
