/**
 * DEV-SIMRS-0049 — hapus card "Jalur tagihan tunggal (Fase 6)" dari Kasir — Billing.
 * Runner: bun test apps/frontend-vite/test/billing-card-removed.test.ts
 *
 * Murni (wiring statis), tanpa DOM/fetch nyata/secret/PII.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const billing = read("../src/routes/billing.tsx");

describe("DEV-0049 — card status jalur tagihan tunggal dihapus", () => {
  it("card dan turunan eksklusifnya tidak ada lagi di halaman billing", () => {
    expect(billing).not.toContain("Jalur tagihan tunggal (Fase 6)");
    expect(billing).not.toContain("Diarsipkan: Billing");
    expect(billing).not.toContain("Aktif: <strong>BillingInvoice</strong>");
    expect(billing).not.toContain("f6-legacy-billing");
    expect(billing).not.toContain("legacyStatus");
    expect(billing).not.toContain('from "@/lib/f6-api"');
    expect(billing).not.toContain("CardHeader");
    expect(billing).not.toContain("CardTitle");
  });

  it("sisa halaman billing tetap utuh (tombol, pencarian, tabel, modal)", () => {
    expect(billing).toContain('title="Kasir — Billing"');
    expect(billing).toContain("<Button>Tambah Tagihan</Button>");
    expect(billing).toContain('id="billing-search"');
    expect(billing).toContain("<Button onClick={submitSearch} variant=\"secondary\">");
    expect(billing).toContain("<DataTable");
    expect(billing).toContain("emptyMessage=\"Belum ada tagihan.\"");
    expect(billing).toContain("Tandai lunas");
    expect(billing).toContain("<DialogTitle>Tambah Tagihan</DialogTitle>");
    expect(billing).toContain("createInvoice");
    expect(billing).toContain("markInvoicePaid");
    expect(billing).toContain("listBilling");
    expect(billing).toContain("listVisits");
  });

  it("hanya ada satu Card (konten tabel), bukan dua", () => {
    expect(billing.match(/<Card>/g)?.length).toBe(1);
    expect(billing.match(/<CardContent/g)?.length).toBe(1);
  });
});
