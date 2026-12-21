/**
 * @file router.tsx — TanStack Router CODE-BASED (TANPA router-plugin / codegen).
 * @path apps/frontend-vite/src/router.tsx
 * @description 70 path URL identik dengan FE Next lama. `[id]` → `$id`.
 *   Route group Next → pathless layout (`appLayout`) / layout bertingkat
 *   (`doctor`/`hospital-admin`/`staff`/`system-admin`) + `<Outlet/>`.
 *   Guard sesi client (`beforeLoad` → ensureSession) = UX; otoritas tetap BE.
 */
import { createRootRoute, createRoute, createRouter, Outlet, redirect } from "@tanstack/react-router";

import { Providers } from "@/providers";
import { SessionCooldownCard } from "@/components/session-cooldown-card";
import { ensureActiveSession, resolveHospitalAdminSession } from "@/lib/auth-session";
import { decideAdminAreaAccess, decideHospitalAdminAccess } from "@/lib/admin-separation";
import { ensureSession, SessionHttpError } from "@/lib/api";
import { ensureInternalSession } from "@/lib/internal-auth-api";

import AppLayout from "@/routes/layouts/app-layout";
import DoctorLayout from "@/routes/layouts/doctor-layout";
import HospitalAdminLayout from "@/routes/layouts/hospital-admin-layout";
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

import HospitalAdminHomePage from "@/routes/hospital-admin-home";
import HospitalAdminAnalyticsPage from "@/routes/hospital-admin-analytics";
import HospitalAdminDepartmentsPage from "@/routes/hospital-admin-departments";
import HospitalAdminEtlPage from "@/routes/hospital-admin-etl";
import HospitalAdminGuarantorsPage from "@/routes/hospital-admin-guarantors";
import HospitalAdminOccupancyPage from "@/routes/hospital-admin-occupancy";
import HospitalAdminQualityPage from "@/routes/hospital-admin-quality";
import HospitalAdminReportsDailyPage from "@/routes/hospital-admin-reports-daily";
import HospitalAdminRoleMatrixPage from "@/routes/hospital-admin-role-matrix";
import HospitalAdminRoomsPage from "@/routes/hospital-admin-rooms";
import HospitalAdminSettingsPage from "@/routes/hospital-admin-settings";
import HospitalAdminStaffPage from "@/routes/hospital-admin-staff";
import HospitalAdminVisitsPage from "@/routes/hospital-admin-visits";
import HospitalAdminVisitDetailPage from "@/routes/hospital-admin-visit-detail";
import HospitalAdminVisitClosurePage from "@/routes/hospital-admin-visit-closure";
import HospitalAdminVisitResumePage from "@/routes/hospital-admin-visit-resume";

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
  // Error boundary root dipakai karena guard dipasang di 5 layout route.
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

/**
 * Guard UX pengganti middleware 307 — 401/403/503 jujur dari BE.
 * [F3] Dua pintu dipisah: `requireSsoSession` (admin+SIMRS, /system-admin)
 * dan `requireInternalSession` (operasional; SSO menang dulu, baru internal).
 * Keduanya default deny bila tidak ada sesi sah di pintu yang diizinkan.
 */
async function requireDoor(location: { href: string }, ssoOnly: boolean) {
  try {
    const me = await ensureActiveSession({ ssoOnly });
    if (!me) {
      throw redirect({ to: "/login", search: { next: location.href, error: "session-invalid" } });
    }
  } catch (error) {
    if (error instanceof SessionHttpError) {
      if (error.status === 403) throw redirect({ to: "/403" });
      if (error.status === 503) throw redirect({ to: "/maintenance" });
      // SA-SIMRS-0015: 429 = kuota throttle, sesi masih valid. Lempar ke
      // errorComponent (kartu cooldown). JANGAN redirect /login, JANGAN re-SSO.
      if (error.status === 429) throw error;
    }
    throw error;
  }
}

/** SSO-only: halaman administrasi sistem (default deny untuk internal). */
async function requireSsoSession(location: { href: string }) {
  return requireDoor(location, true);
}

