/**
 * @file drop-etl-rolematrix.test.ts — [DEV-0044] Hapus /system-admin/etl &
 *   /system-admin/role-matrix (keputusan human 2026-12-22, "saya yakin").
 * @description Murni (tanpa DOM/fetch/secret/PII): registry & sidebar bebas
 *   kedua entri, route tidak terdaftar (404), nol import dead, modul lintas
 *   tetap dipertahankan, guard/nav existing tetap utuh.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "bun:test";

import { getNavItems } from "../src/components/dashboard-shell";
import { INTERNAL_NAV_ENTRIES, NAV_BY_ID, NAV_REGISTRY } from "../src/lib/nav/registry";
import router from "../src/router";

const srcRoot = new URL("../src/", import.meta.url).pathname;
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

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
const fullPaths = Object.values(router.routesById).map((r) => r.fullPath);

describe("DEV-0044 — registry & sidebar system-admin", () => {
  it("NAV_REGISTRY / NAV_BY_ID / INTERNAL_NAV_ENTRIES tidak memuat etl atau role-matrix", () => {
    for (const entry of NAV_REGISTRY) {
      expect(entry.href).not.toBe("/system-admin/etl");
      expect(entry.href).not.toBe("/system-admin/role-matrix");
      expect(entry.id).not.toBe("etl");
      expect(entry.id).not.toBe("role-matrix");
    }
    expect(NAV_BY_ID["etl"]).toBeUndefined();
    expect(NAV_BY_ID["role-matrix"]).toBeUndefined();
    expect(INTERNAL_NAV_ENTRIES.some((e) => e.href.includes("etl") || e.href.includes("role-matrix"))).toBe(false);
  });

  it("getNavItems('/system-admin', ...) hanya mengembalikan 8 menu aktif", () => {
    const urls = getNavItems("/system-admin", ["SYSTEM_ADMIN"]).map((item) => item.href);
    expect(urls).toEqual([
      "/system-admin",
      "/system-admin/users",
      "/system-admin/hospitals",
      "/system-admin/logs/system",
      "/system-admin/logs/audit",
      "/system-admin/health",
      "/system-admin/backup",
      "/system-admin/settings"
    ]);
    expect(urls).not.toContain("/system-admin/etl");
    expect(urls).not.toContain("/system-admin/role-matrix");
    const shell = read("../src/components/dashboard-shell.tsx");
    expect(shell).not.toContain("ETL / Data Mart");
    expect(shell).not.toContain("Matriks Peran");
  });

  it("sidebar area lain (doctor/staff) tidak terpengaruh", () => {
    expect(getNavItems("/doctor", ["DOCTOR"]).map((i) => i.href)).toContain("/doctor/schedule");
    expect(getNavItems("/staff", ["RECEPTIONIST"]).map((i) => i.href)).toContain("/staff/orders");
  });
});

describe("DEV-0044 — route terhapus tidak bisa diakses, SSO lain tetap", () => {
  it("kedua route tidak terdaftar di routeTree", () => {
    expect(fullPaths).not.toContain("/system-admin/etl");
    expect(fullPaths).not.toContain("/system-admin/role-matrix");
  });

  it("/system-admin & seluruh route SSO lain tetap ada", () => {
    for (const p of [
      "/system-admin",
      "/system-admin/users",
      "/system-admin/hospitals",
      "/system-admin/health",
      "/system-admin/logs/system",
      "/system-admin/logs/audit",
      "/system-admin/backup",
      "/system-admin/settings",
      "/admin",
      "/admin/activity-log",
      "/admin/backup"
    ]) {
      expect(fullPaths, p).toContain(p);
    }
    const routerSource = read("../src/router.tsx");
    expect(routerSource).toContain("requireSsoSession(location)");
    expect(routerSource).toContain("requireAdminSession(location)");
  });

  it("tombstone /hospital-admin (index + splat) tetap dipertahankan", () => {
    expect(fullPaths).toContain("/hospital-admin");
    expect(fullPaths).toContain("/hospital-admin/$");
  });
});

describe("DEV-0044 — file terhapus, nol import dead, modul lintas dipertahankan", () => {
  const DELETED = ["system-admin-etl", "system-admin-role-matrix", "f8-api"] as const;
  const DEAD_SYMBOLS = [
    "getEtlStatus", "listEtlRuns", "triggerEtlRun",
    "getClinicalMatrix", "MatrixRow", "ClinicalMatrix"
  ] as const;

  it("file page & f8-api tidak ada di disk", () => {
    expect(existsSync(join(srcRoot, "routes", "system-admin-etl.tsx"))).toBe(false);
    expect(existsSync(join(srcRoot, "routes", "system-admin-role-matrix.tsx"))).toBe(false);
    expect(existsSync(join(srcRoot, "lib", "f8-api.ts"))).toBe(false);
  });

  it("tidak ada import ke file terhapus maupun simbol API mati", () => {
    const offenders: string[] = [];
    for (const file of sourceFiles) {
      const text = readFileSync(file, "utf8");
      for (const name of DELETED) {
        if (/from\s+["']@\/(?:routes|lib)\//.test(text) && text.includes(`/${name}"`)) {
          offenders.push(`${file} -> ${name}`);
        }
      }
      for (const symbol of DEAD_SYMBOLS) {
        if (new RegExp(`\\b${symbol}\\b`).test(text)) offenders.push(`${file} -> ${symbol}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("f7-api tetap ada & dipakai staff-other-support; endpoint FE /etl & /clinical-access sudah tak dipanggil", () => {
    expect(existsSync(join(srcRoot, "lib", "f7-api.ts"))).toBe(true);
    expect(read("../src/routes/staff-other-support.tsx")).toContain('from "@/lib/f7-api"');
    for (const file of sourceFiles) {
      const text = readFileSync(file, "utf8");
      expect(text.includes('"/etl/'), file).toBe(false);
      expect(text.includes('"/clinical-access/matrix"'), file).toBe(false);
    }
  });
});
