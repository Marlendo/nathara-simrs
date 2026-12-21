/**
 * SA-SIMRS-0025 — bucket `login` HANYA untuk kredensial + admin tidak kena 5/menit.
 *
 * Runner: bun test apps/backend/test/admin-throttle
 *
 * ZERO dependency baru, ZERO secret/PII, ZERO koneksi DB/infra. Buksi murni:
 * (a) pure `skipIf` path-based, (b) defence-in-depth decorator pada 5 controller,
 * (c) limit `short`/`long` dan limit kredensial TIDAK berubah.
 */
import "reflect-metadata";

import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { ExecutionContext } from "@nestjs/common";
import { describe, expect, it } from "bun:test";

import {
  isCredentialThrottlePath,
  loginThrottleSkipIf,
  normalizeThrottlePath
} from "../../src/common/http/login-throttle.util";

// import.meta.dir = apps/backend/test/admin-throttle → ROOT = apps/backend.
const ROOT = join(import.meta.dir, "../..");
const src = (relative: string) =>
  readFileSync(join(ROOT, relative.replace(/^apps\/backend\//, "")), "utf8");

function contextFor(url: string): ExecutionContext {
  return {
    switchToHttp: () => ({ getRequest: () => ({ originalUrl: url }) })
  } as unknown as ExecutionContext;
}

const CREDENTIAL_PATHS = [
  "/v1/auth/sso/login",
  "/v1/auth/sso/exchange",
  "/v1/auth/internal/login",
  "/v1/auth/internal/activate",
  "/v1/auth/internal/password/forgot",
  "/v1/auth/internal/password/reset",
  "/v1/auth/internal/password/change",
  "/v1/auth/internal/refresh"
];

const DATA_PATHS = [
  "/v1/users",
  "/v1/permissions",
  "/v1/admin/roles",
  "/v1/admin",
  "/v1/hospitals",
  "/v1/auth/me",
  "/v1/auth/sso/logout",
  "/v1/auth/internal/me",
  "/v1/patients"
];

describe("SA-0025 — ruang lingkup bucket login", () => {
  it("route kredensial TIDAK di-skip (bucket 5/menit tetap aktif)", () => {
    for (const path of CREDENTIAL_PATHS) {
      expect(isCredentialThrottlePath(path)).toBe(true);
      expect(loginThrottleSkipIf(contextFor(path))).toBe(false);
    }
  });

  it("endpoint data/admin di-skip → tidak menghabiskan bucket login", () => {
    for (const path of DATA_PATHS) {
      expect(isCredentialThrottlePath(path)).toBe(false);
      expect(loginThrottleSkipIf(contextFor(path))).toBe(true);
    }
  });

  it("query/token & trailing slash tidak mengubah keputusan", () => {
    expect(normalizeThrottlePath("/v1/auth/internal/activate?token=abc#x")).toBe(
      "/v1/auth/internal/activate"
    );
    expect(loginThrottleSkipIf(contextFor("/v1/auth/sso/login?next=/admin"))).toBe(false);
    expect(loginThrottleSkipIf(contextFor("/v1/users/?page=1"))).toBe(true);
    // req.path fallback (tanpa originalUrl) tetap bekerja.
    expect(
      loginThrottleSkipIf({
        switchToHttp: () => ({ getRequest: () => ({ path: "/v1/auth/sso/exchange" }) })
      } as unknown as ExecutionContext)
    ).toBe(false);
  });

  it("short(10/detik) & long(100/menit) tidak berubah; skipIf hanya di bucket login", () => {
    const module = src("apps/backend/src/app.module.ts");
    expect(module).toContain('name: "short"');
    expect(module).toContain("ttl: 1000");
    expect(module).toContain("limit: 10");
    expect(module).toContain('name: "long"');
    expect(module).toContain("ttl: 60000");
    expect(module).toContain("limit: 100");
    expect(module).toContain("skipIf: loginThrottleSkipIf");
    // Tidak ada skipIf pada short/long (proteksi burst tetap utuh).
    expect(module.match(/skipIf:/g) ?? []).toHaveLength(1);
  });

  it("limit kredensial tidak dilonggarkan (override @Throttle tetap)", () => {
    const sso = src("apps/backend/src/modules/auth/auth.controller.ts");
    expect(sso).toContain('@Throttle({ login: { limit: 5, ttl: 60000 } })');
    expect(sso).toContain('@Throttle({ login: { limit: 20, ttl: 60000 } })');
    const internal = src("apps/backend/src/modules/auth/internal-auth.controller.ts");
    expect(internal).toContain('@Throttle({ login: { limit: 10, ttl: 60000 } })');
    expect(internal).toContain('@Throttle({ login: { limit: 5, ttl: 60000 } })');
  });
});

describe("SA-0025 — defence-in-depth controller admin", () => {
  it("5 controller halaman /admin skip bucket login", () => {
    for (const name of ["admin", "users", "permissions", "roles", "hospitals"]) {
      const code = src(`apps/backend/src/modules/${name}/${name}.controller.ts`);
      expect(code).toContain('@SkipThrottle({ login: true })');
    }
  });

  it("log 429 tidak lagi dibatasi /v1/auth/* (storm data terlihat)", () => {
    const guard = src("apps/backend/src/common/http/auth-throttler.guard.ts");
    expect(guard).toContain("`throttle-429 path=${path}");
    expect(guard).not.toContain('path.startsWith("/v1/auth/")');
  });
});
