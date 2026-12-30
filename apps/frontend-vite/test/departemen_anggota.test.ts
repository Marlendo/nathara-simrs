/**
 * SA-SIMRS-0035 / PM-SIMRS-0031 — FE kontrak departemen & anggota (AT-09..13, D-2).
 * Runner: bun test test/departemen_anggota.test.ts
 * Murni wiring statis, tanpa DOM/fetch nyata/secret/PII.
 */

import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";
import router from "../src/router";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const appts = read("../src/routes/appointments.tsx");
const queues = read("../src/routes/queues.tsx");
const visits = read("../src/routes/dashboard-visits.tsx");
const list = read("../src/routes/dashboard-departments.tsx");
const detail = read("../src/routes/dashboard-departments-detail.tsx");
const api = read("../src/lib/hospital-admin-api.ts");
const routerSrc = read("../src/router.tsx");

describe("SA-SIMRS-0035 — halaman Departemen + detail anggota", () => {
  it("kartu menampilkan hitungan anggota dari _count & membuka detail", () => {
    expect(list).toContain("(dept._count?.doctors ?? 0) + (dept._count?.users ?? 0)");
    expect(list).toContain("anggota");
    expect(list).toContain('href={`/dashboard/departments/${dept.id}`}');
    expect(detail).toContain("Kembali ke Departemen");
    expect(detail).toContain("Breadcrumb");
    expect(routerSrc).toContain('path: "dashboard/departments/$id"');
    expect(routerSrc).toContain('requireEntry(location, "departments", context.me)');
    expect(Object.values(router.routesById).map((r) => r.fullPath)).toContain("/dashboard/departments/$id");
  });

  it("detail: tabel anggota + tambah/keluarkan gating departments.write + label pindah + error jelas", () => {
    expect(detail).toContain('hasPermission(profile.data ?? { permissions: [], roles: [] }, "departments.write")');
    expect(detail).toContain("Keluarkan");
    expect(detail).toContain("Tambah anggota");
    expect(detail).toContain("Kode / Role");
    expect(detail).toContain("Dokter");
    expect(detail).toContain("Staf");
    expect(detail).toContain("akan dipindah");
    expect(detail).toContain("<ErrorState");
    expect(detail).toContain('role="alert"');
    expect(api).toContain("getDepartmentMembers");
    expect(api).toContain("getDepartmentCandidates");
    expect(api).toContain("addDepartmentMember");
    expect(api).toContain("removeDepartmentMember");
    expect(api).toContain("/departments/${id}/members/candidates");
    expect(api).toContain("/departments/${id}/members/${type}/${memberId}");
    const memberTypes = api.slice(api.indexOf("export type DepartmentMember"), api.indexOf("export type DailyReport"));
    expect(memberTypes).not.toContain("email");
  });
});

describe("SA-SIMRS-0035 D-2 — placeholder kosong 3 modal & dokter terfilter ketat", () => {
  it("janji temu: placeholder kosong, tanpa sentinel, dokter disabled sampai departemen dipilih", () => {
    expect(appts).toContain('placeholder="Pilih departemen/poli"');
    expect(appts).not.toContain("NONE_DEPARTMENT_VALUE");
    expect(appts).not.toContain("__none__");
    expect(appts).not.toContain("Tujuan otomatis (dari dokter)");
    expect(appts).toContain('value={field.value || undefined}');
    expect(appts).toContain("const doctorLocked = showDepartmentField && !selectedDepartmentId;");
    expect(appts).toContain("enabled: !doctorLocked");
    expect(appts).toContain("disabled={doctorLocked}");
    expect(appts).toContain("Pilih departemen dulu");
    expect(appts).toContain('queryKey: ["appointments", "doctors-options", selectedDepartmentId]');
    expect(appts).toContain("departmentId: selectedDepartmentId || undefined");
    expect(appts).toContain('form.setValue("doctorId", "")');
    expect(appts).toContain('departmentId: row.departmentId ?? ""');
  });

  it("kunjungan: option pertama placeholder, dokter disabled + query tidak jalan sebelum departemen", () => {
    expect(visits).toContain('<option value="">Pilih departemen/poli</option>');
    expect(visits).not.toContain("— tujuan otomatis (dari dokter) —");
    expect(visits).toContain("const doctorLocked = showDepartmentField && !form.departmentId;");
    expect(visits).toContain("enabled: open && canWrite && !doctorLocked");
    expect(visits).toContain("disabled={doctorLocked}");
    expect(visits).toContain("Pilih departemen dulu");
    expect(visits).toContain("departmentId: e.target.value, doctorId: \"\"");
    expect(visits).toContain("...(form.departmentId ? { departmentId: form.departmentId } : {})");
  });

  it("antrean: awal placeholder kosong, sentinel tetap sebagai item daftar, dokter enabled existing", () => {
    expect(queues).toContain('placeholder="Pilih departemen/poli"');
    expect(queues).toContain("value={field.value || undefined}");
    expect(queues).toContain('<SelectItem value={NONE_DEPARTMENT_VALUE}>Otomatis (dari dokter)</SelectItem>');
    expect(queues).not.toContain("value={field.value || NONE_DEPARTMENT_VALUE}");
    expect(queues).not.toContain("Pilih departemen dulu");
    expect(queues).toContain("departmentId: selectedDepartmentId || undefined");
    expect(queues).toContain("Tujuan ditentukan otomatis dari dokter yang dipilih.");
  });
});
