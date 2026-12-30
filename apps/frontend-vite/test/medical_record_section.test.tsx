/**
 * @file medical_record_section.test.tsx
 * @path apps/frontend-vite/test/medical_record_section.test.tsx
 * @description [DEV-SIMRS-0076 / SA-SIMRS-0039 §2/§4 + sec_simrs_0039 #2]
 *   Section RME 4 kolom SOAP WYSIWYG: payload subset kolom terisi (tanpa
 *   chiefComplaint), seed per-field, mitigate kolom-dikosongkan (role=status +
 *   blok baca tetap), baca per-field (1 sink), baris Keluhan utama React-escape,
 *   gating 0074/0075 utuh, FINAL read-only + tautan Resume.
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
  SOAP_FIELDS,
  MedicalRecordSection,
  MedicalRecordSectionView,
  billingReadyForRme,
  emptySoapEditorValues,
  rmeSoapPayload,
  rmeSoapSaveError,
  rmeSoapSeeds
} from "../src/routes/dashboard-visit-detail";
import type { AssessmentEditorValue } from "../src/lib/assessment-html";
import type { SoapEditorValues } from "../src/routes/dashboard-visit-detail";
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
  subjective: "<p>S tersimpan</p>",
  objective: "O tersimpan",
  assessment: "<p>A tersimpan</p><script>alert(1)</script>",
  plan: "ok",
  createdAt: "2026-12-30T06:00:00.000Z",
  updatedAt: "2026-12-30T06:00:00.000Z"
};

function editor(text: string, html = text ? `<p>${text}</p>` : ""): AssessmentEditorValue {
  return validateAssessmentValue(text, html);
}

function values(partial: Partial<Record<keyof SoapEditorValues, AssessmentEditorValue>>): SoapEditorValues {
  return { ...emptySoapEditorValues(), ...partial };
}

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
  editorValues?: SoapEditorValues;
  editorSeeds?: Record<"subjective" | "objective" | "assessment" | "plan", string>;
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
        editorSeeds={options.editorSeeds ?? rmeSoapSeeds(options.record)}
        editorValues={options.editorValues ?? emptySoapEditorValues()}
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

describe("SA-SIMRS-0039 §2 / sec_simrs_0039 #2 — 4 kolom SOAP", () => {
  it("SOAP_FIELDS kanonis S→O→A→P", () => {
    expect(SOAP_FIELDS.map((f) => [f.key, f.label])).toEqual([
      ["subjective", "Subjective (S)"],
      ["objective", "Objective (O)"],
      ["assessment", "Assessment (A)"],
      ["plan", "Plan (P)"]
    ]);
  });

  it("payload helper: HANYA kolom terisi, sanitasi HTML, TANPA chiefComplaint", () => {
    const payload = rmeSoapPayload(
      values({
        subjective: editor("S baru", "<p>S baru</p><script>alert(1)</script>"),
        plan: editor("ok", "<p>ok</p>")
      })
    );
    expect(Object.keys(payload)).toEqual(["subjective", "plan"]);
    expect(payload.subjective).toBe(sanitizeAssessmentHtml("<p>S baru</p><script>alert(1)</script>"));
    expect(payload.subjective).not.toMatch(/script|alert/i);
    expect(payload.plan).toBe("<p>ok</p>");
    expect(payload).not.toHaveProperty("chiefComplaint");
    expect(rmeSoapPayload(emptySoapEditorValues())).toEqual({});
  });

  it("seed per-field dari fieldnya sendiri (termasuk plan legacy 'ok'); tanpa gabung chiefComplaint", () => {
    const seeds = rmeSoapSeeds(RME_DRAFT);
    expect(seeds).toEqual({
      subjective: "<p>S tersimpan</p>",
      objective: "<p>O tersimpan</p>",
      assessment: "<p>A tersimpan</p>",
      plan: "<p>ok</p>"
    });
    expect(seeds.subjective).not.toContain("Keluhan tersimpan");
    expect(rmeSoapSeeds(undefined)).toEqual({
      subjective: "", objective: "", assessment: "", plan: ""
    });
    expect(rmeSoapSeeds({ ...RME_DRAFT, subjective: "3 < 5" }).subjective).toBe("<p>3 &lt; 5</p>");
  });

  it("guard kosong-semua & over-limit per kolom (teks atau HTML UTF-16)", async () => {
    expect(rmeSoapSaveError(emptySoapEditorValues())).toBe("Tulis minimal satu kolom SOAP terlebih dahulu.");
    expect(rmeSoapSaveError(values({ subjective: editor("   ", "<p>   </p>") })))
      .toBe("Tulis minimal satu kolom SOAP terlebih dahulu.");
    expect(rmeSoapSaveError(values({ assessment: editor("isi", "<p>isi</p>") }))).toBeNull();

    const over = "a".repeat(4001);
    expect(rmeSoapSaveError(values({ objective: editor(over, `<p>${over}</p>`) })))
      .toBe("Isi SOAP terlalu panjang — kurangi isi pada kolom yang melebihi 4000 karakter.");
    const near = "a".repeat(3998);
    expect(rmeSoapSaveError(values({ objective: editor(near, `<p>${near}</p>`) })))
      .toContain("terlalu panjang"); // HTML 4005 > 4000

    const emptyHtml = await renderView({ notFound: true, editorValues: emptySoapEditorValues() });
    expect(emptyHtml).toContain(">Buat RME draft</button>");
    expect(emptyHtml).toContain('disabled=""');
    expect(emptyHtml).toContain('role="alert"');
    expect(emptyHtml).toContain("Tulis minimal satu kolom SOAP terlebih dahulu.");

    const overHtml = await renderView({
      notFound: true,
      editorValues: values({ plan: editor(over, `<p>${over}</p>`) })
    });
    expect(overHtml).toContain('disabled=""');
    expect(overHtml).toContain("Isi Plan (P) terlalu panjang");
    expect(overHtml).toContain("Isi SOAP terlalu panjang");
    expect(overHtml).not.toContain("Tulis minimal satu kolom SOAP terlebih dahulu.");
  });

  it("kosong (404): 4 editor SOAP + tombol buat; tidak tampil tanpa write / kunjungan ditutup", async () => {
    const html = await renderView({
      notFound: true,
      loadError: httpError(404, "Medical record not found"),
      editorValues: values({ subjective: editor("Catatan baru") })
    });
    expect(html).toContain("Rekam Medis Elektronik (RME)");
    expect(html).toContain("RME kunjungan belum dibuat. Tagihan hanya dapat dibuat setelah RME draft ada.");
    expect(html).toContain(">Buat RME draft</button>");
    for (const { key, label } of SOAP_FIELDS) {
      expect(html).toContain(`for="rme-${key}"`);
      expect(html).toContain(`Memuat editor ${label}…`);
    }
    expect(html).not.toContain(">Simpan perubahan</button>");
    expect(html).not.toContain("Gagal memuat RME:");
    expect(html).not.toContain('for="rme-chiefComplaint"');
    expect(html).not.toContain("Keluhan utama");
    expect(html).not.toContain('name="status"');
    expect(html).not.toContain("vitalSigns");

    const readOnly = await renderView({ notFound: true, canWrite: false });
    expect(readOnly).not.toContain(">Buat RME draft</button>");
    expect(readOnly).not.toContain('for="rme-subjective"');
    const closed = await renderView({ notFound: true, visit: { endedAt: "2026-12-30T08:00:00.000Z" } });
    expect(closed).not.toContain(">Buat RME draft</button>");
  });

  it("draft: baca 4 kolom per-field tersanitasi + Keluhan utama React-escape + vitalSigns + gerbang finalize", async () => {
    const unpaid = await renderView({
      record: RME_DRAFT,
      visit: { invoice: { id: "inv.invalid", status: "UNPAID", guarantorId: null } }
    });
    expect(unpaid).toContain(">Draft</div>");
    expect(unpaid).toContain("Keluhan utama");
    expect(unpaid).toContain("Keluhan tersimpan");
    expect(unpaid).not.toContain('for="rme-chiefComplaint"');
    expect(unpaid).toContain("Subjective (S)");
    expect(unpaid).toContain("<p>S tersimpan</p>");
    expect(unpaid).toContain("Objective (O)");
    expect(unpaid).toContain("O tersimpan");
    expect(unpaid).toContain("Assessment (A)");
    expect(unpaid).toContain("<p>A tersimpan</p>");
    expect(unpaid).not.toContain("alert(1)");
    expect(unpaid).toContain("Plan (P)");
    expect(unpaid).toContain("ok");
    expect(unpaid).not.toContain("Catatan RME lama");
    expect(unpaid).toContain('for="rme-subjective"');
    expect(unpaid).toContain('for="rme-plan"');
    expect(unpaid).toContain(">Simpan perubahan</button>");
    expect(unpaid).toContain(">Finalisasi RME</button>");
    expect(unpaid).toContain("Tagihan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME.");

    const noInvoice = await renderView({ record: RME_DRAFT });
    expect(noInvoice).toContain("Tagihan belum dibuat — buat tagihan di Billing terlebih dahulu (RME draft sudah cukup).");
    const paid = await renderView({ record: RME_DRAFT, visit: { invoice: { id: "inv.invalid", status: "PAID" } } });
    expect(paid).not.toContain("Tagihan belum lunas/tertanggung penjamin");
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
    expect(container).toContain('for="rme-plan"');
  });

  it("sec #2 mitigasi: kolom tersimpan dikosongkan → role=status, payload omit, blok baca tetap tampil", async () => {
    const cleared = values({
      subjective: editor("S diisi"), // S diisi; O & P dikosongkan padahal tersimpan
      assessment: editor("Sakit", "<p>Sakit</p>")
    });
    const html = await renderView({ record: RME_DRAFT, editorValues: cleared });
    const statusMatches = html.match(/role="status"/g) ?? [];
    expect(statusMatches.length).toBe(2); // Objective & Plan, HANYA yang tersimpan non-kosong
    expect(html).toContain("Kolom dikosongkan di form; nilai tersimpan tidak dihapus dan tetap tampil di blok baca.");
    expect(html).not.toContain("terhapus dari RME");
    expect(html).toContain("O tersimpan"); // blok baca tetap
    expect(html).toContain("ok");
    expect(html).toContain("<p>A tersimpan</p>");
    expect(rmeSoapPayload(cleared)).toEqual({ subjective: "<p>S diisi</p>", assessment: "<p>Sakit</p>" });
    expect(rmeSoapPayload(cleared)).not.toHaveProperty("objective");
    expect(rmeSoapPayload(cleared)).not.toHaveProperty("plan");
    expect(rmeSoapPayload(cleared)).not.toHaveProperty("chiefComplaint");

    // Kolom tersimpan yang TIDAK dikosongkan → tidak ada indikator
    const full = values({
      subjective: editor("S"), objective: editor("O"), assessment: editor("A"), plan: editor("P")
    });
    expect((await renderView({ record: RME_DRAFT, editorValues: full })).match(/role="status"/g) ?? [])
      .toHaveLength(0);
  });

  it("sec #2 + sec #1: chiefComplaint & SOAP jahat React-escape / tersanitasi (0 sink tambahan)", async () => {
    const record: MedicalRecord = {
      ...RME_DRAFT,
      chiefComplaint: "<script>alert('xss')</script>",
      subjective: "<script>alert(1)</script>",
      objective: "<img src=x onerror=alert(1)>",
      assessment: "<p>Aman</p>",
      plan: null
    };
    const html = await renderView({ record });
    expect(html).toContain("Keluhan utama");
    expect(html).toContain("&lt;script&gt;alert(&#x27;xss&#x27;)&lt;/script&gt;"); // React-escape baris teks
    expect(html).not.toContain("<script>alert");
    expect(html).not.toContain("<img src=x");
    expect(html).not.toContain("onerror=alert(1)");
    expect(html).toContain("<p>Aman</p>");
    expect(html).toContain("—"); // kolom kosong tampil placeholder baca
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

  it("FINAL: baca 4 kolom per-field + Keluhan utama + badge Final + tautan Resume; closed read-only", async () => {
    const finalRecord: MedicalRecord = {
      ...RME_DRAFT,
      status: "FINAL",
      signedAt: "2026-12-30T07:00:00.000Z",
      subjective: "<p>S final</p><script>alert(1)</script>",
      objective: "<p>O final</p>",
      assessment: "<p>Isi final</p><script>alert(2)</script>",
      plan: "<p>P final</p>"
    };
    const html = await renderView({ record: finalRecord, visit: { endedAt: "2026-12-30T08:00:00.000Z" } });
    expect(html).toContain(">Final</div>");
    expect(html).toContain("Keluhan utama");
    expect(html).toContain("Keluhan tersimpan");
    expect(html).toContain("<p>S final</p>");
    expect(html).toContain("<p>O final</p>");
    expect(html).toContain("<p>Isi final</p>");
    expect(html).toContain("<p>P final</p>");
    expect(html).not.toContain("alert(1)");
    expect(html).not.toContain("alert(2)");
    expect(html).not.toContain("<script");
    expect(html).toContain("Resume medis");
    expect(html).toContain(`href="/dashboard/visits/${VISIT_ID}/resume"`);
    expect(html).not.toContain(">Simpan perubahan</button>");
    expect(html).not.toContain(">Finalisasi RME</button>");
    expect(html).not.toContain('for="rme-subjective"');

    const closedDraft = await renderView({
      record: RME_DRAFT,
      visit: { endedAt: "2026-12-30T08:00:00.000Z", invoice: { id: "inv.invalid", status: "PAID" } }
    });
    expect(closedDraft).not.toContain(">Simpan perubahan</button>");
    expect(closedDraft).not.toContain(">Finalisasi RME</button>");
    expect(closedDraft).not.toContain('for="rme-subjective"');
  });

  it("error non-404: pesan inline + tombol Coba lagi; inline error mutasi tampil", async () => {
    const html = await renderView({ loadError: httpError(500, "Gagal memuat RME dari server") });
    expect(html).toContain("Gagal memuat RME: Gagal memuat RME dari server");
    expect(html).toContain(">Coba lagi</button>");
    const mutationError = await renderView({
      record: RME_DRAFT,
      inlineError: "Tagihan kunjungan belum lunas/tertanggung penjamin — selesaikan billing sebelum finalisasi RME (Fase 6)"
    });
    expect(mutationError).toContain('role="alert"');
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

  it("klien API: create/update kirim subset SOAP tanpa chiefComplaint; finalize utuh", async () => {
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

    const input = rmeSoapPayload(values({
      subjective: editor("S baru", "<p>S baru</p>"),
      assessment: editor("A baru", "<p>A baru</p>")
    }));
    await getMedicalRecordByVisit(VISIT_ID);
    await createMedicalRecord(VISIT_ID, input);
    await updateMedicalRecord(RME_ID, input);
    await finalizeMedicalRecord(RME_ID);

    expect(calls).toEqual([
      { method: "GET", url: `/medical-records/visit/${VISIT_ID}` },
      { method: "POST", url: `/medical-records/visit/${VISIT_ID}`, body: { subjective: "<p>S baru</p>", assessment: "<p>A baru</p>" } },
      { method: "PATCH", url: `/medical-records/${RME_ID}`, body: { subjective: "<p>S baru</p>", assessment: "<p>A baru</p>" } },
      { method: "POST", url: `/medical-records/${RME_ID}/finalize`, body: {} }
    ]);
    for (const call of calls.filter((c) => c.method === "POST" || c.method === "PATCH")) {
      expect(Object.keys(call.body as object)).toEqual(
        call.url.endsWith("/finalize") ? [] : ["subjective", "assessment"]
      );
      expect(call.body).not.toHaveProperty("chiefComplaint");
    }
  });
});
