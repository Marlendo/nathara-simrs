/**
 * DEV-SIMRS-0053 — hapus card "Profil Institusi" dan "Operasional" di /system-admin/settings.
 * Runner: bun test apps/frontend-vite/test/settings-cards-removed.test.ts
 *
 * Murni (wiring statis), tanpa DOM/fetch nyata/secret/PII.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const settings = read("../src/routes/system-admin-settings.tsx");
const settingsApi = read("../src/lib/system-settings-api.ts");

describe("DEV-0053 — card Profil Institusi & Operasional dihapus beserta wiring eksklusifnya", () => {
  it("kedua card, field, mutasi, dan import eksklusif tidak ada lagi", () => {
    for (const token of [
      "Profil Institusi",
      "Operasional</CardTitle>",
      "Nama Rumah Sakit",
      "URL Logo (opsional)",
      "Registrasi Pasien Online",
      "Jam Buka",
      "Jam Tutup",
      "Retensi Backup (hari)",
      "Zona Waktu",
      "Simpan Pengaturan",
      "updateSystemSettings",
      "saveMutation",
      "allowPatientRegistration",
      "backupRetentionDays",
      "operatingHoursOpen",
      "operatingHoursClose",
      "timezone",
      "locale",
      "logoUrl",
      "<Save"
    ]) {
      expect(settings, token).not.toContain(token);
    }
    expect(settingsApi).not.toContain("updateSystemSettings");
    expect(settingsApi).not.toContain("UpdateSystemSettingsInput");
  });

  it("sisa card Mode Maintenance & Runtime & Keamanan tetap utuh dan rapi", () => {
    expect(settings).toContain('title="Pengaturan Sistem"');
    expect(settings).toContain('description="Kelola mode maintenance dan lihat konfigurasi runtime."');
    expect(settings).toContain("<CardTitle className=\"text-base\">Mode Maintenance</CardTitle>");
    expect(settings).toContain("<CardTitle className=\"text-base\">Runtime & Keamanan</CardTitle>");
    expect(settings).toContain("Simpan Konfigurasi");
    expect(settings).toContain("Nyalakan Maintenance");
    expect(settings).toContain("Matikan Maintenance");
    expect(settings).toContain("maintenanceConfigMutation");
    expect(settings).toContain("maintenanceMutation");
    expect(settings).toContain("getSystemSettings");
    expect(settings).toContain("updateMaintenanceMode");
    expect(settings).toContain("formatMinutes(runtime.jwtAccessTtlSeconds)");
    expect(settings).toContain('queryKey: ["system-settings"]');
    expect(settings).toContain('queryKey: ["public-system-settings"]');
  });

  it("tepat dua Card tersisa, tanpa form submit atau spacer kosong", () => {
    expect(settings.match(/<Card[ >]/g)?.length).toBe(2);
    expect(settings.match(/<CardHeader>/g)?.length).toBe(2);
    expect(settings.match(/<CardContent/g)?.length).toBe(2);
    expect(settings).not.toContain("<form");
    expect(settings).not.toContain("type=\"submit\"");
  });
});
