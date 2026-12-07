# Fase 3 — Order Bersama + Konsultasi/Tindakan: asumsi implementasi

Status: roadmap Fase 3 (`plan/sa_simrs_0006_roadmap_fase.md`) masih **DITAHAN** untuk field/aturan klinis final. Implementasi ini sengaja minimal: tidak mengarang field, tarif, atau aturan baru.

## Yang diambil dari SSOT (bukan asumsi baru)

- Satu mekanisme order untuk Lab + Radio + Konsultasi + Tindakan; tabel `LaboratoryOrder`/`RadiologyOrder` **tidak dihapus** (Fase 3 IN-1).
- Entitas Konsultasi request→response dengan **2 status** + dokter spesialis (Fase 3 IN-2 / AC-3).
- Katalog tindakan minimal + eksekusi per visit; **tarif DITAHAN** (Fase 3 IN-2 / DITAHAN #3).
- Order dari Rajal/IGD/Ranap; jalur asal dibaca dari `Visit.jalur` (Fase 3 IN-3 / AC-2).
- Tindakan IGD memakai mekanisme yang sama, tanpa jalur tindakan kedua (Fase 3 IN-4 / AC-4).
- Prasyarat IGD (Triage) dan Ranap (Admisi + penempatan bed) mengikuti **Fase 1 AC-3/AC-4** — bukan aturan klinis baru Fase 3.

## Asumsi teknis (diputus SA/PM bila perlu diubah)

1. `ClinicalOrder.type` memakai 4 nilai: `LABORATORY`, `RADIOLOGY`, `CONSULTATION`, `MEDICAL_ACTION`. Status bersama memakai 4 nilai yang **sengaja sama** dengan enum order lama agar cermin status tanpa konversi.
2. Nomor order dibuat aplikasi: `ORD-<yyyymmdd>-<8 hex acak>` (unique constraint di DB). Bukan format nomor resmi RS — DITAHAN.
3. Lab/Radio dibuat dengan **memanggil service lama**, bukan menulis ulang logika; `ClinicalOrder` hanya menaut (`laboratoryOrderId`/`radiologyOrderId`). Hasil tetap dibaca dari tabel lama.
4. Konsultasi dan eksekusi tindakan memiliki FK unik balik ke `ClinicalOrder` (`clinicalOrderId`), sehingga satu order = satu entitas turunan.
5. Untuk `MEDICAL_ACTION`, `doctorId` = peminta sekaligus pelaksana bila `executorId` tidak diisi; katalog diskop per RS (tenansi teknis).
6. Endpoint baru memakai `SupabaseSsoGuard` kanonis saja — **NOL perubahan auth/guard/sesi**, NOL permission baru, NOL seed demo.
7. Status konsultasi dibatasi `REQUESTED→RESPONDED`; jawaban wajib tercatat lewat `POST /orders/:id/consultation/response`. `CANCELLED` dan `IN_PROGRESS` DITOLAK untuk konsultasi karena akan menambah status ketiga.
8. Katalog tindakan hanya kode+nama+aktif; tidak ada kolom tarif, klaim, atau coverage.

## Masih DITAHAN (jangan diisi di fase ini)

- Urutan 6→7 sekuensial atau tidak; apakah konsultasi/tindakan boleh langsung tanpa order (§8 celah 2,3,4).
- Opsionalitas tahap 5–8 (visit boleh loncat order ke kasir/RME) (§8 celah 2).
- Pemilik katalog final + tarif resmi (Fase 6).
- Siapa validator hasil & status "tersedia" (Fase 4).
- Field klinis final asesmen/triage/penempatan (Fase 1, masih DITAHAN).
