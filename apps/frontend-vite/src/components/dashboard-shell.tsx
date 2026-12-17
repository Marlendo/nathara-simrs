/**
 * @file dashboard-shell.tsx
 * @path apps/frontend/src/components/dashboard-shell.tsx
 * @description Shell layout dashboard role-based: sidebar enterprise 4 grup,
 *   header dengan breadcrumb/konteks, bottom-nav mobile. F3: sesi diambil lewat
 *   resolver pintu (SSO dulu, internal untuk operasional), logout per pintu.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  BarChart3,
  BedDouble,
  Building2,
  Calendar,
  ClipboardList,
  Database,
  FlaskConical,
  HeartPulse,
  LayoutDashboard,
  Pill,
  Scan,
  Settings,
  Shield,
  Stethoscope,
  Users,
  Wallet
} from "lucide-react";
import { Link } from "@/lib/navigation";
import { usePathname, useRouter, useSearchParams } from "@/lib/navigation";
import { useEffect, useMemo, useState } from "react";

import { AppSidebar } from "@/components/app-sidebar";
import { MaintenanceBanner } from "@/components/maintenance-banner";
import { AppHeader } from "@/components/shell/app-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { toast } from "@/components/shared/feedback/toast";
import { clearAuthSession, fetchActiveSession, logoutActiveSession } from "@/lib/auth-session";
import { canAccessPath, canShowHospitalAdminNav, resolveLoginPath } from "@/lib/dashboard-routes";
import { displayName } from "@/lib/display-name";
import { roleStore } from "@/lib/role-store";
import {
  dashboardCrumbs,
  groupNavItems,
  roleLabel,
  type ShellNavItem
} from "@/lib/shell/navigation";
import { useSidebarPreference } from "@/lib/shell/sidebar-preference";
import { cn } from "@/lib/utils";

export type NavItem = ShellNavItem;

const ICONS = {
  dashboard: LayoutDashboard,
  users: Users,
  departments: Building2,
  patients: HeartPulse,
  appointments: Calendar,
  queues: ClipboardList,
  billing: Wallet,
  pharmacy: Pill,
  laboratory: FlaskConical,
  radiology: Scan,
  health: Activity,
  backup: Shield,
  settings: Settings,
  soap: Stethoscope
};

export function getNavItems(
  prefix: string,
  roleKeys: readonly string[] | null | undefined,
  ssoPrincipal?: "ADMIN_SSO" | "STANDARD"
): NavItem[] {
  // [DEV-SIMRS-0031] Jangan tampilkan link mati area rumah sakit untuk
  // ADMIN_SSO — router guard sudah memantulkannya ke /system-admin.
  if (prefix === "/hospital-admin" && !canShowHospitalAdminNav(ssoPrincipal)) {
    return [];
  }
  // roleKeys bisa belum ada (useQuery belum selesai / 401) — guard sebelum .some.
  const roles = Array.isArray(roleKeys) ? roleKeys : [];
  const base = `${prefix}`;
  const items: NavItem[] = [
    { href: base, label: "Ringkasan", icon: ICONS.dashboard, group: "Operasional" }
  ];

  if (prefix === "/system-admin") {
    return [
      ...items,
      {
        href: `${base}/users`,
        label: "Pengguna",
        icon: ICONS.users,
        group: "Master Data"
      },
      {
        href: `${base}/hospitals`,
        label: "Rumah Sakit",
        icon: ICONS.departments,
        group: "Master Data"
      },
      {
        href: `${base}/logs/system`,
        label: "Log Sistem",
        icon: Activity,
        group: "Administrasi"
      },
      {
        href: `${base}/logs/audit`,
        label: "Log Audit",
        icon: ClipboardList,
        group: "Administrasi"
      },
      {
        href: `${base}/health`,
        label: "Kesehatan Sistem",
        icon: ICONS.health,
        group: "Administrasi"
      },
      {
        href: `${base}/backup`,
        label: "Backup & Restore",
        icon: ICONS.backup,
        group: "Administrasi"
      },
      {
        href: `${base}/settings`,
        label: "Pengaturan",
        icon: ICONS.settings,
        group: "Administrasi"
      }
    ];
  }

  if (prefix === "/hospital-admin") {
    return [
      ...items,
      {
        href: `${base}/visits`,
        label: "Kunjungan (3 Jalur)",
        icon: ICONS.patients,
        group: "Operasional"
      },
      {
        href: `${base}/rooms`,
        label: "Ruang & Bed",
        icon: BedDouble,
        group: "Operasional"
      },
      {
        href: `${base}/occupancy`,
        label: "Penempatan",
        icon: ClipboardList,
        group: "Operasional"
      },
      {
        href: `${base}/staff`,
        label: "Pengguna",
        icon: ICONS.users,
        group: "Master Data"
      },
      {
        href: `${base}/departments`,
        label: "Departemen",
        icon: ICONS.departments,
        group: "Master Data"
      },
      // [F2 / AC-1] Master Penjamin (admin RS).
      {
        href: `${base}/guarantors`,
        label: "Penjamin",
        icon: Shield,
        group: "Master Data"
      },
      {
        href: `${base}/reports/daily`,
        label: "Laporan",
        icon: ClipboardList,
        group: "Administrasi"
      },
      // [F7 / AC-2, AC-3] Dashboard Mutu + matriks peran klinis.
      {
        href: `${base}/quality`,
        label: "Dashboard Mutu",
        icon: Activity,
        group: "Administrasi"
      },
      // [F8] Analitik keputusan (dari data mart) + observabilitas ETL.
      {
        href: `${base}/analytics`,
        label: "Analitik & Keputusan",
        icon: BarChart3,
        group: "Administrasi"
      },
      {
        href: `${base}/etl`,
        label: "ETL / Data Mart",
        icon: Database,
        group: "Administrasi"
      },
      {
        href: `${base}/role-matrix`,
        label: "Matriks Peran",
        icon: Shield,
        group: "Administrasi"
      },
      // [SA-SIMRS-0024] Ketersediaan peran RS — dikelola HOSPITAL_ADMIN.
      {
        href: `${base}/roles`,
        label: "Peran RS",
        icon: Shield,
        group: "Administrasi"
      },
      {
        href: `${base}/settings`,
        label: "Profil Saya",
        icon: ICONS.settings,
        group: "Administrasi"
      }
    ];
  }

  if (prefix === "/doctor") {
    return [
      ...items,
      {
        href: `${base}/patients`,
        label: "Pasien",
        icon: ICONS.patients,
        group: "Operasional"
      },
      {
        href: `${base}/schedule`,
        label: "Jadwal",
        icon: ICONS.appointments,
        group: "Operasional"
      },
      {
        href: `${base}/history`,
        label: "Riwayat",
        icon: ClipboardList,
        group: "Penunjang Medis"
      }
    ];
  }

  if (prefix === "/staff") {
    const staffNav: NavItem[] = [...items];
    // [F3 / AC-1] Satu layar order bersama untuk Lab/Radio/Konsultasi/Tindakan.
    staffNav.push({
      href: `${base}/orders`,
      label: "Order Bersama",
      icon: ClipboardList,
      group: "Operasional"
    });
    // [F4 / AC-1..4] Validasi hasil Lab/Radio — rantai Input→Validasi→Tersedia.
    staffNav.push({
      href: `${base}/results/validation`,
      label: "Validasi Hasil",
      icon: ClipboardList,
      group: "Penunjang Medis"
    });
    // [F7 / AC-1] M9 penunjang "Lainnya" — kategori ekstensibel tanpa kode baru.
    staffNav.push({
      href: `${base}/other-support`,
      label: "Penunjang Lainnya",
      icon: FlaskConical,
      group: "Penunjang Medis"
    });
    if (roles.some((r) => ["RECEPTIONIST", "staff"].includes(r))) {
      staffNav.push(
        {
          href: `${base}/registration`,
          label: "Pendaftaran",
          icon: ICONS.patients,
          group: "Operasional"
        },
        {
          href: `${base}/queue`,
          label: "Antrean",
          icon: ICONS.queues,
          group: "Operasional"
        },
        {
          href: `${base}/appointments`,
          label: "Janji Temu",
          icon: ICONS.appointments,
          group: "Operasional"
        }
      );
    }
    if (roles.some((r) => ["CASHIER", "cashier"].includes(r))) {
      staffNav.push({
        href: `${base}/billing`,
        label: "Tagihan",
        icon: ICONS.billing,
        group: "Operasional"
      });
    }
    if (roles.some((r) => ["PHARMACIST", "pharmacy"].includes(r))) {
      staffNav.push({
        href: `${base}/pharmacy/orders`,
        label: "Farmasi",
        icon: ICONS.pharmacy,
        group: "Penunjang Medis"
      });
    }
    if (roles.some((r) => ["LAB_ANALYST", "lab"].includes(r))) {
      staffNav.push({
        href: `${base}/laboratory/orders`,
        label: "Laboratorium",
        icon: ICONS.laboratory,
        group: "Penunjang Medis"
      });
    }
    if (roles.some((r) => ["RADIOLOGIST", "radiology"].includes(r))) {
      staffNav.push({
        href: `${base}/radiology/orders`,
        label: "Radiologi",
        icon: ICONS.radiology,
        group: "Penunjang Medis"
      });
    }
    if (roles.some((r) => ["NURSE"].includes(r))) {
      staffNav.push({
        href: `${base}/nursing`,
        label: "Keperawatan",
        icon: ICONS.soap,
        group: "Operasional"
      });
    }
    return staffNav;
  }

  if (prefix === "/patient") {
    return [
      { href: base, label: "Ringkasan", icon: ICONS.dashboard, group: "Operasional" },
      {
        href: `${base}/appointments`,
        label: "Jadwal Berobat",
        icon: ICONS.appointments,
        group: "Operasional"
      },
      {
        href: `${base}/medical-records`,
        label: "Riwayat Kunjungan",
        icon: ICONS.soap,
        group: "Penunjang Medis"
      },
      {
        href: `${base}/lab-results`,
        label: "Hasil Lab",
        icon: ICONS.laboratory,
        group: "Penunjang Medis"
      },
      {
        href: `${base}/billing`,
        label: "Tagihan",
        icon: ICONS.billing,
        group: "Operasional"
      },
      {
        href: `${base}/profile`,
        label: "Profil",
        icon: ICONS.settings,
        group: "Administrasi"
      }
    ];
  }

  return items;
}

type DashboardShellProps = {
  children: React.ReactNode;
  prefix: string;
  title?: string;
};

export function DashboardShell({ children, prefix, title }: DashboardShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const search = useSearchParams().toString();
  // DEV-SIMRS-0023: pertahankan halaman tujuan (pathname + search) saat guard
  // memantul ke /login — pkce.safeNext tetap memvalidasi sebelum dipakai callback.
  const nextPath = search ? `${pathname}?${search}` : pathname;
  const isPatientArea = prefix.startsWith("/patient");
  const [isHydrated, setIsHydrated] = useState(false);
  const sidebar = useSidebarPreference();

  useEffect(() => {
    // Cookie sesi `simrs_sso` httpOnly — tidak bisa dibaca/dicek dari JS.
    // Middleware + backend `/v1/auth/me` adalah otoritas; jangan pakai token stub (DEV-SIMRS-0010).
    setIsHydrated(true);
  }, []);

  const me = useQuery({
    queryKey: ["auth-me"],
    // F3: /system-admin SSO-only; grup operasional boleh sesi internal staff.
    queryFn: () => fetchActiveSession(prefix === "/system-admin"),
    retry: false,
    enabled: isHydrated,
    staleTime: 0,
    refetchOnMount: "always"
  });

  useEffect(() => {
    if (!me.isError) return;
    clearAuthSession();
    router.replace(
      resolveLoginPath(me.data?.roles ?? [], { preferPatient: isPatientArea }),
      { next: nextPath }
    );
  }, [me.isError, me.data?.roles, router, isPatientArea, nextPath]);

  useEffect(() => {
    if (!me.isSuccess || me.isFetching || !me.data) return;
    roleStore.setRoles(me.data.roles);
    if (
      !canAccessPath(
        me.data.roles ?? [],
        pathname,
        me.data.ssoPrincipal === "ADMIN_SSO"
      )
    ) {
      // [DEV-SIMRS-0031] ADMIN_SSO yang (melalui jalur mana pun) sampai ke shell
      // area rumah sakit dipantulkan ke /system-admin, bukan 403 umum /login.
      if (prefix === "/hospital-admin" && me.data.ssoPrincipal === "ADMIN_SSO") {
        router.replace("/system-admin");
        return;
      }
      router.replace(
        resolveLoginPath(me.data.roles ?? [], { preferPatient: isPatientArea }),
        { next: nextPath }
      );
    }
  }, [me.isSuccess, me.isFetching, me.data, pathname, nextPath, router, isPatientArea, prefix]);

  const navItems = useMemo(
    () => (me.data ? getNavItems(prefix, me.data.roles, me.data.ssoPrincipal) : []),
    [me.data, prefix]
  );

  const crumbs = useMemo(() => {
    const result = dashboardCrumbs(prefix, pathname, navItems);
    if (title && result.length === 2) result.push({ label: title });
    return result;
  }, [navItems, pathname, prefix, title]);

  const sidebarGroups = useMemo(() => groupNavItems(navItems), [navItems]);

  const queryClient = useQueryClient();
  const handleLogout = () => {
    // SA-SIMRS-0014: POST logout dulu → cookie httpOnly dihapus BE → baru redirect.
    void logoutActiveSession(queryClient).then((ok) => {
      if (!ok) {
        toast.error("Logout gagal — sesi masih aktif. Coba lagi.");
        return;
      }
      router.replace(isPatientArea ? "/patient-login" : "/login");
    });
  };

  if (!isHydrated || !sidebar.ready) return null;

  if (me.isLoading) {
    return (
      <div className="p-6">
        <LoadingState label="Memuat dashboard…" />
      </div>
    );
  }

  if (me.isError || !me.data) {
    return (
      <div className="p-6">
        <ErrorState message="Sesi berakhir, mengalihkan ke halaman masuk…" />
      </div>
    );
  }

  const context = [me.data.department?.name, me.data.hospital?.name]
    .filter(Boolean)
    .join(" · ");

  return (
    <SidebarProvider key={sidebar.storageKey} defaultOpen={sidebar.defaultOpen}>
      <AppSidebar
        user={{ name: displayName(me.data), role: roleLabel(me.data.roles) }}
        onLogout={handleLogout}
        groups={sidebarGroups}
      />
      <SidebarInset>
        <MaintenanceBanner roles={me.data.roles} />
        <AppHeader
          crumbs={crumbs}
          user={{ name: displayName(me.data), role: roleLabel(me.data.roles), context }}
          onLogout={handleLogout}
        />
        <main className="min-w-0 p-4 pb-20 md:p-6 md:pb-6">{children}</main>
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-background/95 backdrop-blur md:hidden">
          <div className="flex items-stretch justify-around">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href || pathname.startsWith(item.href + "/");
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex flex-1 flex-col items-center gap-1 py-2 text-[10px]",
                    active ? "text-primary" : "text-muted-foreground"
                  )}
                >
                  <Icon className="h-5 w-5" />
                  <span className="truncate px-1">{item.label}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      </SidebarInset>
    </SidebarProvider>
  );
}
