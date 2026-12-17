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
 *   Rute /auth/internal/mfa/* TIDAK didaftarkan → 404 (D5, MFA DEFERRED).
 * @see plan/sa_simrs_0020_f1_contract.md §6.1, §8
 */

import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req, Res, UseGuards } from "@nestjs/common";
import { SkipThrottle, Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";

import { RequirePermissions } from "../../common/auth/permissions.decorator";
import { PermissionsGuard } from "../../common/auth/permissions.guard";
import type { InternalRequestUser } from "../../common/auth/principal";
import { PaginationQueryDto } from "../../common/pagination/pagination";
import { AdminUsersService } from "../admin/admin-users.service";
import { InternalActivateDto } from "../admin/dto/admin-activate.dto";
import { UsersService } from "../users/users.service";

import { CsrfGuard } from "./csrf.guard";
import { InternalChangePasswordDto } from "./dto/internal-change-password.dto";
import { InternalForgotPasswordDto } from "./dto/internal-forgot-password.dto";
import { InternalLoginDto } from "./dto/internal-login.dto";
import { InternalRevokeSessionDto } from "./dto/internal-revoke-session.dto";
import { SetHospitalRoleEnabledDto } from "./dto/set-hospital-role-enabled.dto";
import { HospitalRolesService } from "./hospital-roles.service";
import { InternalAudience } from "./internal-audience.decorator";
import { authError } from "./internal-auth.errors";
import { SkipInternalCookieReissue } from "./internal-cookie-reissue.decorator";
import { InternalLoginThrottleGuard } from "./internal-login-throttle.guard";
import { InternalLoginService, type IssuedInternalAuth } from "./internal-login.service";
import { performInternalLogout } from "./internal-logout.util";
import {
  applyInternalCookieHeaders,
  internalCsrfCookieHeader,
  internalStaffCookieHeader
} from "./internal-session-cookie.util";
import { InternalSessionGuard } from "./internal-session.guard";
import type { InternalDoorSession } from "./internal-session.service";
import { InternalSessionService } from "./internal-session.service";

type InternalRequest = Request & { user: InternalRequestUser; internalSession: InternalDoorSession };

@Controller("auth/internal")
export class InternalAuthController {
  constructor(
    private readonly sessions: InternalSessionService,
    private readonly loginService: InternalLoginService,
    private readonly adminUsers: AdminUsersService,
    private readonly users: UsersService,
    private readonly hospitalRoles: HospitalRolesService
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
  @UseGuards(InternalSessionGuard, PermissionsGuard)
  @RequirePermissions("users.read")
  @InternalAudience("staff")
  listStaffAssignableRoles(@Req() req: InternalRequest) {
    if (!req.user.permissions.includes("users.read")) throw authError.insufficientPermissions();
    if (!req.user.hospitalId) throw authError.tenantMissing();
    // [SA-SIMRS-0024] Role yang sudah dinonaktifkan RS ini TIDAK ditawarkan.
    return this.users.listAssignableRoles({
      hospitalId: req.user.hospitalId,
      permissions: req.user.permissions
    });
  }

  /**
   * [SA-SIMRS-0024 / P1] Ketersediaan peran RS milik principal. Tanpa grant baru
   * (`users.read` sudah dimiliki HOSPITAL_ADMIN). Tenant DARI SESII, bukan body.
   */
  @Get("hospital-roles")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard, PermissionsGuard)
  @RequirePermissions("users.read")
  @InternalAudience("staff")
  listHospitalRoles(@Req() req: InternalRequest) {
    return this.hospitalRoles.list({
      actorId: req.user.localUserId ?? req.user.userId,
      hospitalId: req.user.hospitalId,
      permissions: req.user.permissions
    });
  }

  /**
   * [SA-SIMRS-0024 / P1] Toggle ketersediaan peran RS. Filter KOMPOSIT
   * `(hospitalId sesi, roleId)` + 404 bila tidak ada; reserved/pinned/in-use
   * ditolak. Audit ROLE_CHANGE satu transaksi.
   */
  @Put("hospital-roles/:roleId")
  @Throttle({ login: { limit: 10, ttl: 60000 } })
  @UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard)
  @RequirePermissions("users.write")
  @InternalAudience("staff")
  setHospitalRoleEnabled(
    @Param("roleId") roleId: string,
    @Body() dto: SetHospitalRoleEnabledDto,
    @Req() req: InternalRequest
  ) {
    return this.hospitalRoles.setEnabled(roleId.trim(), dto.enabled, {
      actorId: req.user.localUserId ?? req.user.userId,
      hospitalId: req.user.hospitalId,
      permissions: req.user.permissions,
      ip: req.ip,
      userAgent: typeof req.headers?.["user-agent"] === "string" ? req.headers["user-agent"] : undefined
    });
  }

  /** [SA-SIMRS-0023 / P0] Response allow-list, array langsung (parity `/users`). */
  @Get("staff")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard, PermissionsGuard)
  @RequirePermissions("users.read")
  @InternalAudience("staff")
  listStaff(@Req() req: InternalRequest, @Query() query: PaginationQueryDto) {
    return this.users.listHospitalStaffForInternal(
      req.user.hospitalId,
      { page: query.page, limit: query.limit, q: query.q },
      req.user.permissions
    );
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
  @UseGuards(InternalSessionGuard, CsrfGuard, PermissionsGuard)
  @RequirePermissions("users.write")
  @InternalAudience("staff")
  async forgotPassword(@Body() dto: InternalForgotPasswordDto, @Req() req: InternalRequest) {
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

  /** Daftar sesi aktif milik sendiri (tanpa token/hash). */
  @Get("sessions")
  @SkipThrottle({ login: true })
  @UseGuards(InternalSessionGuard)
  @InternalAudience("staff")
  async listSessions(@Req() req: InternalRequest) {
    return {
      data: await this.loginService.listSessions(req.user.userId, req.internalSession.id)
    };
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
