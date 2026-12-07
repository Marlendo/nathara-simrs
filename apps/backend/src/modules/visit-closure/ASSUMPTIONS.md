# Fase 5 — Penutupan Kunjungan: asumsi implementasi & yang masih DITAHAN

Status: roadmap Fase 5 (`plan/sa_simrs_0006_roadmap_fase.md`) + `plan/pm_simrs_0009_master_workflow.md` tahap 9 (Tagihan • Penjamin • Pembayaran • Pulang • Discharge • Rujukan). Eksekusi dengan APPROVAL FULL ACC + FULL OTONOM 2026-12-07. Implementasi ini tidak mengarang requirement klinis baru.

## Diambil langsung dari SSOT (bukan asumsi baru)

- Tiga bentuk keluaran [SUMBER tahap 9]: `PULANG`, `DISCHARGE`, `RUJUKAN` → enum `VisitClosureType` + penanda `Visit.closureType` + rekam `VisitClosure` (AC-2).
- `PUT /visits/:id/end` dulunya hanya menulis `endedAt` tanpa cek; kini mewajibkan: penanda eksplisit (AC-2), tagihan lunas/tertanggung penjamin (AC-1), RME ADA (AC-3), lalu audit `VISIT_END` (AC-1..4).
- Sumber keuangan = `BillingInvoice` (jalur yang dipakai FE dan F2), bukan `Billing` warisan — konsolidasi dua jalur adalah Fase 6 (P4).
- Penjamin invoice = penjamin visit (F2 AC-3); "tertanggung penjamin" diterima bila invoice memiliki `guarantorId` yang sama dengan Visit.
- Visit tertutup menolak order/hasil/billing BARU (AC-4) via hook `assertVisitOpen` di titik tulis F2–F4 — tanpa mengubah logika klinisnya.
- Endpoint baru (`GET/POST /visits/:id/closure`) memakai `SupabaseSsoGuard` kanonis saja — persis pola F3/F4. Non-`admin+SIMRS` ditolak 403 oleh guard. NOL perubahan auth/guard/sesi, NOL permission baru, NOL login lokal, NOL seed demo.
- Audit memakai `AuditAction.VISIT_CLOSURE` / `VISIT_END` (aditif, enum baru via migrasi baru; migrasi applied TIDAK diedit). Aktor = `User` lokal bila `sub` SSO dipetakan, else NULL + `actorSub` di metadata (pola F4).

## Keputusan teknis interim (bukan requirement klinis)

1. **"Lunas" = `BillingInvoice.status === "PAID"`** (nilai yang ditulis `markPaid`). Alternatif "tertanggung penjamin" = invoice ada + penjamin invoice sama dengan penjamin visit. Invoice TIDAK ada → ditolak (konservatif).
2. **"RME ADA" = rekam `MedicalRecord` untuk Visit tersedia.** Status final-vs-resume sengaja TIDAK disyaratkan: roadmap Fase 5 berbunyi "minimal: RME ADA; final-vs-resume mengikuti Fase 6" (AC-3).
3. **Koreksi penutupan diizinkan sebelum `end`** (`upsert`): mengubah PULANG→RUJUKAN masih memungkinkan, tiap perubahan diaudit. Sesudah `end` = read-only, tidak ada pengecualian koreksi yang diimplementasikan (DITAHAN).
4. **`endedAt` tidak lagi bisa ditulis lewat `PUT /visits/:id`** — service menolak 400 dan mengarahkan ke `PUT /visits/:id/end`, agar seluruh penutupan melewati cek AC-1..3. Ini menutup jalur pintas yang ada sebelumnya.
5. **Hook read-only AC-4** dipasang minimal di `ClinicalOrdersService.create`, `LaboratoryService.create/addResult`, `RadiologyService.create/addResult`, `BillingService.create`, dan `VisitsService.update`. Hanya menambah penolakan bila `Visit.endedAt` ada; tidak ada field/kolom/aturan klinis baru.
6. `destination` pada `VisitClosure` = teks bebas untuk tujuan rujukan. Tidak ada enum internal/eksternal, tidak ada format surat rujukan (DITAHAN #3).
7. Tidak ada auto-release bed saat `end` — pelepasan hunian tetap lewat alur `occupancies` F1 (keputusan operasional, bukan SSOT Fase 5).

## Masih DITAHAN — jangan diisi di fase ini

- Kriteria tutup final + urutan kasir↔RME (§9.5): bayar dulu baru RME final atau paralel; pengecualian pulang paksa / rujuk darurat / penjamin menanggung (DITAHAN #1, melebar ke Fase 6).
- Beda definisi Pulang vs Discharge di dokumen (DITAHAN #2) — enum hanya membedakan label, bukan aturan.
- Rujukan internal (antar-poli) vs eksternal (faskes lain) + format surat rujukan (DITAHAN #3). Integrasi faskes lain = OUT.
- Logika tarif/denda, isi resume (Fase 6), analitik (Fase 8), detail pengecualian koreksi setelah `end`.

## Bukti guardrail

- NOL file auth/guard/sesi yang diubah: `apps/backend/src/modules/auth/**`, `apps/backend/src/common/auth/**`, `apps/frontend/src/middleware.ts` tidak masuk diff fase ini.
- NOL data prod diubah: migrasi CREATE TYPE + ADD COLUMN + CREATE TABLE/INDEX + ADD VALUE enum; tabel `VisitClosure` baru (kosong saat check-dulu), tanpa backfill.
- NOL dep baru: `package.json`/`bun.lock` tidak berubah.
- NOL seed demo: tidak ada seed dijalankan; `db:seed` tetap dimatikan.
