/**
 * @file auth.module.ts — migrasi SSO (K1): PassportModule/JwtModule DIHAPUS.
 * Pengganti: SupabaseSsoGuard (RS256 via JWKS prod + cache). Tanpa sesi Redis/MFA lokal.
 */
import { Module } from "@nestjs/common";

import { PrismaModule } from "../../shared/prisma/prisma.module";
import { AdminModule } from "../admin/admin.module";
import { AuditLogsModule } from "../audit-logs/audit-logs.module";
import { UsersModule } from "../users/users.module";

import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { CsrfGuard } from "./csrf.guard";
import { DoorResolutionGuard } from "./door-resolution.guard";
import { InternalAuthController } from "./internal-auth.controller";
import { InternalLoginThrottleGuard } from "./internal-login-throttle.guard";
import { InternalLoginService } from "./internal-login.service";
import { InternalSessionGuard } from "./internal-session.guard";
import { InternalSessionService } from "./internal-session.service";
import { SsoExchangeService } from "./sso-exchange.service";
import { SupabaseSsoGuard } from "./supabase-sso.guard";

@Module({
  imports: [UsersModule, AuditLogsModule, PrismaModule, AdminModule],
  controllers: [AuthController, InternalAuthController],
  providers: [
    AuthService,
    SupabaseSsoGuard,
    SsoExchangeService,
    // [F1] Pintu internal — guard kanonis SSO TIDAK diubah.
    InternalSessionService,
    InternalSessionGuard,
    InternalLoginService,
    InternalLoginThrottleGuard,
    CsrfGuard,
    DoorResolutionGuard
  ],
  exports: [
    AuthService,
    SupabaseSsoGuard,
    SsoExchangeService,
    InternalSessionService,
    InternalSessionGuard,
    InternalLoginService,
    InternalLoginThrottleGuard,
    CsrfGuard,
    DoorResolutionGuard
  ]
})
export class AuthModule {}