/** Halaman operasional: SSO bila ada, otherwise sesi internal staff. */
async function requireInternalSession(location: { href: string }) {
  return requireDoor(location, false);
}

/**
 * [SA-SIMRS-0025] `/admin/*` = SSO-only legacy. Principal internal dipantulkan
 * ke `/hospital-admin` SEBELUM komponen/query halaman dipasang — jadi tidak ada
 * request `/v1/users`, `/v1/permissions`, `/v1/admin/roles` yang pasti 401 dan
 * tidak ada retry/probe storm. 429/503 tetap ke kartu cooldown / maintenance.
 */
async function requireAdminSession(location: { href: string }) {
  try {
    const sso = await ensureSession();
    const internal = sso ? null : await ensureInternalSession();
    const decision = decideAdminAreaAccess(sso, internal);
    if (decision.action === "allow") return;
    if (decision.action === "deny-403") throw redirect({ to: "/403" });
    if (decision.action === "redirect-hospital-admin") {
      throw redirect({ to: "/hospital-admin" });
    }
    throw redirect({
      to: "/login",
      search: { next: location.href, error: decision.error }
    });
  } catch (error) {
    if (error instanceof SessionHttpError) {
      if (error.status === 403) throw redirect({ to: "/403" });
      if (error.status === 503) throw redirect({ to: "/maintenance" });
      if (error.status === 429) throw error;
    }
    throw error;
  }
}

/**
 * [DEV-SIMRS-0031 — keputusan human 2026-12-17]
 * `/hospital-admin/*` = area internal HOSPITAL_ADMIN SAJA. Guard ini menggantikan
 * `requireInternalSession` untuk layout rumah sakit: menolak `ADMIN_SSO` dengan
 * pantulan ke `/system-admin` (BUKAN 403 umum), sedangkan internal tanpa peran
 * `HOSPITAL_ADMIN` tetap default deny (403). Tidak ada fallback antar pintu —
 * bila SSO sah, SSO menang deterministik (F1 R3/R4) dan tetap dipantulkan.
 */
async function requireHospitalAdminSession(location: { href: string }) {
  let decision;
  try {
    const { sso, internal } = await resolveHospitalAdminSession();
    decision = decideHospitalAdminAccess(sso, internal);
  } catch (error) {
    if (error instanceof SessionHttpError) {
      if (error.status === 403) throw redirect({ to: "/403" });
      if (error.status === 503) throw redirect({ to: "/maintenance" });
      if (error.status === 429) throw error;
    }
    throw error;
  }

  switch (decision.action) {
    case "redirect-system-admin":
      throw redirect({ to: "/system-admin" });
    case "redirect-login":
      throw redirect({
        to: "/login",
        search: { next: location.href, error: decision.error }
      });
    case "deny-403":
      throw redirect({ to: "/403" });
    case "allow-internal":
      return;
  }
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

// ---- (app) pathless layout + guard ----
const appLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "appLayout",
  beforeLoad: ({ location }) => requireInternalSession(location),
  component: () => <AppLayout><Outlet /></AppLayout>
});
const dashboardRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "dashboard", component: DashboardPage });
const adminRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "admin",
  // SA-0025: internal → /hospital-admin sebelum query admin di-mount.
  beforeLoad: ({ location }) => requireAdminSession(location),
  component: AdminPage
});
const adminActivityLogRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "admin/activity-log",
  beforeLoad: ({ location }) => requireAdminSession(location),
  component: AdminActivityLogPage
});
const adminBackupRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "admin/backup",
  beforeLoad: ({ location }) => requireAdminSession(location),
  component: AdminBackupPage
});
const appointmentsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "appointments", component: AppointmentsPage });
const billingRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "billing", component: BillingPage });
const doctorsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "doctors", component: DoctorsPage });
const filesRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "files", component: FilesPage });
const laboratoryRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "laboratory", component: LaboratoryPage });
const medicinesRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "medicines", component: MedicinesPage });
const patientsRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "patients", component: PatientsPage });
const patientsNewRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "patients/new", component: PatientsNewPage });
const patientsEditRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "patients/$id/edit", component: PatientsEditPage });
const queuesRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "queues", component: QueuesPage });
const radiologyRoute = createRoute({ getParentRoute: () => appLayoutRoute, path: "radiology", component: RadiologyPage });

