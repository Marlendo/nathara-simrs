import { describe, expect, it } from "bun:test";
import router from "../src/router";

describe("smoke", () => {
  it("router instantiates with tombstone + FASE A full paths", () => {
    const fullPaths = Object.values(router.routesById).map((r) => r.fullPath);
    for (const p of [
      "/hospital-admin",
      "/hospital-admin/$",
      "/dashboard",
      "/dashboard/staff",
      "/dashboard/departments",
      "/dashboard/reports/daily",
      "/dashboard/profile",
      "/dashboard/hospital-profile",
      "/system-admin",
      "/system-admin/users"
    ]) {
      expect(fullPaths, p).toContain(p);
    }
  });

  it("[DEV-0044] /system-admin/etl & /system-admin/role-matrix terhapus", () => {
    const fullPaths = Object.values(router.routesById).map((r) => r.fullPath);
    expect(fullPaths).not.toContain("/system-admin/etl");
    expect(fullPaths).not.toContain("/system-admin/role-matrix");
  });
});
