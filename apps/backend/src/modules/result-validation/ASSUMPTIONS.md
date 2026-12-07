# Fase 4 — Validasi Hasil: asumsi implementasi & yang masih DITAHAN

Status: roadmap Fase 4 (`plan/sa_simrs_0006_roadmap_fase.md`) + `plan/pm_simrs_0009_master_workflow.md` tahap 8 (Input • Validasi • Tersedia). Eksekusi dengan APPROVAL FULL ACC + FULL OTONOM 2026-12-07. Implementasi ini tidak mengarang requirement klinis baru.

## Diambil langsung dari SSOT (bukan asumsi baru)

- Lab: `LabResultStatus PENDING/VERIFIED/APPROVED` sudah ada di schema tetapi 0 pemakai; kini ditulis endpoint + `AuditAction.LAB_RESULT_VERIFY` (F4 IN-1 / AC-1).
- Radio: `RadiologyResult` diberi field `status` dengan rantai sama; **reuse enum `LabResultStatus`** — diizinkan eksplisit F4 IN-2 ("nama final ikut putusan; teknis boleh reuse enum Lab").
- Rantai berurutan PENDING→Verified→Approved; transisi lompat/mundur ditolak 400 (tahap 8 "3 status berurutan" [SUMBER]).
- Aturan baca: yang "tersedia" untuk RME/kasir/laporan = **hanya APPROVED** (default F4 IN-3); PENDING tidak bocor lewat kontrak baca `/v1/results/available` (AC-3, uji negatif).
- Audit aktor: `actorSub` dari JWT SSO kanonis + `localUserId` bila dipetakan; ditulis ke `AuditLog.actorId`/metadata dan `verifiedById` hasil (F4 "siapa validasi (aktor audit)").
- Endpoint baru memakai `SupabaseSsoGuard` kanonis saja — persis pola F3 `/v1/orders`. Non-`admin+SIMRS` ditolak 403 oleh guard (AC-4). NOL perubahan auth/guard/sesi, NOL permission baru, NOL login lokal, NOL seed demo.

## Keputusan teknis interim (bukan requirement klinis)

1. **Matriks validator sementara paling ketat** (AC-4, "diputus PM tanpa mengarang role klinis"): satu-satunya kewenangan yang sudah ada dan final = guard SSO `role=='admin' && scope=='SIMRS'`. Tidak ada peran klinis baru, tidak ada tabel RBAC baru. Matriks per profesi tetap DITAHAN ke Fase 7.
2. **Aktor audit** = identitas SSO yang terverifikasi. `verifiedById` mengisi `localUserId` bila ada, else `sub`; `AuditLog.metadata.actorSub` selalu tercatat. Ini pencatatan identitas, BUKAN penentuan siapa yang berhak secara klinis.
3. **Verifikasi radio memakai `AuditAction.RADIOLOGY_RESULT_VERIFY` baru** (aditif, tidak memakai `LAB_RESULT_VERIFY` agar jejak per modul tetap jelas). Enum ditambah via migrasi baru; migrasi applied TIDAK diedit.
4. **Worklist `/v1/results/worklist`** = daftar operasional untuk input/validasi (menampilkan PENDING secara sah sebagai status kerja, bukan sebagai "tersedia"). Kontrak "tersedia" HANYA `/v1/results/available`.
5. `verifiedAt`/`verifiedById` ditimpa pada setiap transisi; riwayat lengkap ada di `AuditLog` (bukan kolom historis baru).

## Masih DITAHAN — jangan diisi di fase ini

- Siapa validator final per profesi (dokter pemeriksa / spesialis / analis) — pemilik dokumen, Fase 7 (§8 celah 8).
- Apakah VERIFIED cukup untuk "tersedia" atau harus APPROVED — putusan final pemilik; default implementasi mengikuti F4 IN-3 = APPROVED.
- Apakah hasil parsial/batal (CANCELLED) masuk rantai — tidak diimplementasikan; enum hasil tidak diubah.
- Notifikasi, tanda tangan digital, PACS (Fase 8).

## Bukti guardrail

- NOL file auth/guard/sesi yang diubah: `apps/backend/src/modules/auth/**`, `apps/backend/src/common/auth/**`, `apps/frontend/src/middleware.ts` tidak masuk diff fase ini.
- NOL data prod diubah: migrasi ADD COLUMN + ADD VALUE + CREATE INDEX, tabel hasil kosong saat check-dulu (2026-12-07).
- NOL dep baru: `package.json`/`bun.lock` tidak berubah.
