/**
 * @file medical_record_section.test.tsx
 * @path apps/frontend-vite/test/medical_record_section.test.tsx
 * @description [DEV-SIMRS-0074 / SA-SIMRS-0037 §3 / SA-SIMRS-0038 / sec_simrs_0038 #2]
 *   Section RME satu kolom "Isi RME": payload satu kunci `{ assessment }`,
 *   sanitasi helper tunggal, blok read-only field legacy non-kosong (React-escape),
 *   gating 0074 utuh, FINAL read-only + tautan Resume, error non-404 → inline+retry.
 *   Fixture sintetis, tanpa PII/secret/browser nyata.
 */

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, Outlet, RouterProvider } from "@tanstack/react-router";
import { afterEach, describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { api } from "../src/lib/api";
import { sanitizeAssessmentHtml, validateAssessmentValue } from "../src/lib/assessment-html";
import {
  createMedicalRecord,
  finalizeMedicalRecord,
  getMedicalRecordByVisit,
  updateMedicalRecord
} from "../src/lib/simrs-api";
import {
  LEGACY_RME_FIELDS,
  MedicalRecordSection,
  MedicalRecordSectionView,
  billingReadyForRme,
  legacyRmeEntries,
  rmeAssessmentPayload,
  rmeAssessmentSaveError,
  rmeEditorSeed
} from "../src/routes/dashboard-visit-detail";
import type { AssessmentEditorValue } from "../src/lib/assessment-html";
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
  assessment: "<p>A tersimpan</p>",
  plan: "P tersimpan",
  createdAt: "2026-12-30T06:00:00.000Z",
  updatedAt: "2026-12-30T06:00:00.000Z"
};

const EMPTY_EDITOR = validateAssessmentValue("", "");

