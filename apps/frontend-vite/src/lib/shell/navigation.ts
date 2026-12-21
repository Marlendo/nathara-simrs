/**
 * @file navigation.ts
 * @path apps/frontend/src/lib/shell/navigation.ts
 * @description Kamus navigasi shell Nathara SIMRS: 4 grup enterprise, label ID,
 *   breadcrumb, dan label peran. Data murni — TANPA mock, TANPA identitas UUID.
 * @see plan/sa_simrs_0008_audit_ui.md §2, §7 · master prompt §5
 */

import {
  FlaskConical,
  LayoutDashboard,
  Shield,
  Users,
  type LucideIcon
} from "lucide-react";

export const NAV_GROUPS = [
  "Operasional",
  "Master Data",
  "Penunjang Medis",
  "Administrasi"
] as const;

export type NavGroup = (typeof NAV_GROUPS)[number];

export type ShellNavItem = {
  href: string;
  label: string;
  icon: LucideIcon;
  group: NavGroup;
};

export type NavGroupItem = { title: string; url: string };

export type NavGroupData = {
  title: NavGroup;
  icon: LucideIcon;
  items: NavGroupItem[];
};

export type Crumb = { label: string; href?: string };

export const GROUP_ICONS: Record<NavGroup, LucideIcon> = {
  Operasional: LayoutDashboard,
  "Master Data": Users,
  "Penunjang Medis": FlaskConical,
  Administrasi: Shield
};

/**
 * Grupkan item navigasi yang sudah ada ke 4 grup enterprise.
 * Urutan grup mengikuti NAV_GROUPS; urutan item di dalam grup dipertahankan.
 */
export function groupNavItems(items: readonly ShellNavItem[]): NavGroupData[] {
  return NAV_GROUPS.map((title) => ({
    title,
    icon: GROUP_ICONS[title],
    items: items
      .filter((item) => item.group === title)
      .map((item) => ({ title: item.label, url: item.href }))
  })).filter((group) => group.items.length > 0);
}

/**
 * [SA-SIMRS-0025] Sembunyikan grup/item area `/admin` untuk principal non-admin.
 * Murni data — keputusan peran ada di `canShowAdminNav()` (dashboard-routes).
 * Grup lain tidak berubah; grup kosong dibuang.
 */
export function filterAdminNavGroups(
  groups: readonly NavGroupData[],
  allowAdmin: boolean
): NavGroupData[] {
  if (allowAdmin) return groups.map((group) => ({ ...group, items: [...group.items] }));
  return groups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.url.startsWith("/admin"))
    }))
    .filter((group) => group.items.length > 0);
}

/**
 * Route legacy `(app)` — SEMUA route existing dipertahankan apa adanya.
 * Hanya label yang diselaraskan ke bahasa Indonesia.
 */
export const LEGACY_NAV_GROUPS: NavGroupData[] = [
  {
    title: "Operasional",
    icon: GROUP_ICONS.Operasional,
    items: [
      { title: "Dashboard", url: "/dashboard" },
      { title: "Janji Temu", url: "/appointments" },
      { title: "Antrean", url: "/queues" },
      { title: "Tagihan", url: "/billing" }
    ]
  },
  {
    title: "Master Data",
    icon: GROUP_ICONS["Master Data"],
    items: [
      { title: "Pasien", url: "/patients" },
      { title: "Dokter", url: "/doctors" },
      { title: "Obat", url: "/medicines" }
    ]
  },
  {
    title: "Penunjang Medis",
    icon: GROUP_ICONS["Penunjang Medis"],
    items: [
      { title: "Laboratorium", url: "/laboratory" },
      { title: "Radiologi", url: "/radiology" },
      { title: "Berkas", url: "/files" }
    ]
  },
  {
    title: "Administrasi",
    icon: GROUP_ICONS.Administrasi,
    items: [
      { title: "Pengguna & Peran", url: "/admin" },
      { title: "Log Aktivitas", url: "/admin/activity-log" },
      { title: "Backup & Restore", url: "/admin/backup" }
    ]
  }
];

