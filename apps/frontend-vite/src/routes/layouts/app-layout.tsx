/**
 * @file layout.tsx
 * @path apps/frontend/src/app/(app)/layout.tsx
 * @description Layout legacy `(app)`: shell enterprise + guard SSO existing.
 *   Route dan permission TIDAK diubah.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter } from "@/lib/navigation";
import { useEffect, useMemo, useState } from "react";

import { AppSidebar } from "@/components/app-sidebar";
import { AppHeader } from "@/components/shell/app-header";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { ErrorState, LoadingState } from "@/components/shared/feedback";
import { toast } from "@/components/shared/feedback/toast";
import { clearAuthSession, logoutActiveSession } from "@/lib/auth-session";
import { canShowAdminNav, resolveDashboardPath } from "@/lib/dashboard-routes";
import { displayName } from "@/lib/display-name";
import { hasPatientRole } from "@/lib/role-utils";
import {
  filterAdminNavGroups,
  LEGACY_NAV_GROUPS,
  legacyCrumbs,
  roleLabel
} from "@/lib/shell/navigation";
import { useSidebarPreference } from "@/lib/shell/sidebar-preference";
import { useAuthMe } from "@/lib/use-auth-me";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const [isHydrated, setIsHydrated] = useState(false);
  const sidebar = useSidebarPreference();

  const crumbs = useMemo(() => legacyCrumbs(pathname), [pathname]);

  const queryClient = useQueryClient();
  const handleLogout = () => {
    // SA-SIMRS-0014: POST logout dulu → cookie httpOnly dihapus BE → baru redirect.
    void logoutActiveSession(queryClient).then((ok) => {
      if (!ok) {
        toast.error("Logout gagal — sesi masih aktif. Coba lagi.");
        return;
      }
      router.replace("/login");
    });
  };

  useEffect(() => {
    // Guard sesi ada di middleware (cookie httpOnly `simrs_sso`) + backend `/v1/auth/me`.
    // TIDAK ada token yang bisa dibaca JS — `authStore.getAccessToken()` selalu null
    // dan memaksa router.replace("/login") walau cookie SSO sudah valid (DEV-SIMRS-0010).
    setIsHydrated(true);
  }, []);

  // SA-0025: satu sumber auth-me, staleTime 60s — tidak 4 query duplikat.
  const me = useAuthMe();
  // SA-0025: menu /admin (endpoint SSO-only) tidak ditampilkan untuk principal
  // internal/HOSPITAL_ADMIN — mencegah user masuk ke halaman yang pasti 401.
  const navGroups = useMemo(
    () => filterAdminNavGroups(LEGACY_NAV_GROUPS, canShowAdminNav(me.data?.ssoPrincipal)),
    [me.data?.ssoPrincipal]
  );

  useEffect(() => {
    if (!me.isError) return;
    clearAuthSession();
    router.replace("/login");
  }, [me.isError, router]);

  useEffect(() => {
    if (!me.data) return;
    if (hasPatientRole(me.data.roles)) {
      router.replace(resolveDashboardPath(me.data.roles));
    }
  }, [me.data, router]);

  if (!isHydrated || !sidebar.ready) return null;

  if (me.isLoading) {
    return (
      <div className="p-6">
        <LoadingState label="Memuat workspace…" />
      </div>
    );
  }

  if (me.isError) {
    return (
      <div className="p-6">
        <ErrorState message="Sesi berakhir, mengalihkan ke halaman masuk…" />
      </div>
    );
  }

  if (!me.data) {
    return null;
  }

  if (hasPatientRole(me.data.roles)) {
    return null;
  }

  const currentUser = me.data;
  const role = roleLabel(currentUser.roles);
  const context = [currentUser.department?.name, currentUser.hospital?.name]
    .filter(Boolean)
    .join(" · ");

  return (
    <SidebarProvider key={sidebar.storageKey} defaultOpen={sidebar.defaultOpen}>
      <AppSidebar
        user={{ name: displayName(currentUser), role }}
        onLogout={handleLogout}
        groups={navGroups}
      />
      <SidebarInset>
        <AppHeader
          crumbs={crumbs}
          user={{ name: displayName(currentUser), role, context }}
          onLogout={handleLogout}
        />
        <main className="min-w-0">{children}</main>
      </SidebarInset>
    </SidebarProvider>
  );
}
