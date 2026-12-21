/**
 * @file app.module.ts
 * @path apps/backend/src/app.module.ts
 * @description Root module NestJS: registrasi semua modul, guard global, interceptor audit.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { ScheduleModule } from "@nestjs/schedule";
import { ThrottlerModule } from "@nestjs/throttler";

import { AppController } from "./app.controller";
import { AbacGuard } from "./common/auth/abac.guard";
import { AccessControlModule } from "./common/auth/access-control.module";
import { MacGuard } from "./common/auth/mac.guard";
import { AuthThrottlerGuard } from "./common/http/auth-throttler.guard";
import { loginThrottleSkipIf } from "./common/http/login-throttle.util";
import { validateEnv } from "./config/env.schema";
import { AdminModule } from "./modules/admin/admin.module";
import { AnalyticsModule } from "./modules/analytics/analytics.module";
import { AppointmentsModule } from "./modules/appointments/appointments.module";
import { AuditLoggingInterceptor } from "./modules/audit-logs/audit-logging.interceptor";
import { AuditLogsModule } from "./modules/audit-logs/audit-logs.module";
import { AuthModule } from "./modules/auth/auth.module";
import { BackupModule } from "./modules/backup/backup.module";
import { BedsModule } from "./modules/beds/beds.module";
import { BillingModule } from "./modules/billing/billing.module";
import { CaptchaModule } from "./modules/captcha/captcha.module";
import { ClinicalAccessModule } from "./modules/clinical-access/clinical-access.module";
import { ClinicalOrdersModule } from "./modules/clinical-orders/clinical-orders.module";
import { DepartmentsModule } from "./modules/departments/departments.module";
import { DoctorsModule } from "./modules/doctors/doctors.module";
import { EncryptionModule } from "./modules/encryption/encryption.module";
import { EtlModule } from "./modules/etl/etl.module";
import { FilesModule } from "./modules/files/files.module";
import { GuarantorsModule } from "./modules/guarantors/guarantors.module";
import { HealthModule } from "./modules/health/health.module";
import { HospitalsModule } from "./modules/hospitals/hospitals.module";
import { LaboratoryModule } from "./modules/laboratory/laboratory.module";
import { MedicalRecordsModule } from "./modules/medical-records/medical-records.module";
import { MedicinesModule } from "./modules/medicines/medicines.module";
import { NotificationsModule } from "./modules/notifications/notifications.module";
import { OccupanciesModule } from "./modules/occupancies/occupancies.module";
import { PathwaysModule } from "./modules/pathways/pathways.module";
import { PatientsModule } from "./modules/patients/patients.module";
import { PermissionsModule } from "./modules/permissions/permissions.module";
import { PrescriptionsModule } from "./modules/prescriptions/prescriptions.module";
import { QualityDashboardModule } from "./modules/quality-dashboard/quality-dashboard.module";
import { QueuesModule } from "./modules/queues/queues.module";
import { RadiologyModule } from "./modules/radiology/radiology.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { ResultValidationModule } from "./modules/result-validation/result-validation.module";
import { RolesModule } from "./modules/roles/roles.module";
import { RoomsModule } from "./modules/rooms/rooms.module";
import { SupportExamsModule } from "./modules/support-exams/support-exams.module";
import { SystemLoggingInterceptor } from "./modules/system-logs/system-logging.interceptor";
import { SystemLogsModule } from "./modules/system-logs/system-logs.module";
import { SystemSettingsModule } from "./modules/system-settings/system-settings.module";
import { UsersModule } from "./modules/users/users.module";
import { VisitClosureModule } from "./modules/visit-closure/visit-closure.module";
import { VisitsModule } from "./modules/visits/visits.module";
import { ContextModule } from "./shared/context/context.module";
import { PrismaModule } from "./shared/prisma/prisma.module";
import { RedisModule } from "./shared/redis/redis.module";
import { StorageModule } from "./shared/storage/storage.module";

@Module({
  controllers: [AppController],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      expandVariables: true,
      validate: validateEnv
    }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([
      {
        name: "short",
        ttl: 1000,
        limit: 10
      },
      {
        name: "long",
        ttl: 60000,
        limit: 100
      },
      {
        name: "login",
        ttl: 60000,
        limit: 5,
        // SA-SIMRS-0025: bucket 5/menit HANYA untuk route kredensial. Tanpa
        // skipIf ini, endpoint data/admin ikut terkena 5/menit → 429 storm.
        // Limit/TTL tidak dilonggarkan; `short`/`long` tetap jalan di semua route.
        skipIf: loginThrottleSkipIf
      }
    ]),
    PrismaModule,
    RedisModule,
    AccessControlModule,
    ContextModule,
    EncryptionModule,
    StorageModule,
    AuthModule,
    // [F4] Admin akun/peran internal — pintu SSO + permission eksplisit.
    AdminModule,
    CaptchaModule,
    UsersModule,
    RolesModule,
    PermissionsModule,
    HospitalsModule,
    DepartmentsModule,
    AuditLogsModule,
    SystemLogsModule,
    SystemSettingsModule,
    HealthModule,
    BackupModule,
    PatientsModule,
    DoctorsModule,
    AppointmentsModule,
    QueuesModule,
    VisitsModule,
    // [F1 / Opsi B] 3 jalur + Master Ruang/Bed + hunian atomik (aditif).
    PathwaysModule,
    RoomsModule,
    BedsModule,
    OccupanciesModule,
    MedicalRecordsModule,
    PrescriptionsModule,
    MedicinesModule,
    LaboratoryModule,
    RadiologyModule,
    BillingModule,
    ReportsModule,
    FilesModule,
    GuarantorsModule,
    // [F3] Order bersama + Konsultasi/Tindakan (M6) — wiring aditif, guard tidak diubah.
    ClinicalOrdersModule,
    // [F4] Validasi hasil (M10) — endpoint baru pakai SupabaseSsoGuard kanonis.
    ResultValidationModule,
    // [F5] Penutupan kunjungan — endpoint baru pakai SupabaseSsoGuard kanonis.
    VisitClosureModule,
    // [F7] M9 penunjang 'Lainnya' + dashboard Mutu + matriks peran (aditif).
    SupportExamsModule,
    QualityDashboardModule,
    ClinicalAccessModule,
    NotificationsModule,
    // [F8] ETL/data mart + dashboard 4 kelompok/analitik/status PACS (aditif).
    EtlModule,
    AnalyticsModule
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthThrottlerGuard },
    { provide: APP_INTERCEPTOR, useClass: AuditLoggingInterceptor },
    { provide: APP_INTERCEPTOR, useClass: SystemLoggingInterceptor },
    { provide: APP_GUARD, useClass: AbacGuard },
    { provide: APP_GUARD, useClass: MacGuard }
  ]
})
export class AppModule {}
