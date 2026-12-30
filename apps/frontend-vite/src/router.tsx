/**
 * @file router.tsx — TanStack Router CODE-BASED (TANPA router-plugin / codegen).
 * @path apps/frontend-vite/src/router.tsx
 * @description [SA-SIMRS-0026 / FASE A] Area `/hospital-admin/*` DIHAPUS —
 *   diganti dua route tombstone yang SELALU `throw redirect()`. Guard halaman
 *   memakai `requireEntry()` dengan `NAV_REGISTRY` sebagai SSOT (default deny).
 *   Menyembunyikan menu BUKAN otorisasi; backend tetap otoritas akhir.
 */
import { createRootRoute, createRoute, createRouter, Outlet, redirect } from "@tanstack/react-router";

import { Providers } from "@/providers";
import { SessionCooldownCard } from "@/components/session-cooldown-card";
import { ensureActiveSession } from "@/lib/auth-session";
import { decideAdminAreaAccess } from "@/lib/admin-separation";
import { ensureSession, SessionHttpError } from "@/lib/api";
import { ensureInternalSession } from "@/lib/internal-auth-api";
import { canAccessEntry, NAV_BY_ID } from "@/lib/nav/registry";
import { safeNext } from "@/lib/sso/pkce";
import type { AuthUser } from "@/lib/types";

import AppLayout from "@/routes/layouts/app-layout";
import DoctorLayout from "@/routes/layouts/doctor-layout";
import StaffLayout from "@/routes/layouts/staff-layout";
import SystemAdminLayout from "@/routes/layouts/system-admin-layout";

import LandingPage from "@/routes/index";
import LoginPage from "@/routes/login";
import CallbackPage from "@/routes/callback";
import ForbiddenPage from "@/routes/forbidden";
import MaintenancePage from "@/routes/maintenance";
// [F4] Publik: aktivasi/reset password akun internal via token sekali pakai.
import { ActivatePage, ResetPasswordPage } from "@/routes/account-token";

import DashboardPage from "@/routes/dashboard";
import DashboardStaffPage from "@/routes/dashboard-staff";
import DashboardDepartmentsPage from "@/routes/dashboard-departments";
import DashboardDepartmentsDetailPage from "@/routes/dashboard-departments-detail";
import DashboardReportsDailyPage from "@/routes/dashboard-reports-daily";
import DashboardProfilePage from "@/routes/dashboard-profile";
import DashboardHospitalProfilePage from "@/routes/dashboard-hospital-profile";
import DashboardVisitsPage from "@/routes/dashboard-visits";
import DashboardVisitDetailPage from "@/routes/dashboard-visit-detail";
import DashboardVisitClosurePage from "@/routes/dashboard-visit-closure";
import DashboardVisitResumePage from "@/routes/dashboard-visit-resume";
import AdminPage from "@/routes/admin";
import AdminActivityLogPage from "@/routes/admin-activity-log";
import AdminBackupPage from "@/routes/admin-backup";
import AppointmentsPage from "@/routes/appointments";
import BillingPage from "@/routes/billing";
import DoctorsPage from "@/routes/doctors";
import FilesPage from "@/routes/files";
import LaboratoryPage from "@/routes/laboratory";
import MedicinesPage from "@/routes/medicines";
import PatientsPage from "@/routes/patients";
import PatientsNewPage from "@/routes/patients-new";
import PatientsEditPage from "@/routes/patients-edit";
import QueuesPage from "@/routes/queues";
import RadiologyPage from "@/routes/radiology";

import DoctorHomePage from "@/routes/doctor-home";
import DoctorHistoryPage from "@/routes/doctor-history";
import DoctorPatientsPage from "@/routes/doctor-patients";
import DoctorSchedulePage from "@/routes/doctor-schedule";

// [SA-SIMRS-0026 / DEV-0043] FASE B/C DIBATALKAN: 5 halaman legacy
// (rooms/occupancy/guarantors/quality/analytics) DIHAPUS TOTAL dari codebase
// (addendum PM 2026-12-22). [SA-SIMRS-0033] 4 halaman Kunjungan
// (visits/visit-detail/closure/resume) DIRESTORASI di /dashboard/visits...
// dengan guard `requireEntry(location, "visits", context.me)`. Tombstone tetap.

