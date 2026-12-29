/**
 * DEV-SIMRS-0063 — form buat kunjungan dalam modal Dialog (state eksplisit).
 * Runner: bun test apps/frontend-vite/test/visit-create-modal.test.ts
 *
 * Murni: wiring statis, tanpa DOM/fetch nyata/secret/PII.
 */
import { readFileSync } from "node:fs";

import { describe, expect, it } from "bun:test";

const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const visits = read("../src/routes/dashboard-visits.tsx");
const queues = read("../src/routes/queues.tsx");
const api = read("../src/lib/simrs-api.ts");

describe("DEV-0063 — modal Tambah Kunjungan", () => {
  it("memakai primitive Dialog yang sama dengan modal Tambah Antrean, tanpa form inline", () => {
    expect(visits).toContain('from "@/components/ui/dialog"');
    expect(visits).toContain("<Dialog ");
    expect(visits).toContain("<DialogContent");
    expect(visits).toContain("<DialogHeader>");
    expect(visits).toContain("<DialogTitle>Tambah Kunjungan</DialogTitle>");
    expect(visits).toContain("<DialogFooter>");
    expect(visits).toContain("<DialogClose asChild>");
    expect(queues).toContain('from "@/components/ui/dialog"');
    expect(visits).toContain('action={canWrite ? <Button onClick={() => handleOpenChange(true)}>Tambah kunjungan</Button> : null}');
    expect(visits).not.toContain("Tutup form");
    expect(visits).not.toContain("Buat kunjungan — jalur wajib dipilih");
    expect(visits).not.toContain("<CardHeader>");
  });

  it("state eksplisit open, field, dan submitStatus idle → loading → success | error", () => {
    expect(visits).toContain('type VisitSubmitStatus = "idle" | "loading" | "success" | "error"');
    expect(visits).toContain("const [open, setOpen] = useState(false)");
    expect(visits).toContain("const [form, setForm] = useState<VisitForm>(EMPTY_FORM)");
    expect(visits).toContain('const [submitStatus, setSubmitStatus] = useState<VisitSubmitStatus>("idle")');
    expect(visits).toContain('setSubmitStatus("loading")');
    expect(visits).toContain('setSubmitStatus("success")');
    expect(visits).toContain('setSubmitStatus("error")');
    expect(visits).toContain('const canSubmit = submitStatus !== "loading" && Boolean(form.patientId && form.doctorId && form.jalur)');
    expect(visits).toContain('{submitStatus === "loading" ? "Menyimpan…" : "Simpan kunjungan"}');
    expect(visits).toContain('disabled={!canSubmit}');
  });

  it("sukses reset + tutup + refetch; error inline modal tetap terbuka; batal/X reset", () => {
    expect(visits).toContain('toast.success("Kunjungan dibuat — record jalur otomatis tersedia")');
    expect(visits).toContain("setForm(EMPTY_FORM)");
    expect(visits).toContain("setOpen(false)");
    expect(visits).toContain('await qc.invalidateQueries({ queryKey: ["dashboard-visits"] })');
    expect(visits).toContain('role="alert"');
    expect(visits).toContain("setSubmitError(getApiError(error))");
    expect(visits).toContain("resetFields();");
    expect(visits).toContain("enabled: open && canWrite");
  });

  it("field dan kontrak POST /visits tidak berubah (tanpa penjamin)", () => {
    for (const label of ["Pasien", "Dokter", "Jalur layanan (wajib)", "Keluhan"]) {
      expect(visits).toContain(`<Label>${label}</Label>`);
    }
    expect(visits).toContain('const JALUR: VisitJalur[] = ["RAJAL", "IGD", "RANAP"]');
    expect(visits).toContain("createVisit({");
    expect(visits).not.toContain("guarantorId");
    expect(api).toContain('api.post<ApiEnvelope<VisitDetail>>("/visits", input)');
    expect(visits).toContain("<DataTable");
    expect(visits).toContain('placeholder="Cari pasien/dokter…"');
  });
});
