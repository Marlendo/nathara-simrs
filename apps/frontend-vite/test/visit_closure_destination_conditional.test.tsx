/**
 * @file visit_closure_destination_conditional.test.tsx
 * @path apps/frontend-vite/test/visit_closure_destination_conditional.test.tsx
 * @description [DEV-SIMRS-0072] Regresi "Tujuan rujukan (opsional)" kondisional
 *   pada halaman penutupan kunjungan: hanya di-render bila pilihan === "RUJUKAN".
 *   Fixture sintetis, tanpa PII/secret/browser nyata.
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
import { renderToStaticMarkup } from "react-dom/server";

import { api } from "../src/lib/api";
import { getMyProfile } from "../src/lib/profile-api";
import { getVisitClosure } from "../src/lib/simrs-api";
import DashboardVisitClosurePage, {
  VisitClosureDestinationField
} from "../src/routes/dashboard-visit-closure";
import type { VisitClosureState } from "../src/lib/types";

const VISIT_ID = "visit.invalid";
const ROUTE_SRC = readFileSync(
  path.join(import.meta.dir, "../src/routes/dashboard-visit-closure.tsx"),
  "utf8"
);

const PROFILE_HTTP = {
  success: true,
  data: {
    id: "u.invalid",
    email: "u@example.invalid",
    name: "Staf Uji",
    status: "ACTIVE",
    roles: ["DOCTOR"],
    permissions: ["visits.read", "visits.write"],
    hospitalId: "rs.invalid",
    mfaEnabled: false
  }
};

function closureHttp(closure: VisitClosureState["closure"]): { success: true; data: VisitClosureState } {
  return {
    success: true,
    data: {
      visitId: VISIT_ID,
      closureType: closure?.type ?? null,
      endedAt: null,
      closure
    }
  };
}

function savedClosure(type: "PULANG" | "DISCHARGE" | "RUJUKAN", destination: string | null) {
  return {
    id: "cl.invalid",
    visitId: VISIT_ID,
    type,
    closedAt: "2026-12-30T06:00:00.000Z",
    destination,
    notes: null,
    actorSub: null,
    actorLocalId: null,
    createdAt: "2026-12-30T06:00:00.000Z",
    updatedAt: "2026-12-30T06:00:00.000Z"
  };
}

function mockApiGet(http: unknown) {
  const original = api.get;
  api.get = (async (url: string) => {
    const key = String(url).split("?")[0];
    if (key === "/auth/me") return { data: PROFILE_HTTP };
    if (key === `/visits/${VISIT_ID}/closure`) return { data: http };
    throw new Error(`Unexpected GET ${key}`);
  }) as typeof api.get;
  return () => {
    api.get = original;
  };
}

async function renderPage(closure: VisitClosureState["closure"]): Promise<string> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } }
  });
  const restore = mockApiGet(closureHttp(closure));
  try {
    await Promise.all([
      client.prefetchQuery({ queryKey: ["profile"], queryFn: getMyProfile }),
      client.prefetchQuery({
        queryKey: ["dashboard-visit-closure", VISIT_ID],
        queryFn: () => getVisitClosure(VISIT_ID)
      })
    ]);
  } finally {
    restore();
  }

  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "dashboard/visits/$id/closure",
    component: DashboardVisitClosurePage
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([detailRoute]),
    history: createMemoryHistory({ initialEntries: [`/dashboard/visits/${VISIT_ID}/closure`] })
  });
  await router.load();
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

describe("DEV-SIMRS-0072 — kolom Tujuan rujukan kondisional", () => {
  it("field tidak di-render untuk PULANG / DISCHARGE, tampil untuk RUJUKAN", () => {
    for (const type of ["PULANG", "DISCHARGE"] as const) {
      const html = renderToStaticMarkup(
        <VisitClosureDestinationField type={type} value="Poli Jantung" onChange={() => {}} />
      );
      expect(html).toBe("");
      expect(html).not.toContain('id="visit-destination"');
      expect(html).not.toContain("Tujuan rujukan");
    }

    const html = renderToStaticMarkup(
      <VisitClosureDestinationField type="RUJUKAN" value="Poli Jantung" onChange={() => {}} />
    );
    expect(html).toContain("Tujuan rujukan (opsional)");
    expect(html).toContain('id="visit-destination"');
    expect(html).toContain('value="Poli Jantung"');
  });

  it("default tanpa penutupan tersimpan (PULANG): field tersembunyi total", async () => {
    const html = await renderPage(null);
    expect(html).toContain("Bentuk keluaran");
    expect(html).not.toContain('id="visit-destination"');
    expect(html).not.toContain("Tujuan rujukan");
  });

  it("penutupan tersimpan PULANG dengan destination lama: field tetap tersembunyi", async () => {
    const html = await renderPage(savedClosure("PULANG", "RS Lama"));
    expect(html).not.toContain('id="visit-destination"');
    expect(html).not.toContain("Tujuan rujukan");
  });

  it("default edit-mode RUJUKAN: field tampil berisi destination lama", async () => {
    const html = await renderPage(savedClosure("RUJUKAN", "Poli Jantung"));
    expect(html).toContain("Tujuan rujukan (opsional)");
    expect(html).toContain('id="visit-destination"');
    expect(html).toContain('value="Poli Jantung"');
    expect(html).toContain("Catatan penutupan (opsional)");
    expect(html).toContain("Simpan penutupan");
  });

  it("kontrak submit & state pilihan existing tidak diubah (tanpa validasi/kolom baru)", () => {
    expect(ROUTE_SRC).toContain('{ type: "RUJUKAN", label: "Rujukan"');
    expect(ROUTE_SRC).toContain("onClick={() => setType(o.type)}");
    expect(ROUTE_SRC).toContain("...(destination.trim() ? { destination: destination.trim() } : {})");
    expect(ROUTE_SRC).toContain("...(notes.trim() ? { notes: notes.trim() } : {})");
    expect(ROUTE_SRC).toContain('if (type !== "RUJUKAN") return null;');
    expect(ROUTE_SRC).not.toContain("className=\"hidden\"");
  });

  it("DEV-0073 — kalimat penjelasan '2. Akhiri kunjungan' persis teks baru", async () => {
    const html = await renderPage(null);
    expect(html).toContain("Isi bentuk keluaran terlebih dahulu sebelum melakukan penutupan kunjungan");
    expect(html).not.toContain("Backend menolak bila penutupan belum dicatat");
    expect(html).toContain(">Akhiri kunjungan</button>");
    expect(html).toContain(">Simpan penutupan</button>");
  });
});
