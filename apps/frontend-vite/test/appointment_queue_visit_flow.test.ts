/**
 * SA-SIMRS-0034 A16 — verifikasi statis 3 modal + halaman antrean (Nathara SIMRS).
 * Runner: bun test apps/frontend-vite/test/appointment_queue_visit_flow.test.ts
 * Murni wiring statis, tanpa DOM/fetch/secret/PII.
 */

import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const appts = read("../src/routes/appointments.tsx");
const queues = read("../src/routes/queues.tsx");
const visits = read("../src/routes/dashboard-visits.tsx");
const api = read("../src/lib/simrs-api.ts");
const types = read("../src/lib/types.ts");

describe("SA-SIMRS-0034 A16 — tiga modal alur janji → antrean → kunjungan", () => {
  it("modal janji: Pasien → Departemen → Dokter → Waktu → Catatan, dokter terfilter & reset; edit prefill", () => {
    const order = [
      'name="patientId"',
      'name="departmentId"',
      'name="doctorId"',
      'name="scheduledAt"',
      'name="notes"'
    ];
    const idx = order.map((s) => appts.indexOf(s));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(appts).toContain('queryKey: ["appointments", "doctors-options", selectedDepartmentId]');
    expect(appts).toContain("departmentId: selectedDepartmentId || undefined");
    expect(appts).toContain('form.setValue("doctorId", "")');
    expect(appts).toContain("departmentId: row.departmentId ?? \"\"");
    expect(appts).toContain('name="departmentId" label="Departemen / Poli"');
    expect(appts).toContain("canReadDepartments");
    expect(appts).toContain("Tujuan ditentukan otomatis dari dokter yang dipilih.");
    expect(api).toContain("departmentId?: string;");
    expect(types).toContain("queue?: { id: string; number: number; date: string; status: QueueStatus } | null;");
    expect(appts).toContain("No. antrean ${result.queue?.number");
  });

  it("aksi baris janji kontekstual: Tandai datang / Selesaikan / Batalkan, tanpa gate visits.write", () => {
    expect(appts).toContain("Tandai datang");
    expect(appts).toContain('status: "CHECKED_IN"');
    expect(appts).toContain("Pasien ditandai datang — kunjungan otomatis dibuat (RAJAL)");
    expect(appts).not.toContain("statuses.map");
    expect(appts).toContain('queryKey: ["queues-dashboard"]');
    expect(appts).toContain('queryKey: ["dashboard-visits"]');
    expect(appts).toContain("hasPermission(profile.data ?? { permissions: [], roles: [] }, \"appointments.write\")");
    expect(appts).not.toContain("visits.write");
  });

  it("modal antrean: urutan lama utuh + kolom departemen existing; badge & kunci baris janji", () => {
    const order = [
      'name="patientId"',
      'name="departmentId"',
      'name="doctorId"',
      'name="date"'
    ];
    const idx = order.map((s) => queues.indexOf(s));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
    expect(queues).toContain('header: "Tujuan"');
    expect(queues).toContain('label="Dari janji temu"');
    expect(queues).toContain('header: "Jam janji (WIB)"');
    expect(queues).toContain("jakartaTimeLabel(row.appointment.scheduledAt)");
    expect(queues).toContain("Diubah lewat Janji Temu");
    expect(queues).toContain("row.appointmentId ? (");
    expect(types).toContain("appointmentId?: string | null;");
  });

  it("modal kunjungan: Departemen antara Pasien dan Dokter, dokter terfilter & reset, payload departmentId", () => {
    const p = visits.indexOf("<Label>Pasien</Label>");
    const dept = visits.indexOf("<Label>Departemen / Poli</Label>");
    const doc = visits.indexOf("<Label>Dokter</Label>");
    expect(p).toBeGreaterThan(0);
    expect(dept).toBeGreaterThan(p);
    expect(doc).toBeGreaterThan(dept);
    expect(visits).toContain('queryKey: ["dashboard-visits", "doctors", form.departmentId]');
    expect(visits).toContain("departmentId: form.departmentId || undefined");
    expect(visits).toContain("departmentId: e.target.value, doctorId: \"\"");
    expect(visits).toContain("...(form.departmentId ? { departmentId: form.departmentId } : {})");
    expect(visits).toContain("canReadDepartments");
    expect(visits).toContain("formatJakartaDateTime(row.startedAt)");
    expect(visits).toContain('hasPermission(profile.data ?? { permissions: [], roles: [] }, "visits.write")');
  });
});
