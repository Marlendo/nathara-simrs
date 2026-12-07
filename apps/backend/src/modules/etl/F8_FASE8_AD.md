# F8 — AD: ETL/Data Mart + Analitik Keputusan + PACS (Nathara SIMRS)

> Status: **Fase terakhir workflow** (`plan/sa_simrs_0006_roadmap_fase.md` Fase 8;
> `plan/pm_simrs_0009_master_workflow.md` tahap 11–14 / M13–M16). APPROVAL: FULL ACC + FULL OTONOM.
> F1–F7 live — TIDAK disentuh kecuali dependensi. NOL perubahan auth/SSO/guard/sesi/matriks peran.
> NOL dependency baru, NOL seed demo, NOL deploy, NOL backfill diam-diam.

## 1. Keputusan arsitektur (turunan SSOT)

| Subjek | Keputusan | Alasan / label |
|---|---|---|
| Pemisahan operasional vs analitik | Tabel BARU `MartEtlRun` + `MartDailyFact`. ETL = satu-satunya penulis; dashboard = pembaca mart saja. | [TURUNAN] tahap 11→12→13; AC-2 |
| Sumber → tujuan | Baca (SELECT saja): `Hospital, Visit, ClinicalOrder, LaboratoryResult, RadiologyResult, SupportExamOrder, BillingInvoice`. Tulis: fakta agregat harian per RS per `businessDate`. | [ASUMSI teknis] daftar tabel sumber — spec ETL pemilik NOL (§8 celah 14) |
| Jalur keuangan | Hanya `BillingInvoice` (jalur invoice AKTIF F6). `Billing/Payment/BillingItemV2` DIARSIPKAN F6 (0 baris + trigger freeze) — TIDAK dipakai sebagai sumber angka. | F6 `LEGACY_ARCHIVED.md` — agregasi jujur, bukan nol karangan |
| Dimensi waktu | Satu hari kalender penuh H-1 (Asia/Jakarta, UTC+7 tetap), `visitDate` sebagai dimensi tunggal kunjungan. | [ASUMSI teknis] jadwal/jendela belum ditetapkan pemilik |
| Jadwal batch | `0 0 2 * * *` Asia/Jakarta = **02:00 WIB tiap hari**, `@Cron(..., waitForCompletion: true)`. | [ASUMSI teknis] angka final DITAHAN pemilik |
| Idempotensi | `runKey = <YYYY-MM-DD>:<trigger>` unik; fakta unik per `(hospitalId, businessDate, groupCode, metricCode, dimension)`. Retry menimpa baris SAMA. `dimension` NOT NULL DEFAULT `ALL` (NULL ganda di unique PG tidak idempoten). | AC-1 |
| Validasi | Sebelum tulis: fakta > 0, nilai finit & ≥ 0, hospitalId/metrik/satuan/dimensi tidak kosong. Satu temuan = seluruh batch dibatalkan. | AC-1 — bukan data setengah |
| Catatan run | `sources`, `sourceRows`, `failedRows`, `writtenRows`, `durationMs`, `status`, `errorCode`, `trigger`, `actorSub`, jendela waktu, `attempt`. `GET /v1/etl/runs`. | AC-1 |
| Alert | `Logger.warn("etl-alert label=etl-run-failed ...")` + `AuditLog` OTHER. TANPA nilai data/secret di log. Notifikasi eksternal (email/chat) = DITAHAN (butuh keputusan pemilik). | AC-1 |
| Retry | Otomatis pada jadwal berikutnya (idempoten) atau `POST /v1/etl/run` untuk H-1 yang sama. Backfill historis DILARANG tanpa persetujuan + backup + jendela henti. | AC-1 + OUT roadmap |
| Dashboard | Empat kelompok PELAYANAN • KEUANGAN • MUTU • ANALITIK. `GET /v1/analytics/dashboard?date=YYYY-MM-DD` (opsional). Mart kosong/gagal → **503 eksplisit**, TANPA fallback operasional. | AC-2 |
| Indikator | Tidak ada angka indikator karangan. Definisi aktif F7 ditampilkan sebagai **definisi** (tanpa nilai/ambang). Indikator final Monitoring Kinerja/Evaluasi/Strategi DITAHAN pemilik. | AC-3, §8 celah 15 |
| PACS | `GET /v1/analytics/pacs-status` → `status: DITAHAN`, `integrated: false`, DICOM/modality/viewer/vendor = `DITAHAN_PEMILIK`. TIDAK ada parser DICOM/viewer/vendor. FileObject/R2 generik tetap, **bukan PACS**. | AC-4, §8 celah 11 |
| Guard | Semua endpoint baru `@UseGuards(SupabaseSsoGuard)` kanonis. Tidak ada route/login/peran/sesi baru. | AC-5 |

