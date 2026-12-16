/**
 * @file notifications.controller.ts
 * @path apps/backend/src/modules/notifications/notifications.controller.ts
 * @description Controller REST API notifications: endpoint HTTP. Notifikasi in-app untuk pengguna.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Controller, Get, Param, Patch, Post, Body, Query, UseGuards } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { NotificationType } from "@prisma/client";

import { ActorId } from "../../common/auth/actor-id.decorator";
import { PaginationQueryDto } from "../../common/pagination/pagination";
import { SupabaseSsoGuard } from "../auth/supabase-sso.guard";

import { NotificationsService } from "./notifications.service";

@ApiTags("notifications")
@Controller("notifications")
@UseGuards(SupabaseSsoGuard)
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  list(@ActorId() userId: string, @Query() query: PaginationQueryDto) {
    return this.notifications.list(userId, query);
  }

  @Get("unread-count")
  unreadCount(@ActorId() userId: string) {
    return this.notifications.unreadCount(userId);
  }

  @Patch(":id/read")
  markRead(@ActorId() userId: string, @Param("id") id: string) {
    return this.notifications.markRead(userId, id);
  }

  @Post("read-all")
  markAllRead(@ActorId() userId: string) {
    return this.notifications.markAllRead(userId);
  }

  @Post()
  create(
    @ActorId() userId: string,
    @Body() body: { title: string; message: string; type?: NotificationType }
  ) {
    return this.notifications.create(userId, body);
  }
}
