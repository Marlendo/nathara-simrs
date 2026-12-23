/**
 * @file internal-auth.controller.ts
 * @path apps/backend/src/modules/auth/internal-auth.controller.ts
 * @description [F1/F2 internal auth] Endpoint pintu internal:
 *   GET  /v1/auth/internal/me                 — principal ringkas (F1)
 *   POST /v1/auth/internal/login              — login generik + cookie (F2)
 *   POST /v1/auth/internal/activate           — token aktivasi/reset + password (F4)
 *   POST /v1/auth/internal/password/forgot    — [C2-b] HOSPITAL_ADMIN minta tautan reset staf RS-nya
 *   POST /v1/auth/internal/password/reset     — [C2-b] pakai token RESET + password baru (publik)
 *   POST /v1/auth/internal/refresh            — rotasi token + CSRF (F2)
 *   POST /v1/auth/internal/password/change    — ganti password + revoke (F2)
 *   GET/DELETE /v1/auth/internal/sessions     — list / cabut sesi sendiri (F2)
 *   POST /v1/auth/internal/logout             — revoke + audit SATU transaksi
 *   GET/PATCH /v1/auth/internal/hospital      — [SA-0027] profil RS milik sesi
 *   POST/PUT /v1/auth/internal/staff[/:id]    — [SA-0028] kelola staf tenant-scoped
 *   Rute /auth/internal/mfa/* TIDAK didaftarkan → 404 (D5, MFA DEFERRED).
 * @see plan/sa_simrs_0020_f1_contract.md §6.1, §8
 * @see plan/sa_simrs_0027_hospital_profile.md §API/DB Contract
 * @see plan/sa_simrs_0028_staff_tenant_users.md §API/DB Contract
 * @see plan/sec_simrs_0028_staff_tenant_users.md (F-1, F-2)
 */

import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards
} from "@nestjs/common";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import type { InternalRequestUser } from "../../common/auth/principal";
import { PaginationQueryDto } from "../../common/pagination/pagination";
import { AdminUsersService } from "../admin/admin-users.service";
import { InternalActivateDto } from "../admin/dto/admin-activate.dto";
import { InternalUpdateHospitalDto } from "../hospitals/dto/internal-update-hospital.dto";
import { HospitalsService } from "../hospitals/hospitals.service";
import { UsersService } from "../users/users.service";

import { CsrfGuard } from "./csrf.guard";
import { InternalChangePasswordDto } from "./dto/internal-change-password.dto";
import { InternalCreateStaffDto } from "./dto/internal-create-staff.dto";
import { InternalForgotPasswordDto } from "./dto/internal-forgot-password.dto";
import { InternalLoginDto } from "./dto/internal-login.dto";
import { InternalRevokeSessionDto } from "./dto/internal-revoke-session.dto";
import { InternalUpdateStaffDto } from "./dto/internal-update-staff.dto";
import { InternalAudience } from "./internal-audience.decorator";
import { authError } from "./internal-auth.errors";
import { SkipInternalCookieReissue } from "./internal-cookie-reissue.decorator";
import { InternalLoginThrottleGuard } from "./internal-login-throttle.guard";
import { InternalLoginService, type IssuedInternalAuth } from "./internal-login.service";
import { performInternalLogout } from "./internal-logout.util";
import {
  applyInternalCookieHeaders,
  INTERNAL_CSRF_COOKIE,
  internalCsrfCookieHeader,
  internalStaffCookieHeader,
  readCookieHeader
} from "./internal-session-cookie.util";
import { InternalSessionGuard } from "./internal-session.guard";
import type { InternalDoorSession } from "./internal-session.service";
import { InternalSessionService } from "./internal-session.service";
import { RequireHospitalAdminGuard } from "./require-hospital-admin.guard";

type InternalRequest = Request & { user: InternalRequestUser; internalSession: InternalDoorSession };

@Controller("auth/internal")
export class InternalAuthController {
  constructor(
    private readonly sessions: InternalSessionService,
    private readonly loginService: InternalLoginService,
    private readonly adminUsers: AdminUsersService,
    private readonly users: UsersService,
    private readonly hospitals: HospitalsService
  ) {}

  /** Cookie baru: staff (idle) + csrf (absolut). TIDAK menyentuh simrs_sso. */
  private issue(res: Response, auth: IssuedInternalAuth): void {
    const now = Date.now();
    const idleS = Math.max(0, Math.floor((auth.session.expiresAt.getTime() - now) / 1000));
    const absoluteS = auth.session.absoluteExpiresAt
      ? Math.max(0, Math.floor((auth.session.absoluteExpiresAt.getTime() - now) / 1000))
      : idleS;
    applyInternalCookieHeaders(res, [
      internalStaffCookieHeader(auth.token, idleS),
      internalCsrfCookieHeader(auth.csrfToken, absoluteS)
    ]);
  }

