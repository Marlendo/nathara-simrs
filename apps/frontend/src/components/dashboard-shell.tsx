"use client";


/**
 * @file dashboard-shell.tsx
 * @path apps/frontend/src/components/dashboard-shell.tsx
 * @description Shell layout dashboard role-based dengan sidebar navigasi.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { useQuery } from "@tanstack/react-query";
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
  LogOut,
  Pill,
  Scan,
  Settings,
  Shield,
  Stethoscope,
  Users,
  Wallet,
  type LucideIcon
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { AppSidebar } from "@/components/app-sidebar";
import { MaintenanceBanner } from "@/components/maintenance-banner";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { ErrorBlock, LoadingBlock } from "@/components/ui/state-block";
import { clearAuthSession } from "@/lib/auth-session";
import { canAccessPath, resolveLoginPath } from "@/lib/dashboard-routes";
import { roleStore } from "@/lib/role-store";
import { fetchMe } from "@/lib/simrs-api";
import { cn } from "@/lib/utils";

export type NavItem = { href: string; label: string; icon: LucideIcon };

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
  roleKeys: readonly string[] | null | undefined
): NavItem[] {
  // roleKeys bisa belum ada (useQuery belum selesai / 401) — guard sebelum .some.
  const roles = Array.isArray(roleKeys) ? roleKeys : [];
  const base = `${prefix}`;
  const items: NavItem[] = [{ href: base, label: "Overview", icon: ICONS.dashboard }];

  if (prefix === "/system-admin") {
    return [
      ...items,
      { href: `${base}/users`, label: "Users", icon: ICONS.users },
      { href: `${base}/logs/system`, label: "System Logs", icon: Activity },
      { href: `${base}/logs/audit`, label: "Audit Logs", icon: ClipboardList },
      { href: `${base}/health`, label: "Health", icon: ICONS.health },
      { href: `${base}/backup`, label: "Backup", icon: ICONS.backup },
      { href: `${base}/settings`, label: "Settings", icon: ICONS.settings }
    ];
  }

  if (prefix === "/hospital-admin") {
    return [
      ...items,
      { href: `${base}/visits`, label: "Kunjungan (3 Jalur)", icon: ICONS.patients },
      { href: `${base}/rooms`, label: "Ruang & Bed", icon: BedDouble },
      { href: `${base}/occupancy`, label: "Penempatan", icon: ClipboardList },
      { href: `${base}/staff`, label: "Pengguna", icon: ICONS.users },
      { href: `${base}/departments`, label: "Departemen", icon: ICONS.departments },
      // [F2 / AC-1] Master Penjamin (admin RS).
      { href: `${base}/guarantors`, label: "Penjamin", icon: Shield },
      { href: `${base}/reports/daily`, label: "Laporan", icon: ClipboardList },
      // [F7 / AC-2, AC-3] Dashboard Mutu + matriks peran klinis.
      { href: `${base}/quality`, label: "Dashboard Mutu", icon: Activity },
      // [F8] Analitik keputusan (dari data mart) + observabilitas ETL.
      { href: `${base}/analytics`, label: "Analitik & Keputusan", icon: BarChart3 },
      { href: `${base}/etl`, label: "ETL / Data Mart", icon: Database },
      { href: `${base}/role-matrix`, label: "Matriks Peran", icon: Shield },
      { href: `${base}/settings`, label: "Profil Saya", icon: ICONS.settings }
    ];
  }

  if (prefix === "/doctor") {
    return [
      ...items,
      { href: `${base}/patients`, label: "Patients", icon: ICONS.patients },
      { href: `${base}/schedule`, label: "Schedule", icon: ICONS.appointments },
      { href: `${base}/history`, label: "History", icon: ClipboardList }
    ];
  }

  if (prefix === "/staff") {
    const staffNav: NavItem[] = [...items];
    // [F3 / AC-1] Satu layar order bersama untuk Lab/Radio/Konsultasi/Tindakan.
    staffNav.push({ href: `${base}/orders`, label: "Order Bersama", icon: ClipboardList });
    // [F4 / AC-1..4] Validasi hasil Lab/Radio — rantai Input→Validasi→Tersedia.
    staffNav.push({ href: `${base}/results/validation`, label: "Validasi Hasil", icon: ClipboardList });
    // [F7 / AC-1] M9 penunjang "Lainnya" — kategori ekstensibel tanpa kode baru.
    staffNav.push({ href: `${base}/other-support`, label: "Penunjang Lainnya", icon: FlaskConical });
    if (roles.some((r) => ["RECEPTIONIST", "staff"].includes(r))) {
      staffNav.push(
        { href: `${base}/registration`, label: "Registration", icon: ICONS.patients },
        { href: `${base}/queue`, label: "Queue", icon: ICONS.queues },
        { href: `${base}/appointments`, label: "Appointments", icon: ICONS.appointments }
      );
    }
    if (roles.some((r) => ["CASHIER", "cashier"].includes(r))) {
      staffNav.push({ href: `${base}/billing`, label: "Billing", icon: ICONS.billing });
    }
    if (roles.some((r) => ["PHARMACIST", "pharmacy"].includes(r))) {
      staffNav.push({ href: `${base}/pharmacy/orders`, label: "Pharmacy", icon: ICONS.pharmacy });
    }
    if (roles.some((r) => ["LAB_ANALYST", "lab"].includes(r))) {
      staffNav.push({ href: `${base}/laboratory/orders`, label: "Laboratory", icon: ICONS.laboratory });
    }
    if (roles.some((r) => ["RADIOLOGIST", "radiology"].includes(r))) {
      staffNav.push({ href: `${base}/radiology/orders`, label: "Radiology", icon: ICONS.radiology });
    }
    if (roles.some((r) => ["NURSE"].includes(r))) {
      staffNav.push({ href: `${base}/nursing`, label: "Nursing", icon: ICONS.soap });
    }
    return staffNav;
  }

  if (prefix === "/patient") {
    return [
      { href: base, label: "Ringkasan", icon: ICONS.dashboard },
      { href: `${base}/appointments`, label: "Jadwal Berobat", icon: ICONS.appointments },
      { href: `${base}/medical-records`, label: "Riwayat Kunjungan", icon: ICONS.soap },
      { href: `${base}/lab-results`, label: "Hasil Lab", icon: ICONS.laboratory },
      { href: `${base}/billing`, label: "Tagihan", icon: ICONS.billing },
      { href: `${base}/profile`, label: "Profil", icon: ICONS.settings }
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
  const isPatientArea = prefix.startsWith("/patient");
  const [isHydrated, setIsHydrated] = useState(false);

  useEffect(() => {
    // Cookie sesi `simrs_sso` httpOnly — tidak bisa dibaca/dicek dari JS.
    // Middleware + backend `/v1/auth/me` adalah otoritas; jangan pakai token stub (DEV-SIMRS-0010).
    setIsHydrated(true);
  }, []);

  const me = useQuery({
    queryKey: ["auth-me"],
    queryFn: fetchMe,
    retry: false,
    enabled: isHydrated,
    staleTime: 0,
    refetchOnMount: "always"
  });

  useEffect(() => {
    if (!me.isError) return;
    clearAuthSession();
    router.replace(resolveLoginPath(me.data?.roles ?? [], { preferPatient: isPatientArea }));
  }, [me.isError, me.data?.roles, router, isPatientArea]);

  useEffect(() => {
    if (!me.isSuccess || me.isFetching || !me.data) return;
    roleStore.setRoles(me.data.roles);
    if (!canAccessPath(me.data.roles ?? [], pathname)) {
      router.replace(resolveLoginPath(me.data.roles ?? [], { preferPatient: isPatientArea }));
    }
  }, [me.isSuccess, me.isFetching, me.data, pathname, router, isPatientArea]);

  const navItems = useMemo(
    () => (me.data ? getNavItems(prefix, me.data.roles) : []),
    [me.data, prefix]
  );

  const pageTitle = useMemo(() => {
    const item = navItems.find((n) => n.href === pathname);
    return item?.label ?? title ?? "Nathara SIMRS";
  }, [navItems, pathname, title]);

  const handleLogout = () => {
    clearAuthSession();
    router.replace(isPatientArea ? "/patient-login" : "/login");
  };

  if (!isHydrated) return null;

  if (me.isLoading) {
    return (
      <div className="p-6">
        <LoadingBlock label="Memuat dashboard..." />
      </div>
    );
  }

  if (me.isError || !me.data) {
    return (
      <div className="p-6">
        <ErrorBlock message="Sesi berakhir, mengalihkan ke login..." />
      </div>
    );
  }

  const sidebarNav = navItems.map((item) => ({
    title: item.label,
    url: item.href,
    icon: item.icon
  }));

  return (
    <SidebarProvider>
      <AppSidebar
        user={{ name: me.data.name, email: me.data.email }}
        onLogout={handleLogout}
        navItems={sidebarNav}
      />
      <SidebarInset>
        <MaintenanceBanner roles={me.data.roles} />
        <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center gap-2 border-b bg-background/95 px-4 backdrop-blur md:px-6">
          <SidebarTrigger className="-ml-1 md:hidden" />
          <Separator orientation="vertical" className="mr-2 hidden h-4 md:block" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{pageTitle}</p>
            <p className="truncate text-xs text-muted-foreground">{me.data.name}</p>
          </div>
          <ThemeToggle />
          <Button variant="ghost" size="sm" className="hidden md:flex" onClick={handleLogout}>
            <LogOut className="mr-2 h-4 w-4" />
            Keluar
          </Button>
        </header>
        <main className="min-w-0 p-4 pb-20 md:p-6 md:pb-6">{children}</main>
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t bg-background/95 backdrop-blur md:hidden">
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
