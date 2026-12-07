# Fase 6 — Arsip jalur billing warisan (tanpa hapus data)

Keputusan teknis P4 (boleh tanpa pemilik dokumen, roadmap Fase 6 IN-1):

| Jalur | Status F6 | Keterangan |
|---|---|---|
| `BillingInvoice` + `BillingItem` | **AKTIF — satu-satunya jalur pembuatan invoice** | Dipakai FE kasir, F2 (penjamin), F5 (cek lunas saat `end`), F6 (ikatan kasir↔RME). |
| `Billing` + `BillingItemV2` + `Payment` | **DIARSIPKAN — read-only, tidak bisa membuat tagihan baru** | Tabel dan baris tetap utuh; tidak ada endpoint tulis; trigger DB menolak `INSERT`/`UPDATE`/`DELETE`. |

## Bukti terukur

- `GET /billing/legacy/status` (SupabaseSsoGuard + `billing.read`) mengembalikan `activePath`, `archivedPaths`, `writeBlocked: true`, dan jumlah baris warisan.
- Migrasi `20261207170000_f6_billing_tunggal_resume` memasang trigger `trg_simrs_legacy_billing_frozen`, `trg_simrs_legacy_itemv2_frozen`, `trg_simrs_legacy_payment_frozen` (satu fungsi kanonis `fn_simrs_legacy_billing_frozen`). SELECT masih diizinkan.
- Check-dulu 2026-12-07 (SELECT saja, cluster sentral `staging-postgres-18` / DB `simrs`): `Billing=0`, `BillingItemV2=0`, `Payment=0` — tidak ada data yang diubah, dihapus, atau dibackfill.
- `grep -r "prisma\.billing\.\(create\|update\|delete\)\|prisma\.billingItemV2\.\|prisma\.payment\." apps/backend/src` = 0 jalur tulis aplikasi.

## DITAHAN

Penghapusan fisik tabel warisan = patch khusus + backup + jendela henti ( roadmap Fase 6: risiko utama = migrasi data warisan). TIDAK dilakukan di fase ini. Tidak ada perubahan auth/SSO/guard/sesi, tidak ada dependency baru, tidak ada seed demo.
