/**
 * @file internal-auth.test.ts — [F3] unit test murni (tanpa DOM/dependency).
 * @path apps/frontend-vite/test/internal-auth.test.ts
 * @description Menjaga `safeNext` (anti open-redirect) dan pemetaan error login
 *   internal (anti-enumerasi + cooldown). Dijalankan: `bun test apps/frontend-vite/test`.
 */
import { describe, expect, it } from "bun:test";

import {
  formatRetrySeconds,
  isCooldownCode,
  mapInternalLoginError
} from "../src/lib/internal-auth-errors";
import { safeNext } from "../src/lib/sso/pkce";

describe("safeNext (F3 memakai validator SSO yang sama)", () => {
  it("menerima path internal yang diizinkan", () => {
    expect(safeNext("/dashboard")).toBe("/dashboard");
    expect(safeNext("/system-admin/settings?tab=x")).toBe("/system-admin/settings?tab=x");
    expect(safeNext("/staff/orders")).toBe("/staff/orders");
  });

  it("menolak redirect luar dan route sensitif", () => {
    for (const raw of [
      "//evil.tld/x",
      "https://evil.tld/x",
      "/\\evil.tld",
      "/dashboard/../evil",
      "/login",
      "/auth/callback",
      "/portal/billing",
      "/patient/profile",
      "javascript:alert(1)"
    ]) {
      expect(safeNext(raw), raw).toBe("/dashboard");
    }
  });

  it("fallback kosong ke /dashboard", () => {
    expect(safeNext(null)).toBe("/dashboard");
    expect(safeNext("")).toBe("/dashboard");
  });
});

describe("mapInternalLoginError", () => {
  it("invalid-credentials generik (tidak membocorkan ada/tidak akun)", () => {
    const a = mapInternalLoginError({ status: 401, code: "invalid-credentials", message: "Email tidak ditemukan" });
    const b = mapInternalLoginError({ status: 401, code: "invalid-credentials", message: "Password salah" });
    expect(a.message).toBe(b.message);
    expect(a.message).toBe("Email atau password salah.");
  });

  it("account-locked dan too-many-attempts membawa sisa waktu", () => {
    const locked = mapInternalLoginError({ status: 403, code: "account-locked", retryAfter: "900" });
    expect(locked.retryAfterSeconds).toBe(900);
    expect(formatRetrySeconds(locked.retryAfterSeconds)).toBe("15 menit");
    expect(isCooldownCode(locked.code)).toBe(true);

    const throttled = mapInternalLoginError({ status: 429, code: "too-many-attempts", retryAfterSeconds: 45 });
    expect(throttled.retryAfterSeconds).toBe(45);
    expect(formatRetrySeconds(throttled.retryAfterSeconds)).toBe("45 detik");
    expect(isCooldownCode(throttled.code)).toBe(true);
  });

  it("password-change-required dan account-disabled punya copy jelas", () => {
    expect(mapInternalLoginError({ status: 403, code: "password-change-required" }).message).toContain("diubah");
    expect(mapInternalLoginError({ status: 403, code: "account-disabled" }).message).toContain("hubungi admin");
  });

  it("fallback tidak menampilkan pesan mentah", () => {
    const fallback = mapInternalLoginError({ status: 500, code: "", message: "PrismaClientKnownRequestError: secret" });
    expect(fallback.message).not.toContain("Prisma");
    expect(fallback.code).toBe("unknown-error");
    const network = mapInternalLoginError({ status: 0 });
    expect(network.code).toBe("network-error");
  });
});