// ---- (dashboard) layouts + guard ----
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

const hospitalAdminLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "hospital-admin",
  // [DEV-SIMRS-0031] internal + peran HOSPITAL_ADMIN; ADMIN_SSO → /system-admin.
  beforeLoad: ({ location }) => requireHospitalAdminSession(location),
  component: () => <HospitalAdminLayout><Outlet /></HospitalAdminLayout>
});
const hospitalAdminIndexRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "/", component: HospitalAdminHomePage });
const hospitalAdminAnalyticsRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "analytics", component: HospitalAdminAnalyticsPage });
const hospitalAdminDepartmentsRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "departments", component: HospitalAdminDepartmentsPage });
const hospitalAdminEtlRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "etl", component: HospitalAdminEtlPage });
const hospitalAdminGuarantorsRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "guarantors", component: HospitalAdminGuarantorsPage });
const hospitalAdminOccupancyRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "occupancy", component: HospitalAdminOccupancyPage });
const hospitalAdminQualityRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "quality", component: HospitalAdminQualityPage });
const hospitalAdminReportsDailyRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "reports/daily", component: HospitalAdminReportsDailyPage });
const hospitalAdminRoleMatrixRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "role-matrix", component: HospitalAdminRoleMatrixPage });
const hospitalAdminRoomsRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "rooms", component: HospitalAdminRoomsPage });
const hospitalAdminSettingsRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "settings", component: HospitalAdminSettingsPage });
const hospitalAdminStaffRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "staff", component: HospitalAdminStaffPage });
const hospitalAdminVisitsRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "visits", component: HospitalAdminVisitsPage });
const hospitalAdminVisitDetailRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "visits/$id", component: HospitalAdminVisitDetailPage });
const hospitalAdminVisitClosureRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "visits/$id/closure", component: HospitalAdminVisitClosurePage });
const hospitalAdminVisitResumeRoute = createRoute({ getParentRoute: () => hospitalAdminLayoutRoute, path: "visits/$id/resume", component: HospitalAdminVisitResumePage });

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
  // DEV-SIMRS-0026 (F3): SSO-only tetap dipertahankan — internal DENY.
  beforeLoad: ({ location }) => requireSsoSession(location),
  component: () => <SystemAdminLayout><Outlet /></SystemAdminLayout>
});
const systemAdminIndexRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "/", component: SystemAdminHomePage });
const systemAdminHospitalsRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "hospitals", component: SystemAdminHospitalsPage });
const systemAdminHealthRoute = createRoute({ getParentRoute: () => systemAdminLayoutRoute, path: "health", component: SystemAdminHealthPage });
// DEV-SIMRS-0023: dua route yang sebelumnya hanya ada di sidebar → 404.
// Audit log memakai komponen existing; system log mengikat API + tabel existing.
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
  appLayoutRoute.addChildren([
    dashboardRoute,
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
  hospitalAdminLayoutRoute.addChildren([
    hospitalAdminIndexRoute,
    hospitalAdminAnalyticsRoute,
    hospitalAdminDepartmentsRoute,
    hospitalAdminEtlRoute,
    hospitalAdminGuarantorsRoute,
    hospitalAdminOccupancyRoute,
    hospitalAdminQualityRoute,
    hospitalAdminReportsDailyRoute,
    hospitalAdminRoleMatrixRoute,
    hospitalAdminRoomsRoute,
    hospitalAdminSettingsRoute,
    hospitalAdminStaffRoute,
    hospitalAdminVisitsRoute,
    hospitalAdminVisitDetailRoute,
    hospitalAdminVisitClosureRoute,
    hospitalAdminVisitResumeRoute
  ]),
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
