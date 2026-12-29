/**
 * @file prune-dormant.test.ts — [DEV-0043] Prune 9 halaman dormant.
 * @description Murni (tanpa DOM/fetch/secret/PII). Mengunci addendum PM
 *   2026-12-22: FASE B/C dibatalkan, 5 halaman DIHAPUS TOTAL, tombstone tetap,
 *   tidak ada import/file mati, /admin /system-admin /users tetap SSO-only.
 *   [SA-SIMRS-0033] 4 halaman Kunjungan direstorasi di /dashboard/visits...
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import router from "../src/router";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const srcRoot = new URL("../src/", import.meta.url).pathname;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

const sourceFiles = walk(srcRoot);
const sourceText = (file: string) => readFileSync(file, "utf8");

const DELETED_PAGES = [
  "hospital-admin-analytics",
  "hospital-admin-guarantors",
  "hospital-admin-occupancy",
  "hospital-admin-quality",
  "hospital-admin-rooms"
] as const;

const DELETED_MODULES = ["f5-api"] as const;

/** Modul yang masih dipakai halaman lain → WAJIB dipertahankan (bukan dihapus). */
// f8-api dihapus pada DEV-0044 (eksklusif /system-admin/etl); f7-api tetap
// dipertahankan karena dipakai routes/staff-other-support.tsx.
const RETAINED_MODULES = [
  "f1-api", "f3-api", "f4-api", "f6-api", "f7-api",
  "guarantors-api", "hospital-admin-api"
] as const;

describe("DEV-0043 — 5 halaman dormant + modul eksklusif dihapus total", () => {
  it("file page dan f5-api tidak ada lagi di disk", () => {
    for (const page of DELETED_PAGES) {
      expect(existsSync(join(srcRoot, "routes", `${page}.tsx`)), page).toBe(false);
    }
    expect(existsSync(join(srcRoot, "lib", "f5-api.ts"))).toBe(false);
  });

  it("tidak ada import yang mengarah ke file/page terhapus (0 dead import)", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles) {
      const text = sourceText(file);
      for (const name of [...DELETED_PAGES, ...DELETED_MODULES]) {
        if (/from\s+["']@\/(?:routes|lib)\//.test(text) && text.includes(`/${name}"`)) {
          offenders.push(`${file} -> ${name}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it("modul dengan pemakaian silang dipertahankan", () => {
    for (const mod of RETAINED_MODULES) {
      expect(existsSync(join(srcRoot, "lib", `${mod}.ts`)), mod).toBe(true);
    }
  });

  it("cross-link lama ke /hospital-admin/visits/$id sudah dibersihkan", () => {
    for (const page of ["staff-orders.tsx", "staff-results-validation.tsx"]) {
      expect(read(`../src/routes/${page}`)).not.toContain("/hospital-admin/visits/");
    }
  });
});

describe("DEV-0043 — route: terhapus tidak bisa diakses, tombstone & SSO tetap", () => {
  const fullPaths = Object.values(router.routesById).map((r) => r.fullPath);

  it("[SA-SIMRS-0033] 4 route Kunjungan direstorasi dengan guard visits.read", () => {
    for (const p of [
      "/dashboard/visits",
      "/dashboard/visits/$id",
      "/dashboard/visits/$id/closure",
      "/dashboard/visits/$id/resume"
    ]) {
      expect(fullPaths, p).toContain(p);
    }
  });

  it("route 5 halaman Fase B/C yang dibatalkan TIDAK terdaftar", () => {
    for (const p of [
      "/dashboard/rooms",
      "/dashboard/occupancy",
      "/dashboard/guarantors",
      "/dashboard/quality",
      "/dashboard/analytics"
    ]) {
      expect(fullPaths, p).not.toContain(p);
    }
  });

  it("tombstone /hospital-admin (index + splat) tetap redirect", () => {
    expect(fullPaths).toContain("/hospital-admin");
    expect(fullPaths).toContain("/hospital-admin/$");
    const tombstone = read("../src/routes/legacy-hospital-admin.tsx");
    expect(tombstone).toContain("legacyHospitalAdminBeforeLoad");
    expect(tombstone).toContain("throw redirect(");
  });

  it("/admin, /system-admin, /users tetap tersedia (SSO-only untuk SYSTEM_ADMIN)", () => {
    for (const p of ["/admin", "/system-admin", "/system-admin/users"]) {
      expect(fullPaths, p).toContain(p);
    }
    const source = read("../src/router.tsx");
    expect(source).toContain("requireSsoSession(location)");
    expect(source).toContain("requireAdminSession(location)");
    expect(source).not.toContain("hospital-admin-visits");
    expect(source).not.toContain("hospital-admin-rooms");
  });
});
