/**
 * @file nav-active.test.ts — [DEV-SIMRS-0046] Satu item aktif di sidebar.
 * @description Bug human 2026-12-22 (/system-admin/users menampilkan dua menu
 *   aktif: "Operasional > Ringkasan" DAN "Master Data > Pengguna").
 *   Murni (tanpa DOM/fetch/secret/PII): uji predicate batas segmen, resolver
 *   match terpanjang, seluruh grup nav, dan wiring komponen sidebar.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

import { getNavItems } from "../src/components/dashboard-shell";
import {
  buildNavGroups,
  canAccessEntry,
  INTERNAL_NAV_ENTRIES
} from "../src/lib/nav/registry";
import {
  dashboardCrumbs,
  groupNavItems,
  isActiveHref,
  LEGACY_NAV_GROUPS,
  resolveActiveGroupNavUrl,
  resolveActiveNavUrl,
  type NavGroupData
} from "../src/lib/shell/navigation";
import type { AuthUser } from "../src/lib/types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const HA_PERMS = [
  "users.read", "departments.read", "patients.read", "doctors.read",
  "appointments.read", "queues.read", "billing.read", "medicines.read",
  "laboratory.read", "radiology.read", "files.read", "reports.read",
  "hospitals.read", "audit.read", "backup.create"
];
const HA: AuthUser = {
  id: "u.invalid",
  email: "u@example.invalid",
  name: "U",
  status: "ACTIVE",
  roles: ["HOSPITAL_ADMIN"],
  permissions: HA_PERMS,
  ssoPrincipal: undefined
};

const SYSTEM_ADMIN_GROUPS: NavGroupData[] = groupNavItems(
  getNavItems("/system-admin", ["SYSTEM_ADMIN"])
);
const DASHBOARD_GROUPS: NavGroupData[] = buildNavGroups(HA);
const LEGACY_GROUPS: readonly NavGroupData[] = LEGACY_NAV_GROUPS;
const TOMBSTONE_GROUPS: NavGroupData[] = groupNavItems(
  getNavItems("/hospital-admin", ["HOSPITAL_ADMIN"])
);
const ALL_GROUP_SETS: readonly (readonly NavGroupData[])[] = [
  SYSTEM_ADMIN_GROUPS,
  DASHBOARD_GROUPS,
  LEGACY_GROUPS,
  TOMBSTONE_GROUPS
];

/** Simulasi tepat apa yang dilakukan SidebarNav: SATU pemenang untuk semua grup. */
function activeUrlsForGroups(pathname: string, groups: readonly NavGroupData[]): string[] {
  const activeUrl = resolveActiveGroupNavUrl(pathname, groups);
  return groups.flatMap((group) =>
    group.items.filter((item) => item.url === activeUrl).map((item) => item.url)
  );
}

function activeGroupsForGroups(pathname: string, groups: readonly NavGroupData[]): string[] {
  const activeUrl = resolveActiveGroupNavUrl(pathname, groups);
  return groups
    .filter((group) => group.items.some((item) => item.url === activeUrl))
    .map((group) => group.title);
}

