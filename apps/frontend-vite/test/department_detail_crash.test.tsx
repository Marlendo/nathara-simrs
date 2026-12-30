/**
 * @file department_detail_crash.test.tsx — [DEV-SIMRS-0068] regresi crash halaman
 *   detail departemen /dashboard/departments/$id saat membuka "Tambah anggota".
 * @description Fixture PERSIS bentuk respons HTTP BE (ResponseInterceptor
 *   `{ success, data }`, candidates = `{ success, data: { data, meta } }`),
 *   tanpa PII/secret/browser nyata.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider
} from "@tanstack/react-router";
import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup, renderToString } from "react-dom/server";

import { api } from "../src/lib/api";
import { getDepartmentCandidates, getDepartmentMembers } from "../src/lib/hospital-admin-api";
import { getMyProfile } from "../src/lib/profile-api";
import DashboardDepartmentsDetailPage, {
  DepartmentCandidatesList
} from "../src/routes/dashboard-departments-detail";

const DEPT_ID = "dept.invalid";

/** Bentuk persis body HTTP: ResponseInterceptor → { success, data }. */
const MEMBERS_EMPTY_HTTP = {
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

const MEMBERS_FILLED_HTTP = {
  success: true,
  data: {
    id: DEPT_ID,
    code: "UJI",
    name: "Departemen Uji",
    description: null,
    hospitalId: "h.invalid",
    _count: { doctors: 1, users: 1 },
    doctors: [
      {
        id: "doc.invalid",
        name: "Dokter Uji",
        code: "DK-UJI",
        type: "doctor",
        departmentId: DEPT_ID
      }
    ],
    staff: [
      {
        id: "staff.invalid",
        name: "Staf Uji",
        type: "staff",
        roleKeys: ["NURSE"],
        departmentId: DEPT_ID
      }
    ]
  }
};

/** Sama seperti GET /v1/doctors & /v1/appointments: interior { data, meta }. */
const CANDIDATES_EMPTY_HTTP = {
  success: true,
  data: { data: [], meta: { page: 1, limit: 50, total: 0 } }
};

const CANDIDATES_FILLED_HTTP = {
  success: true,
  data: {
    data: [
      {
        id: "doc.candidate.invalid",
        name: "Kandidat Dokter Uji",
        code: "DK-CAND",
        type: "doctor",
        departmentId: null,
        currentDepartmentCode: null,
        needsMove: false
      },
      {
        id: "staff.candidate.invalid",
        name: "Kandidat Staf Uji",
        type: "staff",
        roleKeys: ["NURSE"],
        departmentId: "dept.other.invalid",
        currentDepartmentCode: "OLD",
        needsMove: true
      }
    ],
    meta: { page: 1, limit: 50, total: 2 }
  }
};

const PROFILE_HTTP = {
  success: true,
  data: {
    id: "u.invalid",
    email: "u@example.invalid",
    name: "Admin Uji",
    status: "ACTIVE",
    roles: ["HOSPITAL_ADMIN"],
    permissions: ["departments.read", "departments.write"],
    hospitalId: "h.invalid",
    mfaEnabled: false
  }
};

function mockApiGet(routes: Record<string, unknown>) {
  const original = api.get;
  api.get = (async (url: string) => {
    const key = String(url).split("?")[0];
    if (!(key in routes)) throw new Error(`Unexpected GET ${key}`);
    return { data: routes[key] };
  }) as typeof api.get;
  return () => {
    api.get = original;
  };
}

function newClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } }
  });
}

async function prefetchDetail(
  client: QueryClient,
  membersHttp: unknown,
  candidatesHttp: unknown
): Promise<() => void> {
  const restore = mockApiGet({
    "/auth/me": PROFILE_HTTP,
    [`/departments/${DEPT_ID}/members`]: membersHttp,
    [`/departments/${DEPT_ID}/members/candidates`]: candidatesHttp
  });
  await Promise.all([
    client.prefetchQuery({ queryKey: ["profile"], queryFn: getMyProfile }),
    client.prefetchQuery({
      queryKey: ["department-members", DEPT_ID],
      queryFn: () => getDepartmentMembers(DEPT_ID)
    }),
    client.prefetchQuery({
      queryKey: ["department-candidates", DEPT_ID, "doctor", ""],
      queryFn: () =>
        getDepartmentCandidates(DEPT_ID, { type: "doctor", page: 1, limit: 50 })
    })
  ]);
  return restore;
}

async function renderDetailPage(client: QueryClient): Promise<string> {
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
  // renderToString (bukan static) mengekspos error render persis bila ada.
  return renderToString(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  ).replace(/<!--.*?-->/g, "");
}

