/**
 * DEV-SIMRS-0065 — wiring filter dokter berdepartemen pada 3 modal (Nathara SIMRS).
 * Runner: bun test test/doctor_department_filter.test.ts (dari apps/frontend-vite)
 * Murni wiring statis, tanpa DOM/fetch/secret/PII.
 */

import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const appts = read("../src/routes/appointments.tsx");
const queues = read("../src/routes/queues.tsx");
const visits = read("../src/routes/dashboard-visits.tsx");
const api = read("../src/lib/simrs-api.ts");

describe("DEV-SIMRS-0065 — dept-NULL melalui BE, empty state eksplisit", () => {
  it("ketiga modal meneruskan departmentId ke GET /v1/doctors tanpa menyaring ulang di FE", () => {
    expect(appts).toContain("departmentId: selectedDepartmentId || undefined");
    expect(queues).toContain("departmentId: selectedDepartmentId || undefined");
    expect(visits).toContain("departmentId: form.departmentId || undefined");
    expect(api).toContain('api.get<ApiEnvelope<Doctor[]>>("/doctors", { params })');
    // Opsi dokter dirender langsung dari respons BE (tanpa .filter terhadap departmentId).
    for (const src of [appts, queues, visits]) {
      expect(src).toContain("doctors.data?.data ?? []");
      expect(src).not.toMatch(/doctors\.data\?\.data[\s\S]{0,120}\.filter\(/);
    }
  });

  it("ketiga modal menampilkan keterangan jelas bila hasil dokter kosong sungguhan", () => {
    for (const src of [appts, queues, visits]) {
      expect(src).toContain("!doctors.isLoading");
      expect(src).toContain("Tidak ada dokter untuk departemen ini");
      expect(src).toContain("Tidak ada dokter tersedia");
    }
  });
});
