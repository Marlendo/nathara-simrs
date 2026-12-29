/**
 * @file registry.ts — [SA-SIMRS-0026 / FASE A] SATU sumber kebenaran navigasi.
 * @path apps/frontend-vite/src/lib/nav/registry.ts
 * @description Registry izin yang dipakai BERSAMA oleh sidebar (app-layout) dan
 *   guard route-level (`requireEntry` di router.tsx). Menyembunyikan menu BUKAN
 *   otorisasi — guard memakai fungsi murni yang sama (default deny).
 *
 *   Addendum security 1ac39e8 F-1: field `phase` WAJIB dipakai oleh
 *   `canAccessEntry`, `buildNavGroups`, dan test. Registry FASE A HANYA berisi
 *   entri `phase="A"` — entri B/C tidak boleh termuat di build ini (cegah menu
 *   ke halaman yang belum ada / 401 storm).
 *
 *   [SA-SIMRS-0033] Entri `visits` direstorasi phase A (pintu internal `/visits`,
 *   permission `visits.read`); 5 halaman lain tetap terhapus.
 *
 *   Aturan `door` (addendum F-3): `internal` hanya untuk principal internal;
 *   `sso` hanya untuk `ADMIN_SSO`; `any` untuk keduanya (tetap butuh izin).
 *   Wildcard `*` milik `ADMIN_SSO` TIDAK membuka halaman `door="internal"`.
 *
 *   Addendum PM 2026-12-22: area hospital admin = `/dashboard/*` SAJA.
 *   `buildNavGroups()` (nav internal, dipakai app-layout) TIDAK PERNAH
 *   menampilkan entri `door="sso"` —Registry internal hanya any/internal.
 *   `/dashboard` tidak cross-link ke `/system-admin`. Entri `sso` tetap ada di
 *   `NAV_REGISTRY` untuk GUARD route-level `/admin`, `/system-admin`, `/users`
 *   (SYSTEM_ADMIN), bukan untuk ditampilkan di sidebar area internal.
 */
import {
  Activity,
  Building2,
  Calendar,
  CalendarClock,
  ClipboardList,
  Database,
  FileText,
  FlaskConical,
  LayoutDashboard,
  Pill,
  Scan,
  Settings,
  Shield,
  Stethoscope,
  Users,
  Wallet,
  type LucideIcon
} from "lucide-react";

import { NAV_GROUPS, groupNavItems, type NavGroupData } from "@/lib/shell/navigation";
import type { AuthUser } from "@/lib/types";

export type NavDoor = "internal" | "sso" | "any";
export type NavGroupTitle = (typeof NAV_GROUPS)[number];
export type NavPhase = "A" | "B" | "C";

/** Fase aktif CR ini. Diubah hanya lewat CR FASE B/C yang sudah disetujui. */
export const ACTIVE_PHASE: NavPhase = "A";

export type NavEntry = {
  id: string;
  href: string;
  label: string;
  group: NavGroupTitle;
  icon: LucideIcon;
  door: NavDoor;
  /** AND — semua izin wajib ada. Kosong = tidak perlu izin tambahan. */
  permissions?: readonly string[];
  /** OR — hanya dipakai bila tidak ada izin tunggal yang adil. */
  anyOf?: readonly string[];
  /** AND — role eksplisit wajib ada (F-2: hospital-profile = HOSPITAL_ADMIN). */
  roles?: readonly string[];
  /** Fase pengiriman. WAJIB "A" untuk termuat di build ini. */
  phase: NavPhase;
  /** Entri guard-only (mis. `/patients/new`) tidak ditampilkan di sidebar. */
  hidden?: boolean;
};

/** Principal minimum yang dibutuhkan guard/nav — tanpa data sensitif lain. */
export type MeView = Pick<AuthUser, "permissions" | "ssoPrincipal" | "roles">;

/**
 * SSOT FASE A. Hanya entri phase="A". [SA-SIMRS-0033] Halaman Kunjungan
 * (`visits` + detail/closure/resume) direstorasi; ruang, penempatan, penjamin,
 * mutu, analitik tetap DIHAPUS TOTAL (addendum PM 2026-12-22 / DEV-0043).
 */