// [DEV-0044] /system-admin/etl & /system-admin/role-matrix DIHAPUS TOTAL
// (keputusan human 2026-12-22). Tidak ada import/route ke kedua halaman itu.

// Tombstone /hospital-admin — TIDAK mengimpor layout/route lama.
import LegacyHospitalAdminRoute, {
  legacyHospitalAdminBeforeLoad
} from "@/routes/legacy-hospital-admin";

import StaffHomePage from "@/routes/staff-home";
import StaffOrdersPage from "@/routes/staff-orders";
import StaffQueuePage from "@/routes/staff-queue";
import StaffRegistrationPage from "@/routes/staff-registration";
import StaffBillingPage from "@/routes/staff-billing";
import StaffPharmacyOrdersPage from "@/routes/staff-pharmacy-orders";
import StaffNursingPage from "@/routes/staff-nursing";
import StaffAppointmentsPage from "@/routes/staff-appointments";
import StaffResultsValidationPage from "@/routes/staff-results-validation";
import StaffOtherSupportPage from "@/routes/staff-other-support";
import StaffLaboratoryOrdersPage from "@/routes/staff-laboratory-orders";
import StaffRadiologyOrdersPage from "@/routes/staff-radiology-orders";

import SystemAdminHomePage from "@/routes/system-admin-home";
import SystemAdminHospitalsPage from "@/routes/system-admin-hospitals";
import SystemAdminHealthPage from "@/routes/system-admin-health";
import SystemAdminLogsSystemPage from "@/routes/system-admin-logs-system";
import SystemAdminUsersPage from "@/routes/system-admin-users";
import SystemAdminBackupPage from "@/routes/system-admin-backup";
import SystemAdminSettingsPage from "@/routes/system-admin-settings";

function RootComponent() {
  return (
    <Providers>
      <Outlet />
    </Providers>
  );
}

const rootRoute = createRootRoute({
  component: RootComponent,
  // SA-SIMRS-0015: 429 dari beforeLoad/ensureSession = cooldown, bukan session-invalid.
  errorComponent: ({ error }) => {
    if (error instanceof SessionHttpError && error.status === 429) {
      return <SessionCooldownCard retryAfterMs={error.retryAfterMs} />;
    }
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-muted px-6 text-center">
        <p className="text-xl font-semibold">Halaman tidak dapat dimuat</p>
        <p className="text-sm text-muted-foreground">
          {error instanceof Error ? error.message : "Terjadi kesalahan tak terduga."}
        </p>
        <a className="underline" href="/">Kembali ke beranda</a>
      </div>
    );
  },
  notFoundComponent: () => (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 bg-muted px-6 text-center">
      <p className="text-xl font-semibold">Halaman tidak ditemukan</p>
      <a className="underline" href="/">Kembali ke beranda</a>
    </div>
  )
});

/** 403/503 → halaman jelas; 429 → error boundary (kartu cooldown). */
function rethrowSessionError(error: unknown): never {
  if (error instanceof SessionHttpError) {
    if (error.status === 403) throw redirect({ to: "/403" });
    if (error.status === 503) throw redirect({ to: "/maintenance" });
    if (error.status === 429) throw error;
  }
  throw error;
}

/**
 * Guard pintu (default deny). Mengembalikan `me` agar child route memakai
 * `context.me` tanpa panggilan sesi berulang (cache pintu tetap).
 */
async function requireDoor(location: { href: string }, ssoOnly: boolean): Promise<AuthUser> {
  try {
    const me = await ensureActiveSession({ ssoOnly });
    if (!me) {
      throw redirect({
        to: "/login",
        search: { next: safeNext(location.href), error: "session-invalid" }
      });
    }
    return me;
  } catch (error) {
    return rethrowSessionError(error);
  }
}

