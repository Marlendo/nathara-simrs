/**
 * @file clinical-access.interceptor.ts
 * @path apps/backend/src/modules/clinical-access/clinical-access.interceptor.ts
 * @description [F7 / AC-3] PENERAPAN matriks peran tanpa guard baru dan tanpa
 * menyentuh controller F1–F6. Interceptor global berjalan SETELAH guard
 * (SupabaseSsoGuard tetap pintu depan), membaca metadata route Nest yang sudah
 * ada, lalu memanggil ClinicalAccessService.authorize().
 * Route di luar controller klinis tidak tersentuh; route klinis tanpa baris = 403.
 */

import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  RequestMethod
} from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { Reflector } from "@nestjs/core";
import { Observable } from "rxjs";

import { ClinicalAccessService, ClinicalActor } from "./clinical-access.service";

/** Kunci = `METHOD /controller/handler` persis seperti deklarasi decorator Nest. */
export function routeKey(reflector: Reflector, controller: Function, handler: Function): string | null {
  const methodCode = reflector.get<RequestMethod>(METHOD_METADATA, handler);
  if (typeof methodCode !== "number") return null;
  const method: string | undefined = RequestMethod[methodCode];
  if (!method) return null;

  // Controller HARUS diambil dari ExecutionContext.getClass(), BUKAN handler.constructor
  // (itu `Function`, bukan kelas controller → path hilang dan matriks salah cocok).
  const controllerPath = reflector.get<string>(PATH_METADATA, controller) ?? "";
  const handlerPath = reflector.get<string>(PATH_METADATA, handler) ?? "";
  const full = [controllerPath, handlerPath]
    .filter(Boolean)
    .join("/")
    .replace(/\/{2,}/g, "/")
    .replace(/\/$/, "");
  if (!full) return null;
  return `${method} /${full.replace(/^\/+/, "")}`;
}

@Injectable()
export class ClinicalAccessInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly access: ClinicalAccessService
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    const key = routeKey(this.reflector, context.getClass(), context.getHandler());
    if (!key) return next.handle();

    const req = context.switchToHttp().getRequest<{ user?: ClinicalActor }>();
    await this.access.authorize(req.user, key);
    return next.handle();
  }
}
