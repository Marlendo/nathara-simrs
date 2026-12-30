/**
 * @file department_layout_padding.test.tsx — [DEV-SIMRS-0069] regresi padding
 *   halaman daftar & detail departemen memakai `PageContainer` standar
 *   (pola D4 / DEV-SIMRS-0052, DEV-SIMRS-0057).
 * @description Murni SSR (tanpa browser/secret/PII). Memastikan seluruh state
 *   (loading, error, konten utama) dibungkus container padding yang sama
 *   dengan appointments/queues/dashboard-visits/dashboard-profile.
 */
import { readFileSync } from "node:fs";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider
} from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "bun:test";
import type { QueryKey } from "@tanstack/react-query";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";

import { api } from "../src/lib/api";
import { getDepartmentMembers, listDepartments } from "../src/lib/hospital-admin-api";
import { getMyProfile } from "../src/lib/profile-api";
import DepartmentsPage from "../src/routes/dashboard-departments";
import DashboardDepartmentsDetailPage from "../src/routes/dashboard-departments-detail";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const EXPECTED_ROOT_CLASS =
  'class="mx-auto w-full space-y-6 px-4 py-6 md:px-6 max-w-[1600px]"';
const DEPT_ID = "dept.padding.invalid";

const DEPARTMENTS_HTTP = {
  success: true,
  data: [
    {
      id: DEPT_ID,
      code: "UJI",
      name: "Departemen Uji",
      description: null,
      hospitalId: "h.invalid",
      _count: { doctors: 1, users: 0 }
    }
  ]
};

const PROFILE_HTTP = {
  success: true,
  data: {
    id: "u.padding.invalid",
    email: "padding@example.invalid",
    name: "Admin Uji",
    status: "ACTIVE",
    roles: ["HOSPITAL_ADMIN"],
    permissions: ["departments.read", "departments.write"],
    hospitalId: "h.invalid",
    mfaEnabled: false
  }
};

const MEMBERS_HTTP = {
  success: true,
  data: {
    id: DEPT_ID,
    code: "UJI",
    name: "Departemen Uji",
    description: null,
    hospitalId: "h.invalid",
    _count: { doctors: 0, users: 0 },
    doctors: [],
    staff: []
  }
};

const CANDIDATES_HTTP = {
  success: true,
  data: { data: [], meta: { page: 1, limit: 50, total: 0 } }
};

const originalApiGet = api.get;
const THROW_404 = Symbol("404");

function mockApiGet(routes: Record<string, unknown>) {
  api.get = (async (url: string) => {
    const key = String(url).split("?")[0];
    if (!(key in routes)) throw new Error(`Unexpected GET ${key}`);
    if (routes[key] === THROW_404) {
      const error = new Error("Request failed with status code 404") as Error & {
        isAxiosError?: boolean;
        response?: { status: number };
      };
      error.isAxiosError = true;
      error.response = { status: 404 };
      throw error;
    }
    return { data: routes[key] };
  }) as typeof api.get;
}

afterEach(() => {
  api.get = originalApiGet;
});

function newClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // SSR test: cache diisi eksplisit via prefetch/fetchQuery, tanpa refetch saat render.
        enabled: false,
        refetchOnMount: false,
        retry: false,
        staleTime: Number.POSITIVE_INFINITY
      }
    }
  });
}

async function renderPage(
  path: string,
  component: () => ReactElement,
  client: QueryClient
): Promise<string> {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    errorComponent: ({ error }) => <div role="alert">RENDER ERROR: {error.message}</div>
  });
  const pageRoute = createRoute({
    getParentRoute: () => rootRoute,
    path,
    component,
    errorComponent: ({ error }) => <div role="alert">RENDER ERROR: {error.message}</div>
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([pageRoute]),
    history: createMemoryHistory({ initialEntries: [`/${path}`] })
  });
  await router.load();
  return renderToString(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  ).replace(/<!--.*?-->/g, "");
}

async function renderList(client: QueryClient): Promise<string> {
  return renderPage("dashboard/departments", DepartmentsPage, client);
}

async function renderDetail(client: QueryClient): Promise<string> {
  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    errorComponent: ({ error }) => <div role="alert">RENDER ERROR: {error.message}</div>
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "dashboard/departments/$id",
    component: DashboardDepartmentsDetailPage,
    errorComponent: ({ error }) => <div role="alert">RENDER ERROR: {error.message}</div>
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([detailRoute]),
    history: createMemoryHistory({ initialEntries: [`/dashboard/departments/${DEPT_ID}`] })
  });
  await router.load();
  return renderToString(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  ).replace(/<!--.*?-->/g, "");
}

function loadingClient(queryKey: QueryKey) {
  const client = newClient();
  const query = client.getQueryCache().build(client, { queryKey });
  query.setState({ status: "pending", fetchStatus: "fetching", data: undefined, error: null });
  return client;
}

