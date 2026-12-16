/**
 * @file actor-id.decorator.ts
 * @path apps/backend/src/common/auth/actor-id.decorator.ts
 * @description SA-SIMRS-0018: identitas AKTOR lokal (User.id / cuid) untuk FK
 *   `AuditLog.actorId` dan endpoint "mine". `sub` Supabase BUKAN identitas lokal.
 *   Fail-closed: tanpa `localUserId` (guard belum berjalan) → 401, bukan mengirim
 *   UUID Supabase ke kolom FK yang menghasilkan P2003.
 */
import { createParamDecorator, ExecutionContext, UnauthorizedException } from "@nestjs/common";

export const ActorId = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  const req = ctx.switchToHttp().getRequest<{ user?: { localUserId?: string } }>();
  const localUserId = req.user?.localUserId;
  if (!localUserId) {
    throw new UnauthorizedException("Identitas lokal tidak tersedia — silakan login ulang");
  }
  return localUserId;
});
