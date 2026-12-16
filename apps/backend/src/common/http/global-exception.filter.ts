/**
 * @file global-exception.filter.ts
 * @path apps/backend/src/common/http/global-exception.filter.ts
 * @description Filter exception global: format error response konsisten.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus } from "@nestjs/common";
import type { Request, Response } from "express";

function normalizeMessage(payload: unknown, fallback: string): string {
  if (typeof payload === "string") return payload;
  if (Array.isArray(payload)) return payload.join(", ");
  if (payload && typeof payload === "object" && "message" in payload) {
    const value = (payload as { message?: unknown }).message;
    if (typeof value === "string") return value;
    if (Array.isArray(value)) return value.join(", ");
  }
  return fallback;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = "Internal server error";
    let code: string | undefined;
    let maintenanceScope: string | undefined;
    let maintenanceEndsAt: string | null | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      message = normalizeMessage(response, exception.message);
      if (response && typeof response === "object" && !Array.isArray(response)) {
        const payload = response as Record<string, unknown>;
        if (typeof payload.code === "string") code = payload.code;
        if (typeof payload.scope === "string") maintenanceScope = payload.scope;
        if (payload.endsAt !== undefined) {
          maintenanceEndsAt =
            payload.endsAt === null ? null : String(payload.endsAt);
        }
      }
    } else if (exception instanceof Error && "code" in exception) {
      // SA-SIMRS-0018: pesan Prisma mentah (nama field/kolom/FK) TIDAK pernah
      // dikirim ke klien — hanya status + pesan ramah + kode tetap.
      const rawCode = (exception as { code?: unknown }).code;
      const dbCode = typeof rawCode === "string" && /^P\d{4}$/.test(rawCode) ? rawCode : "";
      status = HttpStatus.BAD_REQUEST;
      if (dbCode === "P2002") {
        status = HttpStatus.CONFLICT;
        message = "Data dengan nilai tersebut sudah ada. Periksa kembali dan coba lagi.";
      } else if (dbCode === "P2003" || dbCode === "P2004") {
        status = HttpStatus.UNPROCESSABLE_ENTITY;
        message = "Data terkait tidak valid — periksa kembali input Anda.";
      } else if (dbCode === "P2025") {
        message = "Data tidak ditemukan";
      } else {
        message = "Permintaan tidak dapat diproses";
      }
      if (dbCode) code = dbCode;
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    res.status(status).json({
      success: false,
      error: {
        status,
        message,
        ...(code ? { code } : {}),
        ...(maintenanceScope ? { scope: maintenanceScope } : {}),
        ...(maintenanceEndsAt !== undefined ? { endsAt: maintenanceEndsAt } : {}),
        path: req.url,
        timestamp: new Date().toISOString()
      }
    });
  }
}