export const NAV_REGISTRY: readonly NavEntry[] = [
  // Operasional
  { id: "dashboard", href: "/dashboard", label: "Ringkasan", group: "Operasional", icon: LayoutDashboard, door: "any", phase: "A" },
  { id: "appointments", href: "/appointments", label: "Janji Temu", group: "Operasional", icon: Calendar, door: "any", permissions: ["appointments.read"], phase: "A" },
  { id: "queues", href: "/queues", label: "Antrean", group: "Operasional", icon: ClipboardList, door: "any", permissions: ["queues.read"], phase: "A" },
  { id: "visits", href: "/dashboard/visits", label: "Kunjungan", group: "Operasional", icon: CalendarClock, door: "any", permissions: ["visits.read"], phase: "A" },
  { id: "billing", href: "/billing", label: "Tagihan", group: "Operasional", icon: Wallet, door: "any", permissions: ["billing.read"], phase: "A" },
  // Master Data
  { id: "patients", href: "/patients", label: "Pasien", group: "Master Data", icon: Activity, door: "any", permissions: ["patients.read"], phase: "A" },
  { id: "patients-new", href: "/patients/new", label: "Tambah Pasien", group: "Master Data", icon: Users, door: "any", permissions: ["patients.write"], phase: "A", hidden: true },
  { id: "patients-edit", href: "/patients/$id/edit", label: "Ubah Pasien", group: "Master Data", icon: Users, door: "any", permissions: ["patients.write"], phase: "A", hidden: true },
  { id: "doctors", href: "/doctors", label: "Dokter", group: "Master Data", icon: Stethoscope, door: "any", permissions: ["doctors.read"], phase: "A" },
  { id: "medicines", href: "/medicines", label: "Obat", group: "Master Data", icon: Pill, door: "any", permissions: ["medicines.read"], phase: "A" },
  { id: "departments", href: "/dashboard/departments", label: "Departemen", group: "Master Data", icon: Building2, door: "any", permissions: ["departments.read"], phase: "A" },
  // [SA-SIMRS-0028] staff = HOSPITAL_ADMIN saja (departments dipertahankan sesuai keputusan human).
  { id: "staff", href: "/dashboard/staff", label: "Staf RS", group: "Master Data", icon: Users, door: "internal", permissions: ["users.read"], roles: ["HOSPITAL_ADMIN"], phase: "A" },
  // Penunjang Medis
  { id: "laboratory", href: "/laboratory", label: "Laboratorium", group: "Penunjang Medis", icon: FlaskConical, door: "any", permissions: ["laboratory.read"], phase: "A" },
  { id: "radiology", href: "/radiology", label: "Radiologi", group: "Penunjang Medis", icon: Scan, door: "any", permissions: ["radiology.read"], phase: "A" },
  { id: "files", href: "/files", label: "Berkas", group: "Penunjang Medis", icon: FileText, door: "any", permissions: ["files.read"], phase: "A" },
  // Administrasi
  { id: "reports-daily", href: "/dashboard/reports/daily", label: "Laporan Harian", group: "Administrasi", icon: ClipboardList, door: "any", permissions: ["reports.read"], phase: "A" },
  // [SA-SIMRS-0027 / sec F-1] halaman akun lama dipertahankan (guard tetap),
  // disembunyikan dari sidebar; tautan "Kelola akun saya" ada di Profil RS.
  { id: "profile", href: "/dashboard/profile", label: "Akun Saya", group: "Administrasi", icon: Settings, door: "internal", phase: "A", hidden: true },
  { id: "hospital-profile", href: "/dashboard/hospital-profile", label: "Profil Rumah Sakit", group: "Administrasi", icon: Building2, door: "internal", permissions: ["hospitals.read"], roles: ["HOSPITAL_ADMIN"], phase: "A" },
  { id: "admin", href: "/admin", label: "Pengguna & Peran", group: "Administrasi", icon: Users, door: "sso", permissions: ["users.read"], phase: "A" },
  { id: "admin-activity-log", href: "/admin/activity-log", label: "Log Aktivitas", group: "Administrasi", icon: Activity, door: "sso", permissions: ["audit.read"], phase: "A" },
  { id: "admin-backup", href: "/admin/backup", label: "Backup & Restore", group: "Administrasi", icon: Database, door: "sso", permissions: ["backup.create"], phase: "A" },
  { id: "system-admin", href: "/system-admin", label: "Administrasi Sistem", group: "Administrasi", icon: Shield, door: "sso", phase: "A" }
];

export const NAV_BY_ID: Readonly<Record<string, NavEntry>> = Object.freeze(
  NAV_REGISTRY.reduce<Record<string, NavEntry>>((acc, entry) => {
    acc[entry.id] = entry;
    return acc;
  }, {})
);

/** `*` hanya mungkin berasal dari principal kanonis SSO (`/v1/auth/me`). */
export function hasPermission(me: MeView, key: string): boolean {
  const permissions = Array.isArray(me.permissions) ? me.permissions : [];
  return permissions.includes("*") || permissions.includes(key);
}

/**
 * Satu-satunya predicate akses — dipakai sidebar DAN guard. Phase yang bukan
 * aktif SELALU ditolak (addendum F-1), termasuk entri B/C yang disisipkan kelak.
 */
export function canAccessEntry(me: MeView, entry: NavEntry | undefined): boolean {
  if (!entry || entry.phase !== ACTIVE_PHASE) return false;
  const isSso = me.ssoPrincipal === "ADMIN_SSO";
  if (entry.door === "sso" && !isSso) return false;
  if (entry.door === "internal" && isSso) return false;
  if (entry.permissions && !entry.permissions.every((key) => hasPermission(me, key))) return false;
  if (entry.anyOf && !entry.anyOf.some((key) => hasPermission(me, key))) return false;
  // F-2: constraint role eksplisit (AND), tanpa mengabaikan door/permission.
  if (entry.roles && !entry.roles.every((role) => Array.isArray(me.roles) && me.roles.includes(role))) {
    return false;
  }
  return true;
}

/**
 * NAVIGASI INTERNAL (area `/dashboard`). Entri `door="sso"` SENGAJA tidak
 * masuk — area hospital admin = `/dashboard` saja dan `/dashboard` tidak
 * cross-link ke `/system-admin` (addendum PM 2026-12-22). Guard route SSO
 * tetap memakai `NAV_BY_ID` (lihat `requireEntry`/`requireSsoSession`).
 */
export const INTERNAL_NAV_ENTRIES: readonly NavEntry[] = NAV_REGISTRY.filter(
  (entry) => entry.door !== "sso"
);

/**
 * Sidebar internal: hanya entri any/internal aktif, tampil, dan lolos
 * `canAccessEntry`. Mengembalikan struktur grup yang dipakai `AppSidebar`
 * (tanpa data sensitif). TIDAK pernah memuat entri `door="sso"`.
 */
export function buildNavGroups(me: MeView): NavGroupData[] {
  const items = INTERNAL_NAV_ENTRIES.filter((entry) => !entry.hidden && canAccessEntry(me, entry)).map(
    (entry) => ({ href: entry.href, label: entry.label, icon: entry.icon, group: entry.group })
  );
  return groupNavItems(items);
}