/** SSO-only: halaman administrasi sistem (default deny untuk internal). */
function requireSsoSession(location: { href: string }) {
  return requireDoor(location, true);
}

/** Halaman operasional: SSO bila ada, otherwise sesi internal staff. */
function requireInternalSession(location: { href: string }) {
  return requireDoor(location, false);
}

/**
 * [SA-SIMRS-0026] `/admin/*` = SSO-only legacy. Internal dipantulkan ke
 * `/dashboard` (BUKAN `/hospital-admin` yang sudah dihapus) sebelum komponen/
 * query halaman dipasang. SSO non-kanonis → 403.
 */
async function requireAdminSession(location: { href: string }) {
  try {
    const sso = await ensureSession();
    const internal = sso ? null : await ensureInternalSession();
    const decision = decideAdminAreaAccess(sso, internal);
    if (decision.action === "allow") return;
    if (decision.action === "deny-403") throw redirect({ to: "/403" });
    if (decision.action === "redirect-dashboard") throw redirect({ to: "/dashboard" });
    throw redirect({
      to: "/login",
      search: { next: safeNext(location.href), error: decision.error }
    });
  } catch (error) {
    return rethrowSessionError(error);
  }
}

/**
 * [SA-SIMRS-0026] Guard route-level berbasis registry, DEFAULT DENY.
 * `entryId` HARUS sama dengan id nav. Entri phase bukan "A" atau tidak dikenal
 * ditolak. Memakai `context.me` dari appLayout bila tersedia.
 */
async function requireEntry(
  location: { href: string },
  entryId: string,
  parentMe?: AuthUser
): Promise<AuthUser> {
  let me: AuthUser | null = parentMe ?? null;
  if (!me) {
    try {
      me = await ensureActiveSession();
    } catch (error) {
      return rethrowSessionError(error);
    }
  }
  if (!me) {
    throw redirect({
      to: "/login",
      search: { next: safeNext(location.href), error: "session-invalid" }
    });
  }
  const entry = NAV_BY_ID[entryId];
  if (!entry || !canAccessEntry(me, entry)) throw redirect({ to: "/403" });
  return me;
}

const disabledBeforeLoad = () => {
  throw redirect({ to: "/login", search: { error: "", next: "" } });
};

const searchShape = (search: Record<string, unknown>) => ({
  error: typeof search.error === "string" ? search.error : "",
  next: typeof search.next === "string" ? search.next : ""
});

// ---- Publik ----
const indexRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: LandingPage });
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "login",
  validateSearch: searchShape,
  component: LoginPage
});
const callbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "auth/callback",
  validateSearch: (search: Record<string, unknown>) => ({
    code: typeof search.code === "string" ? search.code : "",
    state: typeof search.state === "string" ? search.state : "",
    error: typeof search.error === "string" ? search.error : "",
    next: typeof search.next === "string" ? search.next : ""
  }),
  component: CallbackPage
});
const forbiddenRoute = createRoute({ getParentRoute: () => rootRoute, path: "403", component: ForbiddenPage });
const maintenanceRoute = createRoute({ getParentRoute: () => rootRoute, path: "maintenance", component: MaintenancePage });
// Token dibaca komponen dari query string; TIDAK ada guard sesi (endpoint publik F4).
const activateRoute = createRoute({ getParentRoute: () => rootRoute, path: "activate", component: ActivatePage });
const resetPasswordRoute = createRoute({ getParentRoute: () => rootRoute, path: "reset-password", component: ResetPasswordPage });

