/**
 * @file auth-throttler.guard.ts
 * @path apps/backend/src/common/http/auth-throttler.guard.ts
 * @description SA-SIMRS-0014 observability: ThrottlerGuard jalan SEBELUM interceptor
 *   audit, jadi 429 auth tidak pernah tercatat. Subclass ini menulis SATU baris
 *   log tanpa IP/code/state/token saat throttle menolak route /v1/auth/*.
 *   Perilaku limit/key TIDAK diubah — hanya menambah log before super().
 */
import { ExecutionContext, Injectable, Logger } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";

/** Struktural identik dengan `ThrottlerLimitDetail` v6 (tanpa deep-import internal). */
type ThrottleDetail = {
  ttl: number;
  limit: number;
  key: string;
  tracker: string;
  totalHits: number;
  timeToExpire: number;
  isBlocked: boolean;
  timeToBlockExpire: number;
};

@Injectable()
export class AuthThrottlerGuard extends ThrottlerGuard {
  private readonly logger = new Logger(AuthThrottlerGuard.name);

  protected async throwThrottlingException(context: ExecutionContext, detail: ThrottleDetail): Promise<void> {
    const req = context
      .switchToHttp()
      .getRequest<{ originalUrl?: string; path?: string; method?: string }>();
    const path = (req.originalUrl ?? req.path ?? "").split("?")[0] ?? "";
    if (path.startsWith("/v1/auth/")) {
      // TANPA nilai: tidak ada IP (tracker), code, state, token, atau body.
      this.logger.warn(
        `throttle-429 auth path=${path} method=${req.method ?? "-"} limit=${detail.limit} ttl=${detail.ttl}`
      );
    }
    await super.throwThrottlingException(context, detail);
  }
}