  /**
   * [sec F-1] CsrfGuard punya pass-through bila cookie & header CSRF sama-sama
   * absen; mutasi tenant-scoped WAJIB menolak bila salah satu tidak ada.
   * Pola sama dengan PATCH /hospital (`:180-183`).
   */
  private assertCsrfDoubleSubmit(req: InternalRequest): void {
    const cookieToken = readCookieHeader(req.headers?.cookie, INTERNAL_CSRF_COOKIE);
    const rawHeaderToken = req.headers?.["x-csrf-token"];
    const headerToken = typeof rawHeaderToken === "string" ? rawHeaderToken.trim() || null : null;
    if (!cookieToken || !headerToken) throw authError.csrfInvalid();
  }

  @Get("me")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard)
  @InternalAudience("staff")
  me(@Req() req: InternalRequest) {
    const principal = req.user;
    const session = req.internalSession;
    // I5: TANPA token, password hash, mfaSecret, PHI, atau field namespace SSO.
    return {
      kind: principal.kind,
      user: {
        id: principal.userId,
        email: principal.email,
        name: principal.name,
        hospitalId: principal.hospitalId,
        departmentId: principal.departmentId,
        status: principal.status
      },
      roles: principal.roles,
      permissions: principal.permissions,
      session: {
        idleExpiresAt: session.expiresAt.toISOString(),
        absoluteExpiresAt: session.absoluteExpiresAt?.toISOString() ?? null
      }
    };
  }

  /**
   * [SA-SIMRS-0023 / P0] Daftar staf RS milik principal internal.
   *
   * Pintu INTERNAL SAJA: `InternalSessionGuard` hanya membaca cookie
   * `simrs_staff` — Bearer/`simrs_sso` diabaikan. `/users`, `/admin`, dan
   * `/system-admin` TETAP SSO-only (tidak dipasang DoorResolutionGuard).
   * Tenant = `principal.hospitalId` dari DB sesi, BUKAN body/query/header.
   *
   * @SkipThrottle({ login: true }) → bucket `short`/`long` tetap aktif.
   */
  @Get("staff/assignable-roles")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard, PermissionsGuard, RequireHospitalAdminGuard)
  @RequirePermissions("users.read")
  @InternalAudience("staff")
  listStaffAssignableRoles(@Req() req: InternalRequest) {
    if (!req.user.permissions.includes("users.read")) throw authError.insufficientPermissions();
    // Katalog role global (bukan data RS) — tetap butuh sesi internal + izin baca.
    return this.users.listAssignableRoles();
  }

  /** [SA-SIMRS-0023 / P0; SA-0028] Response allow-list, array langsung (parity `/users`). */
  @Get("staff")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard, PermissionsGuard, RequireHospitalAdminGuard)
  @RequirePermissions("users.read")
  @InternalAudience("staff")
  listStaff(@Req() req: InternalRequest, @Query() query: PaginationQueryDto) {
    return this.users.listHospitalStaffForInternal(
      req.user.hospitalId,
      { page: query.page, limit: query.limit, q: query.q },
      req.user.permissions
    );
  }

  /**
   * [SA-SIMRS-0028 / B] Buat staf RS milik sesi. Tenant HANYA
   * `principal.hospitalId`; body `hospitalId` ditolak whitelist 400.
   * CSRF double-submit eksplisit (F-1); throttle `long` 20/menit;
   * actor audit = `@ActorId()` User.id lokal.
   */
  @Post("staff")
  @SkipThrottle({ login: true })
  @Throttle({ long: { limit: 20, ttl: 60000 } })
  @UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard, RequireHospitalAdminGuard)
  @RequirePermissions("users.write")
  @InternalAudience("staff")
  createStaff(
    @Body() dto: InternalCreateStaffDto,
    @ActorId() actorId: string,
    @Req() req: InternalRequest
  ) {
    this.assertCsrfDoubleSubmit(req);
    if (!req.user.hospitalId) throw authError.tenantMissing();
    return this.users.createStaffForInternal(actorId, req.user.hospitalId, dto);
  }

  /**
   * [SA-SIMRS-0028 / C; SA-SIMRS-0030] Ubah nama/email/status dan/atau
   * SATU role (`roleKey`) staf RS milik sesi. Whitelist ketat (400 untuk
   * field di luar DTO); target lintas RS / PATIENT → 404, reserved → 403 (F-2).
   */
  @Put("staff/:id")
  @SkipThrottle({ login: true })
  @Throttle({ long: { limit: 20, ttl: 60000 } })
  @UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard, RequireHospitalAdminGuard)
  @RequirePermissions("users.write")
  @InternalAudience("staff")
  updateStaff(
    @Param("id") id: string,
    @Body() dto: InternalUpdateStaffDto,
    @ActorId() actorId: string,
    @Req() req: InternalRequest
  ) {
    this.assertCsrfDoubleSubmit(req);
    if (!req.user.hospitalId) throw authError.tenantMissing();
    return this.users.updateStaffForInternal(actorId, req.user.hospitalId, id, dto);
  }

  /**
   * [SA-SIMRS-0027 / DEV-0045] Profil RS milik sesi (pintu internal SAJA).
   * Tenant = `principal.hospitalId` dari DB, TIDAK ada @Param/@Query/@Body tenant.
   * `hospitals.read` + assertion role `HOSPITAL_ADMIN` (guard khusus) → 403 penuh
   * untuk non-admin. Allow-list 6 field; `code` read-only.
   */
  @Get("hospital")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard, PermissionsGuard, RequireHospitalAdminGuard)
  @RequirePermissions("hospitals.read")
  @InternalAudience("staff")
  getHospitalProfile(@Req() req: InternalRequest) {
    if (!req.user.hospitalId) throw authError.tenantMissing();
    return this.hospitals.getTenantProfile(req.user.hospitalId);
  }

  /**
   * [SA-SIMRS-0027 / F-3, F-4, F-5] Ubah 4 field kontak RS milik sesi.
   * `updateTenantProfile` membangun data eksplisit 4 field + audit transaksional;
   * TIDAK memanggil HospitalsService.update (logoUrl/status tetap jalur SSO).
   * CSRF double-submit wajib pasangan cookie+header (CsrfGuard membandingkan
   * token + Origin; handler menolak bila salah satu tidak ada).
   * Throttle PATCH 20/menit pada bucket `long`.
   */
  @Patch("hospital")
  @SkipThrottle({ login: true })
  @Throttle({ long: { limit: 20, ttl: 60000 } })
  @UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard, RequireHospitalAdminGuard)
  @RequirePermissions("hospitals.read")
  @InternalAudience("staff")
  updateHospitalProfile(
    @Body() dto: InternalUpdateHospitalDto,
    @ActorId() actorId: string,
    @Req() req: InternalRequest
  ) {
    const cookieToken = readCookieHeader(req.headers?.cookie, INTERNAL_CSRF_COOKIE);
    const rawHeaderToken = req.headers?.["x-csrf-token"];
    const headerToken = typeof rawHeaderToken === "string" ? rawHeaderToken.trim() || null : null;
    if (!cookieToken || !headerToken) throw authError.csrfInvalid();
    if (Object.keys(dto).length === 0) throw authError.validationFailed("Tidak ada perubahan");
    if (!req.user.hospitalId) throw authError.tenantMissing();
    return this.hospitals.updateTenantProfile(actorId, req.user.hospitalId, dto);
  }

  /** Login publik: anti-enumerasi, throttle IP/akun terpisah Origin check. */
  @Post("login")
  @SkipThrottle({ login: true })
  @UseGuards(CsrfGuard, InternalLoginThrottleGuard)
  async login(@Body() dto: InternalLoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const auth = await this.loginService.login({
      email: dto.email,
      password: dto.password,
      ip: req.ip,
      userAgent: req.headers?.["user-agent"],
      deviceInfo: req.headers?.["user-agent"]
    });
    this.issue(res, auth);
    return { message: "Login berhasil", kind: "INTERNAL_STAFF" };
  }

  /**
   * [F4] Publik: token aktivasi/reset sekali pakai + newPassword → passwordHash.
   * TANPA sesi, TANPA cookie internal diterbitkan di sini (login tetap terpisah).
   * Origin/Sec-Fetch-Site + throttle bersifat publik (kontrak §4).
   */
  @Post("activate")
  @Throttle({ login: { limit: 10, ttl: 60000 } })
  @UseGuards(CsrfGuard)
  async activate(@Body() dto: InternalActivateDto, @Req() req: Request) {
    return this.adminUsers.activate(dto, {
      ip: req.ip,
      userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : undefined
    });
  }

  /**
   * [Batch 2 / C2-b] Pintu internal HOSPITAL_ADMIN: minta tautan reset untuk
   * staf RS-nya sendiri. Izin `users.write` + tenant DARI SESII (bukan body).
   * /admin TETAP SSO-only — endpoint ini TIDAK membuka /admin untuk internal.
   * Token lama (aktivasi/reset) langsung dicabut; TANPA email/SMTP.
   */
  @Post("password/forgot")
  @Throttle({ login: { limit: 5, ttl: 60000 } })
  @UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard, RequireHospitalAdminGuard)
  @RequirePermissions("users.write")
  @InternalAudience("staff")
  async forgotPassword(@Body() dto: InternalForgotPasswordDto, @Req() req: InternalRequest) {
    this.assertCsrfDoubleSubmit(req);
    const principal = req.user;
    return this.adminUsers.resetPasswordForStaff(
      { userId: dto.userId },
      {
        actorId: principal.localUserId ?? principal.userId,
        ip: req.ip,
        userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : undefined,
        hospitalId: principal.hospitalId,
        permissions: principal.permissions
      }
    );
  }

  /**
   * [Batch 2 / C2-b] Publik tapi terikat token: HANYA token `RESET` yang bisa
   * dipakai di jalur ini (token `ACTIVATION` tetap lewat /activate). Throttle +
   * CSRF sama seperti /activate; token tidak dicatat di log.
   */
  @Post("password/reset")
  @Throttle({ login: { limit: 10, ttl: 60000 } })
  @UseGuards(CsrfGuard)
  async resetWithToken(@Body() dto: InternalActivateDto, @Req() req: Request) {
    return this.adminUsers.activate(
      dto,
      {
        ip: req.ip,
        userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : undefined
      },
      ["RESET"]
    );
  }

  /** Rotasi token sesi + CSRF; reuse token lama → 401 session-revoked. */
  @Post("refresh")
  @Throttle({ login: { limit: 10, ttl: 60000 } })
  @SkipInternalCookieReissue()
  @UseGuards(InternalSessionGuard, CsrfGuard)
  @InternalAudience("staff")
  async refresh(@Req() req: InternalRequest, @Res({ passthrough: true }) res: Response) {
    const auth = await this.loginService.refresh(req.internalSession);
    this.issue(res, auth);
    return { message: "Sesi diperbarui" };
  }

  /** Ganti password: policy 12 char, revoke semua sesi lama, terbitkan satu baru. */
  @Post("password/change")
  @Throttle({ login: { limit: 5, ttl: 60000 } })
  @SkipInternalCookieReissue()
  @UseGuards(InternalSessionGuard, CsrfGuard)
  @InternalAudience("staff")
  async changePassword(
    @Body() dto: InternalChangePasswordDto,
    @Req() req: InternalRequest,
    @Res({ passthrough: true }) res: Response
  ) {
    const auth = await this.loginService.changePassword({
      userId: req.user.userId,
      session: req.internalSession,
      currentPassword: dto.currentPassword,
      newPassword: dto.newPassword
    });
    this.issue(res, auth);
    return { message: "Password berhasil diubah" };
  }

  /**
   * Daftar sesi aktif milik sendiri (tanpa token/hash).
   * [DEV-SIMRS-0055] Kembalikan array langsung — envelope `{ success, data }`
   * sudah diterapkan global `ResponseInterceptor` (double-wrap sebelumnya
   * menghasilkan `{ success, data: { data: [...] } }` dan memecah FE `.map`).
   */
  @Get("sessions")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard)
  @InternalAudience("staff")
  async listSessions(@Req() req: InternalRequest) {
    return this.loginService.listSessions(req.user.userId, req.internalSession.id);
  }

  /** Cabut satu sesi (sessionId) atau semua sesi lain (tanpa sessionId). */
  @Delete("sessions")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard, CsrfGuard)
  @InternalAudience("staff")
  async revokeSession(@Body() dto: InternalRevokeSessionDto, @Req() req: InternalRequest) {
    if (dto.sessionId === req.internalSession.id) {
      throw authError.validationFailed("Gunakan logout untuk mencabut sesi saat ini");
    }
    const revoked = dto.sessionId
      ? await this.loginService.revokeSession(req.user.userId, dto.sessionId, req.internalSession.id)
      : await this.loginService.revokeOthers(req.user.userId, req.internalSession.id);
    return { message: "Sesi dicabut", revoked };
  }

  @Post("logout")
  @SkipThrottle({ login: true })
  @UseGuards(CsrfGuard)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await performInternalLogout({
      sessions: this.sessions,
      cookieHeader: req.headers?.cookie,
      res
    });
    return { message: "Logout berhasil" };
  }
}
