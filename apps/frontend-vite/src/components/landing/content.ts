/**
 * @file content.ts
 * @path apps/frontend/src/components/landing/content.ts
 * @description Konten statis landing page Nathara SIMRS (Bahasa Indonesia).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import {
  Building2,
  CalendarCheck2,
  ChartNoAxesCombined,
  CreditCard,
  ClipboardList,
  Database,
  FileLock2,
  FlaskConical,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  LockKeyhole,
  Network,
  Pill,
  ReceiptText,
  ScanLine,
  ScrollText,
  ShieldCheck,
  Stethoscope,
  UserCog,
  UserRoundCheck,
  Users,
  type LucideIcon,
} from "lucide-react";

export const LANDING_NAV = [
  { label: "Beranda", href: "#beranda" },
  { label: "Fitur", href: "#fitur" },
  { label: "Modul", href: "#modul" },
  { label: "Keunggulan", href: "#keunggulan" },
  { label: "Tentang Sistem", href: "#tentang-sistem" },
] as const;

export interface Capability {
  number: string;
  title: string;
  description: string;
  icon: LucideIcon;
}

export const LANDING_CAPABILITIES: Capability[] = [
  {
    number: "01",
    title: "Modul Terintegrasi",
    description: "Alur front office hingga klinis berjalan dalam satu sistem.",
    icon: LayoutDashboard,
  },
  {
    number: "02",
    title: "Layanan Medis Terkoneksi",
    description: "Poliklinik, laboratorium, radiologi, dan farmasi saling terhubung.",
    icon: HeartPulse,
  },
  {
    number: "03",
    title: "Data Pasien Tersentral",
    description: "Satu identitas pasien di seluruh titik layanan rumah sakit.",
    icon: Database,
  },
  {
    number: "04",
    title: "Kontrol Akses Berbasis Peran",
    description: "Hak akses mengikuti peran dan tanggung jawab setiap pengguna.",
    icon: ShieldCheck,
  },
];

export interface FeatureModule {
  label: string;
  icon: LucideIcon;
}

export interface FeatureGroup {
  title: string;
  subtitle: string;
  icon: LucideIcon;
  variant: "split" | "rows" | "soft" | "tint";
  modules: FeatureModule[];
}

export const LANDING_FEATURES: FeatureGroup[] = [
  {
    title: "Front Office",
    subtitle: "Satu pintu masuk untuk setiap kunjungan pasien.",
    icon: ClipboardList,
    variant: "split",
    modules: [
      { label: "Pendaftaran", icon: ClipboardList },
      { label: "Antrean", icon: Users },
      { label: "Kunjungan", icon: CalendarCheck2 },
    ],
  },
  {
    title: "Medis",
    subtitle: "Dukungan klinis yang terhubung dengan data pasien.",
    icon: Stethoscope,
    variant: "rows",
    modules: [
      { label: "Poliklinik", icon: Stethoscope },
      { label: "Dokter", icon: UserRoundCheck },
      { label: "Rekam Medis", icon: FileLock2 },
    ],
  },
  {
    title: "Penunjang",
    subtitle: "Layanan diagnostik dan terapi dalam satu alur.",
    icon: FlaskConical,
    variant: "soft",
    modules: [
      { label: "Laboratorium", icon: FlaskConical },
      { label: "Radiologi", icon: ScanLine },
      { label: "Farmasi", icon: Pill },
    ],
  },
  {
    title: "Administrasi",
    subtitle: "Operasional dan pembelajaran dari data yang tersedia.",
    icon: ReceiptText,
    variant: "tint",
    modules: [
      { label: "Billing", icon: ReceiptText },
      { label: "Pembayaran", icon: CreditCard },
      { label: "Laporan", icon: ChartNoAxesCombined },
    ],
  },
];

export interface IntegrationNode {
  label: string;
  x: number;
  y: number;
  icon: LucideIcon;
}

export const LANDING_INTEGRATION_NODES: IntegrationNode[] = [
  { label: "Front Office", x: 12, y: 20, icon: ClipboardList },
  { label: "Poliklinik", x: 50, y: 9, icon: Stethoscope },
  { label: "Laboratorium", x: 88, y: 20, icon: FlaskConical },
  { label: "Radiologi", x: 90, y: 62, icon: ScanLine },
  { label: "Farmasi", x: 78, y: 90, icon: Pill },
  { label: "Billing", x: 22, y: 90, icon: ReceiptText },
  { label: "Manajemen RS", x: 10, y: 62, icon: Building2 },
];

export interface SecurityItem {
  title: string;
  description: string;
  icon: LucideIcon;
}

export const LANDING_SECURITY_ITEMS: SecurityItem[] = [
  {
    title: "SSO Terpusat",
    description: "Satu identitas Nathara untuk masuk ke sistem rumah sakit.",
    icon: KeyRound,
  },
  {
    title: "Kontrol Akses Berbasis Peran",
    description: "Izin akses mengikuti peran pengguna dalam lingkup SIMRS.",
    icon: UserCog,
  },
  {
    title: "Audit Trail",
    description: "Aktivitas penting dicatat untuk keperluan penelusuran.",
    icon: ScrollText,
  },
  {
    title: "Pengguna Tersentral",
    description: "Akun dan peran dikelola dari satu titik administrasi.",
    icon: Network,
  },
  {
    title: "Akses Data Terkontrol",
    description: "Data layanan hanya dapat diakses oleh pihak yang berwenang.",
    icon: LockKeyhole,
  },
];
