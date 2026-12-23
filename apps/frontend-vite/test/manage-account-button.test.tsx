/**
 * @file manage-account-button.test.tsx — [DEV-SIMRS-0054] regresi tombol
 *   "Kelola akun saya" di /dashboard/hospital-profile → /dashboard/profile.
 * @description Murni (tanpa browser/fetch/secret/PII). Memastikan tautan
 *   eksplisit, navigasi deterministik, guard requireEntry profil tidak 403
 *   untuk HOSPITAL_ADMIN, dan menu sidebar tetap tersembunyi.
 */
import { readFileSync } from "node:fs";

import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
  RouterProvider
} from "@tanstack/react-router";
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { buildNavGroups, canAccessEntry, NAV_BY_ID } from "../src/lib/nav/registry";
import { ManageAccountLink } from "../src/routes/dashboard-hospital-profile";
import type { AuthUser } from "../src/lib/types";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const HA: AuthUser = {
  id: "u.invalid",
  email: "ha@example.invalid",
  name: "Hospital Admin",
  status: "ACTIVE",
  roles: ["HOSPITAL_ADMIN"],
  permissions: ["hospitals.read", "users.read"],
  hospitalId: "h.invalid"
};

const ADMIN_SSO: AuthUser = {
  id: "u.sso.invalid",
  email: "admin@example.invalid",
  name: "System Admin",
  status: "ACTIVE",
  roles: ["SYSTEM_ADMIN"],
  permissions: ["*"],
  ssoPrincipal: "ADMIN_SSO"
};

describe("DEV-SIMRS-0054 — tombol Kelola akun saya membuka /dashboard/profile", () => {
  it("tombol memakai Link to /dashboard/profile + onClick navigate eksplisit", () => {
    const page = read("../src/routes/dashboard-hospital-profile.tsx");
    expect(page).toContain("export function ManageAccountLink()");
    expect(page).toContain('to="/dashboard/profile"');
    expect(page).toContain("Kelola akun saya");
    expect(page).toContain("event.preventDefault()");
    expect(page).toContain('void navigate({ to: "/dashboard/profile" })');
    expect(page).toContain("<ManageAccountLink />");
  });

  it("render aktual <a href='/dashboard/profile'>Kelola akun saya</a>", async () => {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const hospitalProfileRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "dashboard/hospital-profile",
      component: () => <ManageAccountLink />
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([hospitalProfileRoute]),
      history: createMemoryHistory({ initialEntries: ["/dashboard/hospital-profile"] })
    });
    await router.load();

    const html = renderToStaticMarkup(<RouterProvider router={router} />);
    expect(html).toContain('href="/dashboard/profile"');
    expect(html).toContain("Kelola akun saya");
    expect(html).toContain("<a ");
    expect(html).not.toContain("<button");
  });

  it("navigasi ke /dashboard/profile lolos guard HOSPITAL_ADMIN (bukan 403) dan render Akun Saya", async () => {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const profileRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "dashboard/profile",
      beforeLoad: () => {
        // Menggambarkan requireEntry(location, "profile", context.me) di router.tsx
        if (!canAccessEntry(HA, NAV_BY_ID["profile"])) throw redirect({ to: "/403" });
        return { me: HA };
      },
      component: () => <div>Akun Saya</div>
    });
    const forbiddenRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "403",
      component: () => <div>403</div>
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([profileRoute, forbiddenRoute]),
      history: createMemoryHistory({ initialEntries: ["/dashboard/hospital-profile"] })
    });

    // HOSPITAL_ADMIN: onClick → navigate({ to: "/dashboard/profile" }) → Akun Saya
    await router.load();
    router.history.push("/dashboard/profile");
    await router.load();
    expect(router.state.location.pathname).toBe("/dashboard/profile");
    const html = renderToStaticMarkup(<RouterProvider router={router} />);
    expect(html).toContain("Akun Saya");
    expect(html).not.toContain("403");
  });

  it("route existing, requireEntry aktif, data /auth/internal/me, menu sidebar tetap hidden", () => {
    const routerSource = read("../src/router.tsx");
    const profilePage = read("../src/routes/dashboard-profile.tsx");
    const profileApi = read("../src/lib/internal-profile-api.ts");
    const internalAuthApi = read("../src/lib/internal-auth-api.ts");

    expect(routerSource).toContain('path: "dashboard/profile"');
    expect(routerSource).toContain('requireEntry(location, "profile", context.me)');
    expect(profilePage).toContain('title="Akun Saya"');
    expect(profilePage).toContain("fetchInternalProfile");
    expect(profileApi).toContain("fetchInternalMe()");
    expect(internalAuthApi).toContain('"/v1/auth/internal/me"');

    const entry = NAV_BY_ID["profile"];
    expect(entry.hidden).toBe(true);
    expect(entry.href).toBe("/dashboard/profile");
    expect(entry.door).toBe("internal");
    expect(canAccessEntry(HA, entry)).toBe(true);
    expect(canAccessEntry(ADMIN_SSO, entry)).toBe(false);
    expect(buildNavGroups(HA).flatMap((g) => g.items.map((i) => i.url))).not.toContain("/dashboard/profile");
  });
});