// ---- NON-AKTIF permanen (fail-closed) ----
const signupRoute = createRoute({ getParentRoute: () => rootRoute, path: "signup", beforeLoad: disabledBeforeLoad });
const patientLoginRoute = createRoute({ getParentRoute: () => rootRoute, path: "patient-login", beforeLoad: disabledBeforeLoad });
const portalRoute = createRoute({ getParentRoute: () => rootRoute, path: "portal", beforeLoad: disabledBeforeLoad });
const portalAppointmentsRoute = createRoute({ getParentRoute: () => rootRoute, path: "portal/appointments", beforeLoad: disabledBeforeLoad });
const portalBillingRoute = createRoute({ getParentRoute: () => rootRoute, path: "portal/billing", beforeLoad: disabledBeforeLoad });
const portalLabResultsRoute = createRoute({ getParentRoute: () => rootRoute, path: "portal/lab-results", beforeLoad: disabledBeforeLoad });
const portalProfileRoute = createRoute({ getParentRoute: () => rootRoute, path: "portal/profile", beforeLoad: disabledBeforeLoad });
const portalVisitsRoute = createRoute({ getParentRoute: () => rootRoute, path: "portal/visits", beforeLoad: disabledBeforeLoad });
const patientRoute = createRoute({ getParentRoute: () => rootRoute, path: "patient", beforeLoad: disabledBeforeLoad });
const patientAppointmentsRoute = createRoute({ getParentRoute: () => rootRoute, path: "patient/appointments", beforeLoad: disabledBeforeLoad });
const patientBillingRoute = createRoute({ getParentRoute: () => rootRoute, path: "patient/billing", beforeLoad: disabledBeforeLoad });
const patientLabResultsRoute = createRoute({ getParentRoute: () => rootRoute, path: "patient/lab-results", beforeLoad: disabledBeforeLoad });
const patientMedicalRecordsRoute = createRoute({ getParentRoute: () => rootRoute, path: "patient/medical-records", beforeLoad: disabledBeforeLoad });
const patientProfileRoute = createRoute({ getParentRoute: () => rootRoute, path: "patient/profile", beforeLoad: disabledBeforeLoad });

// ---- Tombstone /hospital-admin (TANPA layout, TANPA halaman lama) ----
const legacyHospitalAdminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "hospital-admin",
  beforeLoad: ({ location }) => legacyHospitalAdminBeforeLoad(location),
  component: LegacyHospitalAdminRoute
});
const legacyHospitalAdminSplatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "hospital-admin/$",
  beforeLoad: ({ location }) => legacyHospitalAdminBeforeLoad(location),
  component: LegacyHospitalAdminRoute
});

// ---- (app) pathless layout + guard ----
const appLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "appLayout",
  // Hasil beforeLoad di-merge ke context child → bungkus sebagai `{ me }`.
  beforeLoad: async ({ location }) => ({ me: await requireInternalSession(location) }),
  component: () => <AppLayout><Outlet /></AppLayout>
});
const dashboardRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "dashboard",
  beforeLoad: ({ location, context }) => requireEntry(location, "dashboard", context.me),
  component: DashboardPage
});
const adminRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "admin",
  beforeLoad: async ({ location, context }) => {
    await requireAdminSession(location);
    return requireEntry(location, "admin", context.me);
  },
  component: AdminPage
});
const adminActivityLogRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "admin/activity-log",
  beforeLoad: async ({ location, context }) => {
    await requireAdminSession(location);
    return requireEntry(location, "admin-activity-log", context.me);
  },
  component: AdminActivityLogPage
});
const adminBackupRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "admin/backup",
  beforeLoad: async ({ location, context }) => {
    await requireAdminSession(location);
    return requireEntry(location, "admin-backup", context.me);
  },
  component: AdminBackupPage
});
const appointmentsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "appointments", beforeLoad: ({ location, context }) => requireEntry(location, "appointments", context.me), component: AppointmentsPage });
const billingRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "billing", beforeLoad: ({ location, context }) => requireEntry(location, "billing", context.me), component: BillingPage });
const doctorsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "doctors", beforeLoad: ({ location, context }) => requireEntry(location, "doctors", context.me), component: DoctorsPage });
const filesRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "files", beforeLoad: ({ location, context }) => requireEntry(location, "files", context.me), component: FilesPage });
const laboratoryRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "laboratory", beforeLoad: ({ location, context }) => requireEntry(location, "laboratory", context.me), component: LaboratoryPage });
const medicinesRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "medicines", beforeLoad: ({ location, context }) => requireEntry(location, "medicines", context.me), component: MedicinesPage });
const patientsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "patients", beforeLoad: ({ location, context }) => requireEntry(location, "patients", context.me), component: PatientsPage });
const patientsNewRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "patients/new", beforeLoad: ({ location, context }) => requireEntry(location, "patients-new", context.me), component: PatientsNewPage });
const patientsEditRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "patients/$id/edit", beforeLoad: ({ location, context }) => requireEntry(location, "patients-edit", context.me), component: PatientsEditPage });
const queuesRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "queues", beforeLoad: ({ location, context }) => requireEntry(location, "queues", context.me), component: QueuesPage });
const radiologyRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "radiology", beforeLoad: ({ location, context }) => requireEntry(location, "radiology", context.me), component: RadiologyPage });

