/**
 * @file admin.module.ts
 * @path apps/backend/src/modules/admin/admin.module.ts
 * @description [F4] Wiring admin user/role management (pintu SSO sahaja).
 */

import { Module } from "@nestjs/common";

import { AdminRolesService } from "./admin-roles.service";
import { AdminUsersService } from "./admin-users.service";
import { AdminController } from "./admin.controller";

@Module({
  controllers: [AdminController],
  providers: [AdminUsersService, AdminRolesService],
  exports: [AdminUsersService, AdminRolesService]
})
export class AdminModule {}