function httpError(status: number, message: string) {
  const error = new Error(`Request failed with status code ${status}`) as Error & {
    isAxiosError?: boolean;
    response?: { status: number; data: unknown };
  };
  error.isAxiosError = true;
  error.response = { status, data: { error: { message } } };
  return error;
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
  editorValue?: AssessmentEditorValue;
  editorSeed?: string;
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
        editorKey="rme-editor-new"
        editorSeed={options.editorSeed ?? ""}
        editorValue={options.editorValue ?? EMPTY_EDITOR}
        finalizePending={false}
        inlineError={options.inlineError ?? null}
        loadError={options.loadError ?? null}
        loading={options.loading ?? false}
        notFound={options.notFound ?? false}
        onEditorChange={() => {}}
        onFinalize={() => {}}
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

describe("SA-SIMRS-0038 / sec_simrs_0038 — satu kolom 'Isi RME'", () => {
  it("legacy read-only hanya 4 field (tanpa vitalSigns) & filter nilai kosong", () => {
    expect(LEGACY_RME_FIELDS.map((f) => [f.key, f.label])).toEqual([
      ["chiefComplaint", "Keluhan utama"],
      ["subjective", "Subjektif (S)"],
      ["objective", "Objektif (O)"],
      ["plan", "Rencana (P)"]
    ]);
    expect(legacyRmeEntries(RME_DRAFT).map((e) => [e.key, e.value])).toEqual([
      ["chiefComplaint", "Keluhan tersimpan"],
      ["subjective", "S tersimpan"],
      ["objective", "O tersimpan"],
      ["plan", "P tersimpan"]
    ]);
    expect(legacyRmeEntries({ ...RME_DRAFT, chiefComplaint: "  ", subjective: null })).toHaveLength(2);
    expect(legacyRmeEntries(undefined)).toEqual([]);
  });

  it("payload helper satu kunci assessment + sanitasi; seed plaintext/HTML lewat helper tunggal", () => {
    const dirty = '<p>aman</p><script>alert(1)</script><img src=x onerror="alert(2)">';
    const payload = rmeAssessmentPayload(validateAssessmentValue("aman", dirty));
    expect(Object.keys(payload)).toEqual(["assessment"]);
    expect(payload.assessment).toBe(sanitizeAssessmentHtml(dirty));
    expect(payload.assessment).toContain("aman");
    expect(payload.assessment).not.toMatch(/script|onerror|img/i);

    // Plaintext lama → paragraf ter-escape; HTML mentah → tersanitasi saat load
    expect(rmeEditorSeed("3 < 5 & aman")).toBe("<p>3 &lt; 5 &amp; aman</p>");
    expect(rmeEditorSeed(dirty)).toBe(sanitizeAssessmentHtml(dirty));
    expect(rmeEditorSeed(null)).toBe("");
  });

  it("guard kosong & over-limit ditolak UI (disabled + alasan inline / toast)", async () => {
    expect(rmeAssessmentSaveError(EMPTY_EDITOR)).toBe("Tulis asesmen terlebih dahulu.");
    expect(rmeAssessmentSaveError(validateAssessmentValue("   ", "<p>   </p>"))).toBe("Tulis asesmen terlebih dahulu.");
    const over = "a".repeat(4001);
    expect(rmeAssessmentSaveError(validateAssessmentValue(over, `<p>${over}</p>`)))
      .toBe("Asesmen terlalu panjang — kurangi isi asesmen.");
    expect(rmeAssessmentSaveError(validateAssessmentValue("isi", "<p>isi</p>"))).toBeNull();

    const emptyHtml = await renderView({ notFound: true, editorValue: EMPTY_EDITOR });
    expect(emptyHtml).toContain(">Buat RME draft</button>");
    expect(emptyHtml).toContain('disabled=""');
    expect(emptyHtml).toContain('role="alert"');
    expect(emptyHtml).toContain("Tulis asesmen terlebih dahulu.");

    const overHtml = await renderView({
      notFound: true,
      editorValue: validateAssessmentValue(over, `<p>${over}</p>`)
    });
    expect(overHtml).toContain('disabled=""');
    expect(overHtml).not.toContain("Tulis asesmen terlebih dahulu.");
  });

  it("kosong (404): satu editor 'Isi RME' + tombol buat; tidak tampil tanpa write / kunjungan ditutup", async () => {
    const html = await renderView({
      notFound: true,
      loadError: httpError(404, "Medical record not found"),
      editorValue: validateAssessmentValue("Catatan baru", "<p>Catatan baru</p>")
    });
    expect(html).toContain("Rekam Medis Elektronik (RME)");
    expect(html).toContain("RME kunjungan belum dibuat. Tagihan hanya dapat dibuat setelah RME draft ada.");
    expect(html).toContain(">Buat RME draft</button>");
    expect(html).toContain('for="rme-assessment"');
    expect(html).toContain("Memuat editor RME…");
    expect(html).toContain("Isi RME");
    expect(html).not.toContain(">Simpan perubahan</button>");
    expect(html).not.toContain("Gagal memuat RME:");
    expect(html).not.toContain('id="rme-chiefComplaint"');
    expect(html).not.toContain('name="status"');
    expect(html).not.toContain("vitalSigns");

    const readOnly = await renderView({ notFound: true, canWrite: false });
    expect(readOnly).not.toContain(">Buat RME draft</button>");
    expect(readOnly).not.toContain('for="rme-assessment"');
    const closed = await renderView({ notFound: true, visit: { endedAt: "2026-12-30T08:00:00.000Z" } });
    expect(closed).not.toContain(">Buat RME draft</button>");
  });

  it("draft: 'Isi RME' tersanitasi, blok legacy baca-saja, vitalSigns, finalize disabled + alasan", async () => {
    const unpaid = await renderView({
      record: RME_DRAFT,
      visit: { invoice: { id: "inv.invalid", status: "UNPAID", guarantorId: null } }
    });
    expect(unpaid).toContain(">Draft</div>");
    expect(unpaid).toContain("<p>A tersimpan</p>"); // sink tunggal (sanitizeAssessmentHtml)
    expect(unpaid).toContain("Catatan RME lama (baca-saja, tidak digabung ke");
    expect(unpaid).toContain("Keluhan utama: ");
    expect(unpaid).toContain("Keluhan tersimpan");
    expect(unpaid).toContain("Subjektif (S): ");
    expect(unpaid).toContain("S tersimpan");
    expect(unpaid).toContain("Objektif (O): ");
    expect(unpaid).toContain("O tersimpan");
    expect(unpaid).toContain("Rencana (P): ");
    expect(unpaid).toContain("P tersimpan");
    expect(unpaid).toContain('for="rme-assessment"');
    expect(unpaid).toContain(">Simpan perubahan</button>");
    expect(unpaid).toContain(">Finalisasi RME</button>");
    expect(unpaid).toContain("Tagihan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME.");
    expect(unpaid).not.toContain('id="rme-chiefComplaint"');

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

    const withVitals = await renderView({ record: { ...RME_DRAFT, vitalSigns: { td: "120/80" } } });
    expect(withVitals).toContain("Tanda vital (data existing):");

    const container = await renderContainerWithRecord(RME_DRAFT);
    expect(container).toContain("<p>A tersimpan</p>");
    expect(container).toContain("Keluhan tersimpan");
  });

  it("sec #2: payload <script> di field legacy tampil sebagai teks inert (React-escape, 0 sink tambahan)", async () => {
    const record: MedicalRecord = {
      ...RME_DRAFT,
      chiefComplaint: null,
      subjective: "<script>alert('xss')</script>",
      objective: "<img src=x onerror=alert(1)>",
      assessment: "<p>Aman</p>",
      plan: null
    };
    const html = await renderView({ record });
    expect(html).toContain("Subjektif (S): ");
    expect(html).toContain("Objektif (O): ");
    expect(html).toContain("&lt;script&gt;alert(&#x27;xss&#x27;)&lt;/script&gt;");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt;");
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("Keluhan utama: ");
    expect(html).not.toContain("Rencana (P): ");
    expect(html).toContain("<p>Aman</p>");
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

  it("FINAL: 'Isi RME' tersanitasi + badge Final + tautan Resume; kunjungan ditutup read-only", async () => {
    const finalRecord: MedicalRecord = {
      ...RME_DRAFT,
      status: "FINAL",
      signedAt: "2026-12-30T07:00:00.000Z",
      assessment: "<p>Isi final</p><script>alert(1)</script>"
    };
    const html = await renderView({ record: finalRecord, visit: { endedAt: "2026-12-30T08:00:00.000Z" } });
    expect(html).toContain(">Final</div>");
    expect(html).toContain("<p>Isi final</p>");
    expect(html).not.toContain("alert(1)");
    expect(html).not.toContain("<script");
    expect(html).toContain("Resume medis");
    expect(html).toContain(`href="/dashboard/visits/${VISIT_ID}/resume"`);
    expect(html).not.toContain(">Simpan perubahan</button>");
    expect(html).not.toContain(">Finalisasi RME</button>");
    expect(html).not.toContain('for="rme-assessment"');

    const closedDraft = await renderView({
      record: RME_DRAFT,
      visit: { endedAt: "2026-12-30T08:00:00.000Z", invoice: { id: "inv.invalid", status: "PAID" } }
    });
    expect(closedDraft).not.toContain(">Simpan perubahan</button>");
    expect(closedDraft).not.toContain(">Finalisasi RME</button>");
    expect(closedDraft).not.toContain('for="rme-assessment"');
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

  it("klien API: create/update kirim tepat satu kunci assessment; finalize utuh", async () => {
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

    const input = rmeAssessmentPayload(validateAssessmentValue("A baru", "<p>A baru</p>"));
    await getMedicalRecordByVisit(VISIT_ID);
    await createMedicalRecord(VISIT_ID, input);
    await updateMedicalRecord(RME_ID, input);
    await finalizeMedicalRecord(RME_ID);

    expect(calls).toEqual([
      { method: "GET", url: `/medical-records/visit/${VISIT_ID}` },
      { method: "POST", url: `/medical-records/visit/${VISIT_ID}`, body: { assessment: "<p>A baru</p>" } },
      { method: "PATCH", url: `/medical-records/${RME_ID}`, body: { assessment: "<p>A baru</p>" } },
      { method: "POST", url: `/medical-records/${RME_ID}/finalize`, body: {} }
    ]);
    for (const call of calls.filter((c) => c.method === "POST" || c.method === "PATCH")) {
      expect(Object.keys(call.body as object)).toEqual(
        call.url.endsWith("/finalize") ? [] : ["assessment"]
      );
    }
  });
});