// ---- FASE A: halaman yang dipindah ke /dashboard/* ----
const dashboardStaffRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/staff", beforeLoad: ({ location, context }) => requireEntry(location, "staff", context.me), component: DashboardStaffPage });
const dashboardDepartmentsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/departments", beforeLoad: ({ location, context }) => requireEntry(location, "departments", context.me), component: DashboardDepartmentsPage });
const dashboardDepartmentsDetailRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/departments/$id", beforeLoad: ({ location, context }) => requireEntry(location, "departments", context.me), component: DashboardDepartmentsDetailPage });
const dashboardReportsDailyRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/reports/daily", beforeLoad: ({ location, context }) => requireEntry(location, "reports-daily", context.me), component: DashboardReportsDailyPage });
const dashboardProfileRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/profile", beforeLoad: ({ location, context }) => requireEntry(location, "profile", context.me), component: DashboardProfilePage });
const dashboardHospitalProfileRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/hospital-profile", beforeLoad: ({ location, context }) => requireEntry(location, "hospital-profile", context.me), component: DashboardHospitalProfilePage });
// [SA-SIMRS-0033] 4 route Kunjungan — satu entry `visits` (visits.read), gating tulis per aksi.
const dashboardVisitsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/visits", beforeLoad: ({ location, context }) => requireEntry(location, "visits", context.me), component: DashboardVisitsPage });
const dashboardVisitDetailRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/visits/$id", beforeLoad: ({ location, context }) => requireEntry(location, "visits", context.me), component: DashboardVisitDetailPage });
const dashboardVisitClosureRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/visits/$id/closure", beforeLoad: ({ location, context }) => requireEntry(location, "visits", context.me), component: DashboardVisitClosurePage });
const dashboardVisitResumeRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard/visits/$id/resume", beforeLoad: ({ location, context }) => requireEntry(location, "visits", context.me), component: DashboardVisitResumePage });

// ---- (dashboard) layouts + guard (peran existing — TIDAK diubah CR ini) ----
const doctorLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "doctor",
  beforeLoad: ({ location }) => requireInternalSession(location),
  component: () => <DoctorLayout><Outlet /></DoctorLayout>
});
const doctorIndexRoute = createRoute({ getParentRoute: () => doctorLayoutRoute, path: "/", component: DoctorHomePage });
const doctorHistoryRoute = createRoute({ getParentRoute: () => doctorLayoutRoute, path: "history", component: DoctorHistoryPage });
const doctorPatientsRoute = createRoute({ getParentRoute: () => doctorLayoutRoute, path: "patients", component: DoctorPatientsPage });
const doctorScheduleRoute = createRoute({ getParentRoute: () => doctorLayoutRoute, path: "schedule", component: DoctorSchedulePage });

const staffLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "staff",
  beforeLoad: ({ location }) => requireInternalSession(location),
  component: () => <StaffLayout><Outlet /></StaffLayout>
});
const staffIndexRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "/", component: StaffHomePage });
const staffOrdersRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "orders", component: StaffOrdersPage });
const staffQueueRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "queue", component: StaffQueuePage });
const staffRegistrationRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "registration", component: StaffRegistrationPage });
const staffBillingRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "billing", component: StaffBillingPage });
const staffPharmacyOrdersRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "pharmacy/orders", component: StaffPharmacyOrdersPage });
const staffNursingRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "nursing", component: StaffNursingPage });
const staffAppointmentsRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "appointments", component: StaffAppointmentsPage });
const staffResultsValidationRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "results/validation", component: StaffResultsValidationPage });
const staffOtherSupportRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "other-support", component: StaffOtherSupportPage });
const staffLaboratoryOrdersRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "laboratory/orders", component: StaffLaboratoryOrdersPage });
const staffRadiologyOrdersRoute = createRoute({ getParentRoute: () => staffLayoutRoute, path: "radiology/orders", component: StaffRadiologyOrdersPage });

const systemAdminLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "system-admin",
  // SSO-only tetap dipertahankan — internal DENY.
  beforeLoad: ({ location }) => requireSsoSession(location),
  component: () => <SystemAdminLayout><Outlet /></SystemAdminLayout>
});
const systemAdminIndexRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "/", component: SystemAdminHomePage });
const systemAdminHospitalsRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "hospitals", component: SystemAdminHospitalsPage });
const systemAdminHealthRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "health", component: SystemAdminHealthPage });
const systemAdminLogsSystemRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "logs/system", component: SystemAdminLogsSystemPage });
const systemAdminLogsAuditRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "logs/audit", component: AdminActivityLogPage });
const systemAdminUsersRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "users", component: SystemAdminUsersPage });
const systemAdminBackupRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "backup", component: SystemAdminBackupPage });
const systemAdminSettingsRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "settings", component: SystemAdminSettingsPage });
const routeTree = rootRoute.addChildren([
  indexRoute,
  loginRoute,
  callbackRoute,
  forbiddenRoute,
  maintenanceRoute,
  activateRoute,
  resetPasswordRoute,
  signupRoute,
  patientLoginRoute,
  portalRoute,
  portalAppointmentsRoute,
  portalBillingRoute,
  portalLabResultsRoute,
  portalProfileRoute,
  portalVisitsRoute,
  patientRoute,
  patientAppointmentsRoute,
  patientBillingRoute,
  patientLabResultsRoute,
  patientMedicalRecordsRoute,
  patientProfileRoute,
  legacyHospitalAdminRoute,
  legacyHospitalAdminSplatRoute,
  appLayoutRoute.addChildren([
    dashboardRoute,
    dashboardVisitsRoute,
    dashboardVisitDetailRoute,
    dashboardVisitClosureRoute,
    dashboardVisitResumeRoute,
    dashboardStaffRoute,
    dashboardDepartmentsRoute,
    dashboardDepartmentsDetailRoute,
    dashboardReportsDailyRoute,
    dashboardProfileRoute,
    dashboardHospitalProfileRoute,
    adminRoute,
    adminActivityLogRoute,
    adminBackupRoute,
    appointmentsRoute,
    billingRoute,
    doctorsRoute,
    filesRoute,
    laboratoryRoute,
    medicinesRoute,
    patientsRoute,
    patientsNewRoute,
    patientsEditRoute,
    queuesRoute,
    radiologyRoute
  ]),
  doctorLayoutRoute.addChildren([doctorIndexRoute, doctorHistoryRoute, doctorPatientsRoute, doctorScheduleRoute]),
  staffLayoutRoute.addChildren([
    staffIndexRoute,
    staffOrdersRoute,
    staffQueueRoute,
    staffRegistrationRoute,
    staffBillingRoute,
    staffPharmacyOrdersRoute,
    staffNursingRoute,
    staffAppointmentsRoute,
    staffResultsValidationRoute,
    staffOtherSupportRoute,
    staffLaboratoryOrdersRoute,
    staffRadiologyOrdersRoute
  ]),
  systemAdminLayoutRoute.addChildren([
    systemAdminIndexRoute,
    systemAdminHospitalsRoute,
    systemAdminHealthRoute,
    systemAdminLogsSystemRoute,
    systemAdminLogsAuditRoute,
    systemAdminUsersRoute,
    systemAdminBackupRoute,
    systemAdminSettingsRoute
  ])
]);

const router = createRouter({ routeTree });

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

export default router;