## 2. Bukti AC-2 (mart diputus → error eksplisit)

`AnalyticsService` tidak mengandung query ke `visit`, `billingInvoice`, `clinicalOrder`, dll.
Satu-satunya pembacaan di luar mart ialah registri **definisi** indikator `QualityIndicator`
(baris kecil F7, tanpa nilai) — bukan agregasi operasional. Bila `MartEtlRun` sukses belum ada,
atau tabel mart hilang (Prisma `P2021/P2022`), endpoint mengembalikan 503 dengan pesan
`Data mart belum tersedia ... TIDAK membaca data operasional`. Tidak ada `try/catch` yang
jatuh ke query operasional.

## 3. Endpoint baru (semua SupabaseSsoGuard)

| Method | Route | Fungsi |
|---|---|---|
| GET | `/v1/etl/status` | Jadwal + run terakhir |
| GET | `/v1/etl/runs?limit=20` | Riwayat run (maks. 100) |
| POST | `/v1/etl/run` | Retry idempoten H-1 |
| GET | `/v1/analytics/dashboard?date=YYYY-MM-DD` | 4 kelompok dari mart |
| GET | `/v1/analytics/decision?date=YYYY-MM-DD` | Monitoring/Evaluasi/Strategi + agregat pendukung |
| GET | `/v1/analytics/pacs-status` | Status PACS eksplisit |

Frontend: `/hospital-admin/analytics` dan `/hospital-admin/etl` (sidebar admin RS).
Keduanya menampilkan error eksplisit saat mart belum tersedia — TANPA data cadangan operasional.

## 4. Migrasi & rollback

- Migrasi aditif: `20261207190000_f8_etl_data_mart` — `CREATE TABLE IF NOT EXISTS`, index, FK baru.
  NOL `ALTER` tabel lama, NOL `UPDATE/DELETE`, NOL seed, NOL edit migrasi applied.
- Check-dulu WAJIB: `staging-postgres-18` Up + `pg_isready` OK + DB `simrs` / role `simrs_app` ADA
  + baris teratas `_prisma_migrations` = `20261207180000_f7_m9_mutu_matriks_peran`.
- Rollback MANUAL (butuh approval + backup + jendela henti): `DROP TABLE IF EXISTS "MartDailyFact",
  "MartEtlRun";` lalu hapus baris migrasi ini dari `_prisma_migrations`. TIDAK dieksekusi di fase ini.

## 5. [ASUMSI] terbuka — DITAHAN pemilik dokumen

1. Spec ETL final (sumber–tujuan–jadwal–validasi) belum ADA (§8 celah 14). Jadwal 02:00 WIB,
   jendela H-1 dan daftar metrik adalah **default teknis**, bukan keputusan bisnis.
2. Daftar indikator mutu/analitik final belum ADA (§8 celah 15) — paket keputusan menampilkan
   definisi yang sudah ditetapkan saja; nilai/ambang batas DITAHAN.
3. Spec PACS (DICOM/modality/viewer/vendor) belum ADA (§8 celah 11) — integrasi DITAHAN,
   status dinyatakan jujur.
4. Standar/regulasi, retensi, volume, latensi, konsumen manajemen final belum ADA
   (§8 celah 13/16/17); akses tetap memakai guard SSO admin+SIMRS kanonis.

## 6. Verifikasi (bun-first, tanpa deploy)

```bash
bun install --frozen-lockfile
bun --filter @simrs/db db:generate
bun --filter @simrs/db db:migrate        # cluster SENTRAL, aditif
bun --filter @simrs/backend typecheck
bun --filter @simrs/frontend typecheck
bun --filter @simrs/backend lint
bun --filter @simrs/frontend lint
bun --filter @simrs/backend build
bun --filter @simrs/frontend build
```
