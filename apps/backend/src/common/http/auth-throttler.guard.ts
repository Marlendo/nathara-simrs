/**
 * @file auth-throttler.guard.ts
 * @path apps/backend/src/common/http/auth-throttler.guard.ts
 * @description SA-SIMRS-0014 observability + SA-SIMRS-0025: ThrottlerGuard jalan
 *   SEBELUM interceptor audit, jadi 429 tidak pernah tercatat. Subclass ini
 *   menulis SATU baris log tanpa IP/code/state/token saat throttle menolak
 *   path apa pun (0025: storm /v1/users sebelumnya tak terlihat karena log
 *   dibatasi /v1/auth/*). Perilaku limit/key TIDAK diubah — log saja.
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
    // TANPA nilai: tidak ada IP (tracker), code, state, token, atau body.
    // path sudah dibersihkan dari query (token aktivasi/reset tidak masuk log).
    this.logger.warn(
      `throttle-429 path=${path} method=${req.method ?? "-"} limit=${detail.limit} ttl=${detail.ttl}`
    );
    await super.throwThrottlingException(context, detail);
  }
}
