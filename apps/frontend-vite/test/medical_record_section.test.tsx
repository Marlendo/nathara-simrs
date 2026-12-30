/**
 * @file medical_record_section.test.tsx
 * @path apps/frontend-vite/test/medical_record_section.test.tsx
 * @description [DEV-SIMRS-0074 / SA-SIMRS-0037 §3] Section RME di detail kunjungan:
 *   keadaan kosong → form draft, draft → prefill + alasan disabled finalisasi,
 *   FINAL → badge + tautan resume, tanpa read → catatan, error non-404 → inline + retry.
 *   Fixture sintetis, tanpa PII/secret/browser nyata.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { api } from "../src/lib/api";
import {
  createMedicalRecord,
  finalizeMedicalRecord,
  getMedicalRecordByVisit,
  updateMedicalRecord
} from "../src/lib/simrs-api";
import {
  MedicalRecordSection,
  MedicalRecordSectionView,
  RME_FIELDS,
  billingReadyForRme
} from "../src/routes/dashboard-visit-detail";
import type { MedicalRecord, VisitDetail } from "../src/lib/types";

const VISIT_ID = "v.invalid";
const RME_ID = "rm.invalid";
const originalApiGet = api.get;
const originalApiPost = api.post;
const originalApiPatch = api.patch;

const VISIT_BASE: VisitDetail = {
  id: VISIT_ID,
  hospitalId: "rs.invalid",
  jalur: "RAJAL",
  startedAt: "2026-12-30T06:00:00.000Z",
  endedAt: null,
  patientId: "pat.invalid",
  doctorId: "doc.invalid",
  createdAt: "2026-12-30T06:00:00.000Z",
  updatedAt: "2026-12-30T06:00:00.000Z",
  assessments: [],
  triages: [],
  admission: null,
  occupancies: [],
  closure: null
};

const RME_DRAFT: MedicalRecord = {
  id: RME_ID,
  visitId: VISIT_ID,
  status: "DRAFT",
  chiefComplaint: "Keluhan tersimpan",
  subjective: "S tersimpan",
  objective: "O tersimpan",
  assessment: "A tersimpan",
  plan: "P tersimpan",
  createdAt: "2026-12-30T06:00:00.000Z",
  updatedAt: "2026-12-30T06:00:00.000Z"
};

function httpError(status: number, message: string) {
  const error = new Error(`Request failed with status code ${status}`) as Error & {
    isAxiosError?: boolean;
    response?: { status: number; data: unknown };
  };
  error.isAxiosError = true;
  error.response = { status, data: { error: { message } } };
  return error;
}

function formFrom(record?: MedicalRecord) {
  return {
    chiefComplaint: record?.chiefComplaint ?? "",
    subjective: record?.subjective ?? "",
    objective: record?.objective ?? "",
    assessment: record?.assessment ?? "",
    plan: record?.plan ?? ""
  };
}

async function renderView(options: {
  record?: MedicalRecord;
  loadError?: unknown;
  notFound?: boolean;
  loading?: boolean;
  inlineError?: string | null;
  visit?: Partial<VisitDetail>;
  profileReady?: boolean;
  canRead?: boolean;
  canWrite?: boolean;
  canFinalize?: boolean;
}): Promise<string> {
  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "dashboard/visits/$id",
    component: () => (
      <MedicalRecordSectionView
        canFinalizeRme={options.canFinalize ?? true}
        canReadRme={options.canRead ?? true}
        canWriteRme={options.canWrite ?? true}
        createPending={false}
        finalizePending={false}
        form={formFrom(options.record)}
        inlineError={options.inlineError ?? null}
        loadError={options.loadError ?? null}
        loading={options.loading ?? false}
        notFound={options.notFound ?? false}
        onFinalize={() => {}}
        onFormChange={() => {}}
        onRetry={() => {}}
        onSave={() => {}}
        onCreate={() => {}}
        profileReady={options.profileReady ?? true}
        record={options.record}
        savePending={false}
        visit={{ ...VISIT_BASE, ...options.visit }}
        visitId={VISIT_ID}
      />
    )
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([detailRoute]),
    history: createMemoryHistory({ initialEntries: [`/dashboard/visits/${VISIT_ID}`] })
  });
  await router.load();
  return renderToStaticMarkup(<RouterProvider router={router} />);
}

async function renderContainerWithRecord(record: MedicalRecord): Promise<string> {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Number.POSITIVE_INFINITY } }
  });
  const restore = api.get;
  api.get = (async (url: string) => {
    if (String(url).split("?")[0] === `/medical-records/visit/${VISIT_ID}`) {
      return { data: { success: true, data: record } };
    }
    throw new Error(`Unexpected GET ${url}`);
  }) as typeof api.get;
  try {
    await client.fetchQuery({
      queryKey: ["dashboard-visit-rme", VISIT_ID],
      queryFn: () => getMedicalRecordByVisit(VISIT_ID),
      retry: false
    });
  } finally {
    api.get = restore;
  }

  const rootRoute = createRootRoute({ component: () => <Outlet /> });
  const detailRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: "dashboard/visits/$id",
    component: () => (
      <MedicalRecordSection
        canFinalizeRme
        canReadRme
        canWriteRme
        profileReady
        visit={VISIT_BASE}
        visitId={VISIT_ID}
      />
    )
  });
  const router = createRouter({
    routeTree: rootRoute.addChildren([detailRoute]),
    history: createMemoryHistory({ initialEntries: [`/dashboard/visits/${VISIT_ID}`] })
  });
  await router.load();
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  );
}

afterEach(() => {
  api.get = originalApiGet;
  api.post = originalApiPost;
  api.patch = originalApiPatch;
});

describe("DEV-SIMRS-0074 — section RME internal (SA-0037 §3)", () => {
  it("field form persis DTO 5 field dengan label Bahasa Indonesia", () => {
    expect(RME_FIELDS.map((f) => [f.key, f.label])).toEqual([
      ["chiefComplaint", "Keluhan utama"],
      ["subjective", "Subjektif (S)"],
      ["objective", "Objektif (O)"],
      ["assessment", "Asesmen (A)"],
      ["plan", "Rencana (P)"]
    ]);
  });

  it("kosong (404): form buat draft + penjelasan; tidak tampil bila tanpa write / kunjungan ditutup", async () => {
    const html = await renderView({ notFound: true, loadError: httpError(404, "Medical record not found") });
    expect(html).toContain("Rekam Medis Elektronik (RME)");
    expect(html).toContain("RME kunjungan belum dibuat. Tagihan hanya dapat dibuat setelah RME draft ada.");
    expect(html).toContain(">Buat RME draft</button>");
    expect(html).not.toContain("Gagal memuat RME:");
    for (const field of RME_FIELDS) {
      expect(html).toContain(`id="rme-${field.key}"`);
      expect(html).toContain(field.label);
    }
    expect(html).not.toContain('name="status"');
    expect(html).not.toContain("vitalSigns");

    const readOnly = await renderView({ notFound: true, canWrite: false });
    expect(readOnly).not.toContain(">Buat RME draft</button>");
    const closed = await renderView({ notFound: true, visit: { endedAt: "2026-12-30T08:00:00.000Z" } });
    expect(closed).not.toContain(">Buat RME draft</button>");
  });

  it("draft: badge status, isi SOAP teks biasa, prefill, tombol finalisasi disabled + alasan terbaca", async () => {
    const unpaid = await renderView({
      record: RME_DRAFT,
      visit: { invoice: { id: "inv.invalid", status: "UNPAID", guarantorId: null } }
    });
    expect(unpaid).toContain(">Draft</div>");
    expect(unpaid).toContain("Keluhan tersimpan");
    expect(unpaid).toContain('id="rme-chiefComplaint"');
    expect(unpaid).toContain("Keluhan tersimpan</textarea>");
    expect(unpaid).toContain(">Simpan perubahan</button>");
    expect(unpaid).toContain(">Finalisasi RME</button>");
    expect(unpaid).toContain("Tagihan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME.");
    expect(unpaid).not.toContain("dangerouslySetInnerHTML");

    const noInvoice = await renderView({ record: RME_DRAFT });
    expect(noInvoice).toContain("Tagihan belum dibuat — buat tagihan di Billing terlebih dahulu (RME draft sudah cukup).");

    const paid = await renderView({
      record: RME_DRAFT,
      visit: { invoice: { id: "inv.invalid", status: "PAID" } }
    });
    expect(paid).not.toContain("Tagihan belum lunas/tertanggung penjamin");
    expect(paid).not.toContain("Tagihan belum dibuat");

    const guarantor = await renderView({
      record: RME_DRAFT,
      visit: { guarantorId: "guar.invalid", invoice: { id: "inv.invalid", status: "UNPAID", guarantorId: "guar.invalid" } }
    });
    expect(guarantor).not.toContain("Tagihan belum lunas/tertanggung penjamin");

    const container = await renderContainerWithRecord(RME_DRAFT);
    expect(container).toContain("Keluhan tersimpan</textarea>");
  });

  it("gating peran: tanpa finalize tampil keterangan; tanpa read tampil catatan", async () => {
    const nurse = await renderView({ record: RME_DRAFT, canFinalize: false });
    expect(nurse).toContain("Finalisasi hanya untuk Dokter/Admin RS");
    expect(nurse).toContain(">Simpan perubahan</button>");

    const noRead = await renderView({ canRead: false });
    expect(noRead).toContain("RME tidak tersedia untuk peran Anda");
    expect(noRead).not.toContain("Rekam Medis Elektronik (RME)");
    expect(noRead).not.toContain("Buat RME draft");
  });

  it("FINAL: badge Final + tautan Resume medis, read-only; kunjungan ditutup = seluruh section read-only", async () => {
    const finalRecord: MedicalRecord = { ...RME_DRAFT, status: "FINAL", signedAt: "2026-12-30T07:00:00.000Z" };
    const html = await renderView({ record: finalRecord, visit: { endedAt: "2026-12-30T08:00:00.000Z" } });
    expect(html).toContain(">Final</div>");
    expect(html).toContain("Keluhan tersimpan");
    expect(html).toContain("Resume medis");
    expect(html).toContain(`href="/dashboard/visits/${VISIT_ID}/resume"`);
    expect(html).not.toContain(">Simpan perubahan</button>");
    expect(html).not.toContain(">Finalisasi RME</button>");
    expect(html).not.toContain('id="rme-chiefComplaint"');

    const closedDraft = await renderView({
      record: RME_DRAFT,
      visit: { endedAt: "2026-12-30T08:00:00.000Z", invoice: { id: "inv.invalid", status: "PAID" } }
    });
    expect(closedDraft).not.toContain(">Simpan perubahan</button>");
    expect(closedDraft).not.toContain(">Finalisasi RME</button>");
  });

  it("error non-404: pesan inline + tombol Coba lagi; inline error mutasi tampil", async () => {
    const html = await renderView({ loadError: httpError(500, "Gagal memuat RME dari server") });
    expect(html).toContain("Gagal memuat RME: Gagal memuat RME dari server");
    expect(html).toContain(">Coba lagi</button>");
    const mutationError = await renderView({
      record: RME_DRAFT,
      inlineError: "Tagihan kunjungan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME (Fase 6)"
    });
    expect(mutationError).toContain("role=\"alert\"");
    expect(mutationError).toContain("(Fase 6)");
  });

  it("derivasi billingReadyForRme: invoice.guarantorId undefined = tidak tertanggung (fail-safe)", () => {
    const base = { ...VISIT_BASE };
    expect(billingReadyForRme(base)).toBe(false);
    expect(billingReadyForRme({ ...base, invoice: { id: "i", status: "UNPAID" } })).toBe(false);
    expect(billingReadyForRme({ ...base, guarantorId: "g", invoice: { id: "i", status: "UNPAID" } })).toBe(false);
    expect(billingReadyForRme({ ...base, guarantorId: "g", invoice: { id: "i", status: "UNPAID", guarantorId: "g" } })).toBe(true);
    expect(billingReadyForRme({ ...base, invoice: { id: "i", status: "PAID" } })).toBe(true);
  });

  it("klien API mengikuti pola simrs-api: path & body persis DTO tanpa field tambahan", async () => {
    const calls: Array<{ method: string; url: string; body?: unknown }> = [];
    api.get = (async (url: string) => {
      calls.push({ method: "GET", url });
      return { data: { success: true, data: RME_DRAFT } };
    }) as typeof api.get;
    api.post = (async (url: string, body?: unknown) => {
      calls.push({ method: "POST", url, body });
      return { data: { success: true, data: RME_DRAFT } };
    }) as typeof api.post;
    api.patch = (async (url: string, body?: unknown) => {
      calls.push({ method: "PATCH", url, body });
      return { data: { success: true, data: RME_DRAFT } };
    }) as typeof api.patch;

    const input = {
      chiefComplaint: "Keluhan", subjective: "S", objective: "O", assessment: "A", plan: "P"
    };
    await getMedicalRecordByVisit(VISIT_ID);
    await createMedicalRecord(VISIT_ID, input);
    await updateMedicalRecord(RME_ID, input);
    await finalizeMedicalRecord(RME_ID);

    expect(calls).toEqual([
      { method: "GET", url: `/medical-records/visit/${VISIT_ID}` },
      { method: "POST", url: `/medical-records/visit/${VISIT_ID}`, body: input },
      { method: "PATCH", url: `/medical-records/${RME_ID}`, body: input },
      { method: "POST", url: `/medical-records/${RME_ID}/finalize`, body: {} }
    ]);
  });
});