describe("DEV-SIMRS-0046 — batas segmen & match terpanjang", () => {
  it("isActiveHref memakai exact atau `${href}/`, bukan prefix mentah", () => {
    expect(isActiveHref("/system-admin", "/system-admin")).toBe(true);
    expect(isActiveHref("/system-admin", "/system-admin/")).toBe(true);
    expect(isActiveHref("/system-admin", "/system-admin/users")).toBe(true);
    expect(isActiveHref("/system-admin", "/system-admin/users/u.invalid")).toBe(true);
    expect(isActiveHref("/system-admin", "/system-admin-users")).toBe(false);
    expect(isActiveHref("/system-admin/users", "/system-admin")).toBe(false);
    expect(isActiveHref("/system-admin/users", "/system-admin/users-extra")).toBe(false);
    expect(isActiveHref("/dashboard", "/dashboard/staff")).toBe(true);
    expect(isActiveHref("/dashboard", "/dashboarding")).toBe(false);
  });

  it("resolveActiveNavUrl memilih SATU kandidat terpanjang", () => {
    const urls = ["/system-admin", "/system-admin/users", "/system-admin/settings"];
    expect(resolveActiveNavUrl("/system-admin", urls)).toBe("/system-admin");
    expect(resolveActiveNavUrl("/system-admin/users", urls)).toBe("/system-admin/users");
    expect(resolveActiveNavUrl("/system-admin/settings", urls)).toBe("/system-admin/settings");
    expect(resolveActiveNavUrl("/system-admin/users/u.invalid", urls)).toBe("/system-admin/users");
    expect(resolveActiveNavUrl("/system-admin/unknown", urls)).toBe("/system-admin");
    expect(resolveActiveNavUrl("/system-admin-users", urls)).toBeUndefined();
  });

  it("exact match untuk item index menang atas prefix yang bukan batas segmen", () => {
    expect(resolveActiveNavUrl("/dashboard", ["/dashboard", "/dashboard/staff", "/dashboard/reports/daily"]))
      .toBe("/dashboard");
    expect(resolveActiveNavUrl("/dashboard/staff", ["/dashboard", "/dashboard/staff"]))
      .toBe("/dashboard/staff");
    expect(resolveActiveNavUrl("/dashboard/staff/profile", ["/dashboard", "/dashboard/staff"]))
      .toBe("/dashboard/staff");
  });
});

describe("DEV-SIMRS-0046 — /system-admin (bug human)", () => {
  it("/system-admin/users → HANYA Pengguna aktif (bukan Ringkasan)", () => {
    expect(activeUrlsForGroups("/system-admin/users", SYSTEM_ADMIN_GROUPS)).toEqual([
      "/system-admin/users"
    ]);
    expect(activeGroupsForGroups("/system-admin/users", SYSTEM_ADMIN_GROUPS)).toEqual([
      "Master Data"
    ]);
  });

  it("/system-admin → HANYA Ringkasan aktif", () => {
    expect(activeUrlsForGroups("/system-admin", SYSTEM_ADMIN_GROUPS)).toEqual(["/system-admin"]);
    expect(activeGroupsForGroups("/system-admin", SYSTEM_ADMIN_GROUPS)).toEqual(["Operasional"]);
  });

  it("/system-admin/settings → HANYA Pengaturan aktif", () => {
    expect(activeUrlsForGroups("/system-admin/settings", SYSTEM_ADMIN_GROUPS)).toEqual([
      "/system-admin/settings"
    ]);
    expect(activeGroupsForGroups("/system-admin/settings", SYSTEM_ADMIN_GROUPS)).toEqual([
      "Administrasi"
    ]);
  });

  it("/system-admin/logs/system & child dinamis → HANYA satu item aktif", () => {
    expect(activeUrlsForGroups("/system-admin/logs/system", SYSTEM_ADMIN_GROUPS)).toEqual([
      "/system-admin/logs/system"
    ]);
    expect(activeUrlsForGroups("/system-admin/users/u.invalid", SYSTEM_ADMIN_GROUPS)).toEqual([
      "/system-admin/users"
    ]);
    expect(activeGroupsForGroups("/system-admin/users/u.invalid", SYSTEM_ADMIN_GROUPS)).toEqual([
      "Master Data"
    ]);
  });
});