const ROLE_LABELS: Record<string, string> = {
  SYSTEM_ADMIN: "Administrator Sistem",
  HOSPITAL_ADMIN: "Admin Rumah Sakit",
  DOCTOR: "Dokter",
  NURSE: "Perawat",
  CASHIER: "Kasir",
  PHARMACIST: "Apoteker",
  RADIOLOGIST: "Radiolog",
  LAB_ANALYST: "Analis Laboratorium",
  RECEPTIONIST: "Resepsionis",
  PATIENT: "Pasien",
  // Kompatibilitas kunci peran lama yang masih dipakai backend v1.
  admin: "Administrator Sistem",
  doctor: "Dokter",
  staff: "Staf",
  pharmacy: "Apoteker",
  radiology: "Radiolog",
  lab: "Analis Laboratorium",
  cashier: "Kasir",
  patient: "Pasien"
};

/** Label peran untuk user menu — TANPA UUID/token mentah. */
export function roleLabel(roles: readonly string[] | null | undefined): string {
  const list = Array.isArray(roles) ? roles : [];
  for (const role of list) {
    if (ROLE_LABELS[role]) return ROLE_LABELS[role];
  }
  return "Pengguna";
}

const PREFIX_LABELS: Record<string, string> = {
  "/system-admin": "Administrasi Sistem",
  "/hospital-admin": "Administrasi RS",
  "/doctor": "Layanan Dokter",
  "/staff": "Operasional Staf",
  "/patient": "Portal Pasien"
};

const SEGMENT_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  patients: "Pasien",
  doctors: "Dokter",
  appointments: "Janji Temu",
  queues: "Antrean",
  medicines: "Obat",
  laboratory: "Laboratorium",
  radiology: "Radiologi",
  billing: "Tagihan",
  files: "Berkas",
  admin: "Administrasi",
  "activity-log": "Log Aktivitas",
  backup: "Backup & Restore",
  new: "Tambah",
  edit: "Ubah"
};

function isActiveHref(href: string, pathname: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function findNavItem(
  pathname: string,
  groups: readonly NavGroupData[]
): NavGroupItem | undefined {
  let best: NavGroupItem | undefined;
  for (const group of groups) {
    for (const item of group.items) {
      if (isActiveHref(item.url, pathname) && (!best || item.url.length > best.url.length)) {
        best = item;
      }
    }
  }
  return best;
}

/** Breadcrumb area dashboard + halaman aktif (segment dinamis → "Detail", bukan UUID). */
export function dashboardCrumbs(
  prefix: string,
  pathname: string,
  items: readonly ShellNavItem[]
): Crumb[] {
  const crumbs: Crumb[] = [
    { label: "Nathara SIMRS" },
    { label: PREFIX_LABELS[prefix] ?? "Workspace", href: prefix }
  ];
  const active = items.find((item) => isActiveHref(item.href, pathname));
  if (!active || active.href === prefix) return crumbs;
  crumbs.push({ label: active.label });
  if (pathname !== active.href) crumbs.push({ label: "Detail" });
  return crumbs;
}

/** Breadcrumb shell legacy `(app)`. */
export function legacyCrumbs(pathname: string): Crumb[] {
  const segments = pathname.split("/").filter(Boolean);
  const crumbs: Crumb[] = [{ label: "Nathara SIMRS" }];
  if (segments.length === 0) return crumbs;

  const first = segments[0];
  if (!first) return crumbs;
  const group = LEGACY_NAV_GROUPS.find((entry) =>
    entry.items.some((item) => item.url === `/${first}` || item.url.startsWith(`/${first}/`))
  );
  const matched = findNavItem(pathname, LEGACY_NAV_GROUPS);
  crumbs.push({ label: group?.title ?? SEGMENT_LABELS[first] ?? "Workspace" });
  crumbs.push({ label: matched?.title ?? SEGMENT_LABELS[first] ?? "Halaman" });

  if (matched?.url === pathname) return crumbs;
  const matchedDepth = matched ? matched.url.split("/").filter(Boolean).length : 1;
  for (const segment of segments.slice(matchedDepth)) {
    crumbs.push({ label: SEGMENT_LABELS[segment] ?? "Detail" });
  }
  return crumbs;
}