describe("DEV-SIMRS-0068 — unwrap kontrak API aktual (ResponseInterceptor)", () => {
  it("getDepartmentCandidates meng-unwrap envelope → { data: array, meta }", async () => {
    const restore = mockApiGet({
      [`/departments/${DEPT_ID}/members/candidates`]: CANDIDATES_FILLED_HTTP
    });
    try {
      const result = await getDepartmentCandidates(DEPT_ID, {
        type: "doctor",
        page: 1,
        limit: 50
      });
      expect(Array.isArray(result.data)).toBe(true);
      expect(result.data).toHaveLength(2);
      expect(result.meta).toEqual({ page: 1, limit: 50, total: 2 });
      expect("success" in result).toBe(false);
    } finally {
      restore();
    }
  });

  it("getDepartmentCandidates menangani kandidat kosong", async () => {
    const restore = mockApiGet({
      [`/departments/${DEPT_ID}/members/candidates`]: CANDIDATES_EMPTY_HTTP
    });
    try {
      const result = await getDepartmentCandidates(DEPT_ID, {
        type: "staff",
        page: 1,
        limit: 50
      });
      expect(result.data).toEqual([]);
      expect(result.meta.total).toBe(0);
    } finally {
      restore();
    }
  });

  it("getDepartmentMembers meng-unwrap envelope → doctors[]/staff[]", async () => {
    const restore = mockApiGet({
      [`/departments/${DEPT_ID}/members`]: MEMBERS_FILLED_HTTP
    });
    try {
      const result = await getDepartmentMembers(DEPT_ID);
      expect(Array.isArray(result.doctors)).toBe(true);
      expect(Array.isArray(result.staff)).toBe(true);
      expect(result._count).toEqual({ doctors: 1, users: 1 });
    } finally {
      restore();
    }
  });
});

describe("DEV-SIMRS-0068 — render detail departemen dengan fixture API aktual", () => {
  it("members kosong: render detail tanpa crash", async () => {
    const client = newClient();
    const restore = await prefetchDetail(client, MEMBERS_EMPTY_HTTP, CANDIDATES_EMPTY_HTTP);
    const html = await renderDetailPage(client);
    restore();
    expect(html).not.toContain("RENDER ERROR");
    expect(html).not.toContain("Switched to client rendering");
    expect(html).toContain("Departemen Uji (UJI)");
    expect(html).toContain("0 anggota (0 dokter, 0 staf)");
    expect(html).toContain("Belum ada anggota di departemen ini.");
  });

  it("members terisi: render tabel anggota + tombol Tambah anggota", async () => {
    const client = newClient();
    const restore = await prefetchDetail(client, MEMBERS_FILLED_HTTP, CANDIDATES_FILLED_HTTP);
    const html = await renderDetailPage(client);
    restore();
    expect(html).not.toContain("RENDER ERROR");
    expect(html).toContain("2 anggota (1 dokter, 1 staf)");
    expect(html).toContain("Dokter Uji");
    expect(html).toContain("Staf Uji");
    expect(html).toContain("DK-UJI");
    expect(html).toContain("NURSE");
    expect(html).toContain("Keluarkan");
    expect(html).toContain("Tambah anggota");
  });
});

describe("DEV-SIMRS-0068 — panel Tambah anggota (candidates) dengan fixture API aktual", () => {
  it("candidates kosong: pesan tanpa kandidat", async () => {
    const restore = mockApiGet({
      [`/departments/${DEPT_ID}/members/candidates`]: CANDIDATES_EMPTY_HTTP
    });
    try {
      const result = await getDepartmentCandidates(DEPT_ID, { type: "doctor", page: 1, limit: 50 });
      const html = renderToStaticMarkup(
        <DepartmentCandidatesList adding={false} candidates={result} onAdd={() => {}} />
      );
      expect(html).toContain("Tidak ada kandidat yang cocok.");
    } finally {
      restore();
    }
  });

  it("candidates terisi: render daftar + label pindah + tombol Tambah", async () => {
    const restore = mockApiGet({
      [`/departments/${DEPT_ID}/members/candidates`]: CANDIDATES_FILLED_HTTP
    });
    try {
      const result = await getDepartmentCandidates(DEPT_ID, { type: "doctor", page: 1, limit: 50 });
      const html = renderToStaticMarkup(
        <DepartmentCandidatesList adding={false} candidates={result} onAdd={() => {}} />
      );
      expect(html).toContain("Kandidat Dokter Uji");
      expect(html).toContain("DK-CAND");
      expect(html).toContain("Kandidat Staf Uji");
      expect(html).toContain("Saat ini di OLD — akan dipindah");
      expect(html.match(/Tambah<\/button>/g)?.length).toBe(2);
    } finally {
      restore();
    }
  });
});