describe("DEV-SIMRS-0046 — grup lain tidak punya bug sama", () => {
  it("/dashboard vs /dashboard/staff → masing-masing satu aktif", () => {
    expect(activeUrlsForGroups("/dashboard", DASHBOARD_GROUPS)).toEqual(["/dashboard"]);
    expect(activeGroupsForGroups("/dashboard", DASHBOARD_GROUPS)).toEqual(["Operasional"]);
    expect(activeUrlsForGroups("/dashboard/staff", DASHBOARD_GROUPS)).toEqual(["/dashboard/staff"]);
    expect(activeGroupsForGroups("/dashboard/staff", DASHBOARD_GROUPS)).toEqual(["Master Data"]);
    expect(activeUrlsForGroups("/dashboard/departments", DASHBOARD_GROUPS)).toEqual([
      "/dashboard/departments"
    ]);
    expect(activeUrlsForGroups("/dashboard/reports/daily", DASHBOARD_GROUPS)).toEqual([
      "/dashboard/reports/daily"
    ]);
  });

  it("/admin* (legacy & registry SSO) → satu aktif", () => {
    expect(activeUrlsForGroups("/admin", LEGACY_GROUPS)).toEqual(["/admin"]);
    expect(activeUrlsForGroups("/admin/activity-log", LEGACY_GROUPS)).toEqual([
      "/admin/activity-log"
    ]);
    expect(activeUrlsForGroups("/admin/backup", LEGACY_GROUPS)).toEqual(["/admin/backup"]);
  });

  it("/hospital-admin tombstone → tidak ada dua aktif", () => {
    expect(activeUrlsForGroups("/hospital-admin", TOMBSTONE_GROUPS)).toEqual(["/hospital-admin"]);
    expect(activeUrlsForGroups("/hospital-admin/users", TOMBSTONE_GROUPS)).toEqual([
      "/hospital-admin"
    ]);
    expect(DASHBOARD_GROUPS.flatMap((g) => g.items.map((i) => i.url))).not.toContain(
      "/hospital-admin"
    );
  });

  it("sapuan seluruh URL + child: TIDAK PERNAH ada dua item aktif untuk satu path", () => {
    for (const groups of ALL_GROUP_SETS) {
      const urls = groups.flatMap((group) => group.items.map((item) => item.url));
      for (const url of urls) {
        for (const path of [url, `${url}/detail`, `${url}/`]) {
          const active = activeUrlsForGroups(path, groups);
          expect(active.length).toBeLessThanOrEqual(1);
          const groupActive = activeGroupsForGroups(path, groups);
          expect(groupActive.length).toBeLessThanOrEqual(1);
          const rawMatches = urls.filter((candidate) => isActiveHref(candidate, path));
          expect(rawMatches.filter((candidate) => candidate === active[0]).length).toBe(1);
          // Pemenang harus yang terpanjang di antara kandidat (tie → yang pertama).
          const winner = active[0] as string;
          for (const candidate of rawMatches) {
            expect(candidate.split("/").filter(Boolean).length)
              .toBeLessThanOrEqual(winner.split("/").filter(Boolean).length);
          }
        }
      }
    }
  });

  it("dashboardCrumbs memakai match terpanjang (label child benar)", () => {
    const items = INTERNAL_NAV_ENTRIES.filter((e) => !e.hidden && canAccessEntry(HA, e));
    expect(dashboardCrumbs("/dashboard", "/dashboard/staff", items)).toEqual([
      { label: "Nathara SIMRS" },
      { label: "Workspace", href: "/dashboard" },
      { label: "Staf RS" }
    ]);
    const saItems = getNavItems("/system-admin", ["SYSTEM_ADMIN"]);
    expect(dashboardCrumbs("/system-admin", "/system-admin/users", saItems)).toEqual([
      { label: "Nathara SIMRS" },
      { label: "Administrasi Sistem", href: "/system-admin" },
      { label: "Pengguna" }
    ]);
  });
});

describe("DEV-SIMRS-0046 — wiring komponen", () => {
  it("SidebarNav & dashboard-shell memakai resolver SATU pemenang", () => {
    const sidebarNav = read("../src/components/shell/sidebar-nav.tsx");
    expect(sidebarNav).toContain("resolveActiveGroupNavUrl");
    expect(sidebarNav).toContain("item.url === activeUrl");
    expect(sidebarNav).not.toContain("pathname.startsWith");

    const shell = read("../src/components/dashboard-shell.tsx");
    expect(shell).toContain("resolveActiveNavUrl");
    expect(shell).toContain("item.href === activeNavUrl");
    expect(shell).not.toContain("item.href + \"/\"");

    const navMain = read("../src/components/nav-main.tsx");
    const navFlat = read("../src/components/nav-flat.tsx");
    expect(navMain).toContain("resolveActiveNavUrl");
    expect(navFlat).toContain("resolveActiveNavUrl");
  });
});