function expectSingleRootContainer(html: string, label: string) {
  expect(html, label).not.toContain("RENDER ERROR");
  expect(html, label).toContain(EXPECTED_ROOT_CLASS);
  expect(html.match(/mx-auto w-full space-y-6 px-4 py-6 md:px-6/g)?.length, label).toBe(1);
}

describe("DEV-SIMRS-0069 — daftar & detail departemen memakai PageContainer", () => {
  it("sumber list & detail memakai PageContainer pada loading, error, dan konten utama", () => {
    const list = read("../src/routes/dashboard-departments.tsx");
    const detail = read("../src/routes/dashboard-departments-detail.tsx");

    expect(list).toContain('import { PageContainer, PageHeader } from "@/components/shared/page";');
    expect(list.match(/<PageContainer>/g)?.length).toBe(3);
    expect(list.match(/<\/PageContainer>/g)?.length).toBe(3);
    expect(list).not.toContain('<div className="space-y-4">');

    expect(detail).toContain('import { PageContainer, PageHeader } from "@/components/shared";');
    expect(detail.match(/<PageContainer>/g)?.length).toBe(3);
    expect(detail.match(/<\/PageContainer>/g)?.length).toBe(3);
  });

  it("list: loading, error, dan konten utama memiliki padding standar tanpa double-padding", async () => {
    // Loading
    const loadingHtml = await renderList(loadingClient(["departments"]));
    expectSingleRootContainer(loadingHtml, "loading");
    expect(loadingHtml).toContain("Memuat departemen...");

    // Error
    mockApiGet({});
    const errorClient = newClient();
    try {
      await errorClient.fetchQuery({
        queryKey: ["departments"],
        queryFn: () => {
          throw new Error("Gagal memuat");
        }
      });
    } catch {
      // State error sengaja di-cache untuk merender ErrorState.
    }
    const errorHtml = await renderList(errorClient);
    expectSingleRootContainer(errorHtml, "error");
    expect(errorHtml).toContain("Gagal memuat");

    // Konten utama + header "Tambah departemen" di dalam container
    mockApiGet({ "/departments": DEPARTMENTS_HTTP });
    const mainClient = newClient();
    await mainClient.prefetchQuery({ queryKey: ["departments"], queryFn: listDepartments });
    const mainHtml = await renderList(mainClient);
    expectSingleRootContainer(mainHtml, "konten utama");
    const rootIndex = mainHtml.indexOf(EXPECTED_ROOT_CLASS);
    expect(mainHtml, "judul").toContain("Departemen");
    expect(mainHtml.indexOf("Departemen", rootIndex), "judul di dalam container").toBeGreaterThan(rootIndex);
    expect(mainHtml, "tombol").toContain("Tambah departemen");
    expect(mainHtml.indexOf("Tambah departemen", rootIndex), "tombol di dalam container").toBeGreaterThan(rootIndex);
    expect(mainHtml, "kartu departemen").toContain("1 anggota");
  });

  it("detail: loading, error, dan konten utama memiliki padding standar tanpa double-padding", async () => {
    // Loading
    const loadingHtml = await renderDetail(loadingClient(["department-members", DEPT_ID]));
    expectSingleRootContainer(loadingHtml, "loading");
    expect(loadingHtml).toContain("Memuat detail departemen...");

    // Error (404)
    mockApiGet({
      "/auth/me": PROFILE_HTTP,
      [`/departments/${DEPT_ID}/members`]: THROW_404
    });
    const errorClient = newClient();
    try {
      await errorClient.fetchQuery({
        queryKey: ["department-members", DEPT_ID],
        queryFn: () => getDepartmentMembers(DEPT_ID)
      });
    } catch {
      // State error 404 sengaja di-cache untuk merender ErrorState.
    }
    const errorHtml = await renderDetail(errorClient);
    expectSingleRootContainer(errorHtml, "error");
    expect(errorHtml).toContain("Departemen tidak tersedia");

    // Konten utama
    mockApiGet({
      "/auth/me": PROFILE_HTTP,
      [`/departments/${DEPT_ID}/members`]: MEMBERS_HTTP,
      [`/departments/${DEPT_ID}/members/candidates`]: CANDIDATES_HTTP
    });
    const mainClient = newClient();
    await Promise.all([
      mainClient.prefetchQuery({ queryKey: ["profile"], queryFn: getMyProfile }),
      mainClient.prefetchQuery({
        queryKey: ["department-members", DEPT_ID],
        queryFn: () => getDepartmentMembers(DEPT_ID)
      })
    ]);
    const mainHtml = await renderDetail(mainClient);
    expectSingleRootContainer(mainHtml, "konten utama");
    const rootIndex = mainHtml.indexOf(EXPECTED_ROOT_CLASS);
    expect(mainHtml, "judul detail").toContain("Departemen Uji (UJI)");
    expect(mainHtml.indexOf("Departemen Uji (UJI)", rootIndex)).toBeGreaterThan(rootIndex);
    expect(mainHtml, "tombol tambah anggota").toContain("Tambah anggota");
  });
});
