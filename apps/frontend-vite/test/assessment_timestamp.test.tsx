/**
 * @file assessment_timestamp.test.tsx
 * @path apps/frontend-vite/test/assessment_timestamp.test.tsx
 * @description [DEV-SIMRS-0071] Regresi timestamp entri Asesmen minimum
 *   (waktu simpan terakhir = `updatedAt`, bukan `assessedAt`/`createdAt`) dan
 *   counter editor kosong = 0 karakter. Fixture sintetis, tanpa PII/secret/browser.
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
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "bun:test";
import { renderToString } from "react-dom/server";

import { api } from "../src/lib/api";
import { validateAssessmentValue } from "../src/lib/assessment-html";
import { getMyProfile } from "../src/lib/profile-api";
import { getVisit } from "../src/lib/simrs-api";
import DashboardVisitDetailPage from "../src/routes/dashboard-visit-detail";

const VISIT_ID = "visit.invalid";
const CREATED_AT = "2026-12-30T06:57:21.000Z";
const UPDATED_AT = "2026-12-30T07:32:00.000Z";

const ROUTE_SRC = readFileSync(
  path.join(import.meta.dir, "../src/routes/dashboard-visit-detail.tsx"),
  "utf8"
);
const EDITOR_SRC = readFileSync(
  path.join(import.meta.dir, "../src/components/assessment-editor.tsx"),
  "utf8"
);

const PROFILE_HTTP = {
  success: true,
  data: {
    id: "u.invalid",
    email: "u@example.invalid",
    name: "Staf Uji",
    status: "ACTIVE",
    roles: ["NURSE"],
    permissions: ["visits.read"],
    hospitalId: "rs.invalid",
    mfaEnabled: false
  }
};

const VISIT_HTTP = {
  success: true,
  data: {
    id: VISIT_ID,
    hospitalId: "rs.invalid",
    jalur: "RAJAL",
    complaint: "Keluhan uji",
    diagnosis: null,
    startedAt: "2026-12-30T05:00:00.000Z",
    endedAt: null,
    status: "IN_PROGRESS",
    closureType: null,
    createdAt: CREATED_AT,
    updatedAt: UPDATED_AT,
    patient: { id: "pat.invalid", mrn: "MRN-UJI", name: "Pasien Uji" },
    doctor: { id: "doc.invalid", code: "DR-UJI", name: "Dokter Uji", specialty: "Umum" },
    department: { id: "dept.invalid", code: "UMUM", name: "Poli Umum" },
    appointment: null,
    invoice: null,
    guarantor: null,
    assessments: [
      {
        id: "as.invalid",
        notes: "<p>sakit jiwa</p>",
        assessedAt: CREATED_AT,
        createdAt: CREATED_AT,
        updatedAt: UPDATED_AT
      }
    ],
    triages: [],
    admission: null,
    occupancies: [],
    closure: null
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

async function renderDetail(): Promise<string> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } }
  });
  const restore = mockApiGet({
    "/auth/me": PROFILE_HTTP,
    [`/visits/${VISIT_ID}`]: VISIT_HTTP
  });
  try {
    await Promise.all([
      client.prefetchQuery({ queryKey: ["profile"], queryFn: getMyProfile }),
      client.prefetchQuery({ queryKey: ["dashboard-visit", VISIT_ID], queryFn: () => getVisit(VISIT_ID) })
    ]);
  } finally {
    restore();
  }

  const rootRoute = createRootRoute({
    component: () => <Outlet />,
    errorComponent: ({ error }) => <div role="alert">RENDER ERROR: {error.message}</div>
  });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "dashboard/visits/$id",
    component: DashboardVisitDetailPage,
    errorComponent: ({ error }) => <div role="alert">RENDER ERROR: {error.message}</div>
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([detailRoute]),
    history: createMemoryHistory({ initialEntries: [`/dashboard/visits/${VISIT_ID}`] })
  });
  await router.load();
  return renderToString(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  ).replace(/<!--.*?-->/g, "");
}

describe("DEV-SIMRS-0071 — timestamp entri asesmen & counter editor", () => {
  it("FE merender updatedAt (waktu simpan terakhir), bukan assessedAt/createdAt", async () => {
    expect(ROUTE_SRC).toContain("new Date(a.updatedAt).toLocaleString(\"id-ID\")");
    expect(ROUTE_SRC).not.toContain('new Date(a.assessedAt).toLocaleString("id-ID")');

    const html = await renderDetail();
    const updatedText = new Date(UPDATED_AT).toLocaleString("id-ID");
    const createdText = new Date(CREATED_AT).toLocaleString("id-ID");

    expect(html).toContain("sakit jiwa");
    expect(html).toContain("terakhir diubah " + updatedText);
    expect(html).not.toContain("RENDER ERROR");
    expect(html).not.toContain(createdText);
  });

  it("entri belum diubah menampilkan updatedAt tanpa label 'terakhir diubah'", async () => {
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } }
    });
    const restore = mockApiGet({
      "/auth/me": PROFILE_HTTP,
      [`/visits/${VISIT_ID}`]: {
        success: true,
        data: { ...VISIT_HTTP.data, assessments: [{ ...VISIT_HTTP.data.assessments[0], updatedAt: CREATED_AT }] }
      }
    });
    try {
      await Promise.all([
        client.prefetchQuery({ queryKey: ["profile"], queryFn: getMyProfile }),
        client.prefetchQuery({ queryKey: ["dashboard-visit", VISIT_ID], queryFn: () => getVisit(VISIT_ID) })
      ]);
    } finally {
      restore();
    }

    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const detailRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: "dashboard/visits/$id",
      component: DashboardVisitDetailPage
    });
    const router = createRouter({
      routeTree: rootRoute.addChildren([detailRoute]),
      history: createMemoryHistory({ initialEntries: [`/dashboard/visits/${VISIT_ID}`] })
    });
    await router.load();
    const html = renderToString(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    ).replace(/<!--.*?-->/g, "");

    expect(html).toContain(new Date(CREATED_AT).toLocaleString("id-ID"));
    expect(html).not.toContain("terakhir diubah");
  });

  it("counter membaca panjang teks terbaca (0 saat editor kosong <p></p>), batas HTML ≤4000 utuh", () => {
    expect(EDITOR_SRC).toContain("const shownLength = value.textLength;");
    const empty = validateAssessmentValue("", "<p></p>");
    expect(empty.empty).toBe(true);
    expect(empty.textLength).toBe(0);
    expect(empty.htmlLength).toBe(7);
    expect(empty.overLimit).toBe(false);

    const filled = validateAssessmentValue("sakit jiwa", "<p>sakit jiwa</p>");
    expect(filled.textLength).toBe(10);
    expect(filled.htmlLength).toBe(17);
    expect(filled.overLimit).toBe(false);

    const htmlOver = validateAssessmentValue("a".repeat(3998), `<p>${"a".repeat(3998)}</p>`);
    expect(htmlOver.textLength).toBe(3998);
    expect(htmlOver.overLimit).toBe(true);
  });
});
