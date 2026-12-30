/**
 * @file assessment_wysiwyg.test.ts
 * @path apps/frontend-vite/test/assessment_wysiwyg.test.ts
 * @description [DEV-SIMRS-0070 / SA-SIMRS-0036 / SA-SIMRS-0038 / SA-SIMRS-0039]
 *   AT-01..AT-12 (source-assert + helper + validasi batas), murni `bun:test`
 *   tanpa browser, secret, atau PII. Kontrak DEV-0076: 4 kolom SOAP WYSIWYG,
 *   sink tunggal di komponen baca per-field, payload subset tanpa chiefComplaint.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "bun:test";

import {
  ASSESSMENT_MAX_LENGTH,
  ASSESSMENT_PURIFY_CONFIG,
  sanitizeAssessmentHtml,
  validateAssessmentValue
} from "../src/lib/assessment-html";

const ROOT = path.resolve(import.meta.dir, "..");
const CODE_ROOT = path.resolve(ROOT, "src");
const MONOREPO = path.resolve(ROOT, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const EDITOR_SRC = read("src/components/assessment-editor.tsx");
const ROUTE_SRC = read("src/routes/dashboard-visit-detail.tsx");
const API_SRC = read("src/lib/simrs-api.ts");
const HELPER_SRC = read("src/lib/assessment-html.ts");
const FE_MANIFEST = JSON.parse(read("package.json"));
const LOCK = readFileSync(path.join(MONOREPO, "bun.lock"), "utf8");

/** Hindari menambah token sink HTML ke pohon src saat grep gate dijalankan. */
const HTML_SINK = "dangerouslySet" + "InnerHTML";
const RAW_HTML_PROP = "inner" + "HTML";

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((entry) => {
    const full = path.join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const ALL_SRC = walk(CODE_ROOT)
  .filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))
  .map((f) => ({ rel: path.relative(ROOT, f), content: readFileSync(f, "utf8") }));

describe("AT-01 — source-assert spec editor & supply-chain allow-list", () => {
  it("lazy chunk + StarterKit schema persis + Placeholder", () => {
    expect(ROUTE_SRC).toContain('lazy(() => import("@/components/assessment-editor"))');
    expect(ROUTE_SRC).toContain("<Suspense");
    expect(EDITOR_SRC).toContain('import { Placeholder } from "@tiptap/extensions/placeholder"');
    expect(EDITOR_SRC).toContain('import StarterKit from "@tiptap/starter-kit"');
    expect(EDITOR_SRC).toContain("heading: { levels: [2] }");
    for (const key of ["link", "code", "codeBlock", "strike", "blockquote", "horizontalRule"]) {
      expect(EDITOR_SRC).toContain(`${key}: false`);
    }
    expect(EDITOR_SRC).toContain('Placeholder.configure({ placeholder: "Tulis asesmen\\u2026" })');
  });

  it("toolbar tepat 7 tombol dengan aria-label & command yang dikunci", () => {
    const labels = [
      "Paragraf",
      "Judul",
      "Tebal",
      "Miring",
      "Garis bawah",
      "Daftar titik",
      "Daftar nomor"
    ];
    for (const label of labels) {
      expect(EDITOR_SRC).toContain(`label: "${label}"`);
      expect(EDITOR_SRC).toContain("aria-label={label}");
      expect(EDITOR_SRC).toContain("aria-pressed=");
      expect(EDITOR_SRC).toContain('onMouseDown={(event) => event.preventDefault()}');
    }
    for (const command of [
      "setParagraph()",
      "toggleHeading({ level: 2 })",
      "toggleBold()",
      "toggleItalic()",
      "toggleUnderline()",
      "toggleBulletList()",
      "toggleOrderedList()"
    ]) {
      expect(EDITOR_SRC).toContain(command);
    }
    expect(EDITOR_SRC.match(/label: "/g)?.length).toBe(7);
  });

  it("nol import paket DENY dan nol jalur auth lokal di file asesmen", () => {
    const files = [EDITOR_SRC, HELPER_SRC, ROUTE_SRC].join("\n");
    for (const deny of [
      "@tiptap/extension-underline",
      "@tiptap/extension-placeholder",
      "@types/dompurify",
      "isomorphic-dompurify"
    ]) {
      expect(files).not.toContain(deny);
    }
    expect(files).not.toMatch(/passport|bcrypt|TOTP|JWT_ACCESS|JWT_REFRESH|SEED_DEFAULT/i);
  });

  it("manifest + lockfile sesuai allow-list SA §9 (resolusi tepat + sha512)", () => {
    expect(FE_MANIFEST.dependencies["@tiptap/react"]).toBe("^3.35.3");
    expect(FE_MANIFEST.dependencies["@tiptap/starter-kit"]).toBe("^3.35.3");
    expect(FE_MANIFEST.dependencies["@tiptap/pm"]).toBe("^3.35.3");
    expect(FE_MANIFEST.dependencies["@tiptap/extensions"]).toBe("^3.35.3");
    expect(FE_MANIFEST.dependencies.dompurify).toBe("^3.5.2");

    const tiptapResolved = [...LOCK.matchAll(/"(@tiptap\/[^"]+)": \["\1@([^"]+)"/g)];
    expect(tiptapResolved.length).toBeGreaterThan(20);
    for (const [, , version] of tiptapResolved) expect(version).toBe("3.35.3");
    expect(LOCK).toMatch(/"dompurify": \["dompurify@3\.5\.2"/);

    const addedEntries = [...LOCK.matchAll(/^    "([^"]+)": \["\1@([^"]+)", "", \{[^}]*\}, "(sha512-[^"]+)"\]/gm)];
    for (const [, , , integrity] of addedEntries) expect(integrity.startsWith("sha512-")).toBe(true);
    expect(LOCK).not.toContain("isomorphic-dompurify");
    expect(LOCK).not.toContain("@types/dompurify");
    expect(LOCK).not.toContain("@tiptap/extension-placeholder");
  });
});

describe("AT-02 / AT-03 — helper sanitasi allowlist 11 tag / 0 atribut", () => {
  it("kontrak DOMPurify: 11 tag, 0 atribut, FORBID_TAGS, tanpa USE_PROFILES", () => {
    expect([...ASSESSMENT_PURIFY_CONFIG.ALLOWED_TAGS]).toEqual([
      "p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h2"
    ]);
    expect([...ASSESSMENT_PURIFY_CONFIG.ALLOWED_ATTR]).toEqual([]);
    expect(ASSESSMENT_PURIFY_CONFIG.ALLOW_DATA_ATTR).toBe(false);
    expect(ASSESSMENT_PURIFY_CONFIG.ALLOW_ARIA_ATTR).toBe(false);
    expect(ASSESSMENT_PURIFY_CONFIG.FORBID_TAGS).toEqual(
      expect.arrayContaining(["script", "style", "iframe", "object", "embed", "form", "a", "img", "svg", "math", "table"])
    );
    expect(HELPER_SRC).not.toContain("USE_PROFILES");
    expect(HELPER_SRC).toContain('typeof window === "undefined"');
  });

  it("AT-02: HTML sah memakai tepat tag allowlist", () => {
    const valid = "<p><strong>aaa</strong> <em>bbb</em> <u>ccc</u></p><ul><li>x</li></ul><ol><li>y</li></ol><h2>Judul</h2>";
    const tags = [...valid.matchAll(/<\/?([a-z0-9]+)/gi)].map((m) => m[1].toLowerCase());
    for (const tag of new Set(tags)) {
      expect(ASSESSMENT_PURIFY_CONFIG.ALLOWED_TAGS).toContain(tag);
    }
    expect(valid).not.toMatch(/\son[a-z]+\s*=/i);
  });

  it("AT-03: payload jahat tidak pernah di-pass-through (fallback non-browser)", () => {
    const payloads = [
      '<p>aman</p><script>alert(1)</script>',
      '<img src=x onerror="alert(1)">',
      '<p onclick="alert(1)">teks</p>',
      '<a href="javascript:alert(1)">klik</a>',
      '<p style="background:url(javascript:alert(1))" class="x" id="y" data-a="1" aria-label="z">isi</p>',
      '<scr<script>ipt>alert(1)</script>ipt><iframe src="javascript:alert(1)">boom</iframe>'
    ];
    for (const dirty of payloads) {
      const clean = sanitizeAssessmentHtml(dirty);
      expect(clean).toMatch(/^<p>[\s\S]*<\/p>$/);
      expect(clean).not.toMatch(/<\s*(script|img|a|iframe|style|object|embed)\b/i);
      expect(clean).not.toMatch(/\son[a-z]+\s*=/i);
      expect(clean).not.toMatch(/href\s*=/i);
      expect(clean).not.toMatch(/javascript:/i);
      const inner = clean.slice(3, -4);
      expect(inner).not.toMatch(/<\s*[a-z][^>]*>/i);
    }
    expect(sanitizeAssessmentHtml("<p>aman</p><script>alert(1)</script>")).toContain("aman");
    expect(sanitizeAssessmentHtml("<p>aman</p><script>alert(1)</script>")).not.toContain("alert(1)");
  });
});

describe("AT-04 / AT-09 — backward compatibility teks polos & sink tunggal", () => {
  it("teks polos dibungkus paragraf & di-escape (termasuk '<' non-tag)", () => {
    expect(sanitizeAssessmentHtml("Nyeri dada sejak pagi")).toBe("<p>Nyeri dada sejak pagi</p>");
    expect(sanitizeAssessmentHtml("3 < 5")).toBe("<p>3 &lt; 5</p>");
    expect(sanitizeAssessmentHtml("A & B")).toBe("<p>A &amp; B</p>");
    expect(sanitizeAssessmentHtml(null)).toBe("");
    expect(sanitizeAssessmentHtml(undefined)).toBe("");
    expect(sanitizeAssessmentHtml("")).toBe("");
  });

  it("satu-satunya sink HTML di seluruh FE adalah komponen baca per-field SOAP tersanitasi", () => {
    const sinkHits = ALL_SRC.filter((f) => f.content.includes(HTML_SINK));
    expect(sinkHits.map((f) => f.rel)).toEqual(["src/routes/dashboard-visit-detail.tsx"]);
    expect(ROUTE_SRC.match(new RegExp(HTML_SINK, "g"))?.length).toBe(1);
    expect(ROUTE_SRC).toContain("function RmeSoapReadField(");
    expect(ROUTE_SRC).toContain("const safeHtml = sanitizeAssessmentHtml(value);");
    expect(ROUTE_SRC).toContain(`${HTML_SINK}={{ __html: safeHtml }}`);
    expect(ROUTE_SRC).toContain("<RmeSoapReadField key={key} label={label} value={record[key]} />");
    expect(ROUTE_SRC).not.toContain("a.notes");
    expect(ROUTE_SRC).not.toContain("Asesmen minimum");
    for (const f of ALL_SRC) {
      expect(f.content).not.toMatch(/document\.write|insertAdjacentHTML|\.outerHTML/);
      expect(f.content).not.toContain(RAW_HTML_PROP);
    }
  });

  it("gate pencabutan kartu: 0 pemanggil upsertVisitAssessment, 0 POST /visits/:id/assessment, 0 a.notes", () => {
    for (const f of ALL_SRC) {
      expect(f.content).not.toContain("upsertVisitAssessment");
      expect(f.content).not.toMatch(/\/visits\/[^`]*\/assessment/);
      expect(f.content).not.toContain("a.notes");
    }
    expect(API_SRC).not.toContain("upsertVisitAssessment");
    // Kartu rantai "Asesmen" & tipe VisitDetail.assessments dipertahankan (jumlah relasi).
    expect(ROUTE_SRC).toContain("visit.assessments.length > 0");
    expect(ROUTE_SRC).toContain("Tercatat · ${visit.assessments.length} entri");
  });
});

describe("AT-07 / AT-08 — validasi kosong & batas 4000 UTF-16", () => {
  it("kosong (teks trim) diblokir", () => {
    for (const text of ["", "   ", "\n\t "]) {
      const v = validateAssessmentValue(text, "");
      expect(v.empty).toBe(true);
      expect(v.overLimit).toBe(false);
    }
    const filled = validateAssessmentValue("Nyeri ringan", "<p>Nyeri ringan</p>");
    expect(filled.empty).toBe(false);
    expect(filled.overLimit).toBe(false);
  });

  it("teks 4001 ditolak; HTML tersanitasi >4000 walau teks ≤4000 ditolak", () => {
    expect(ASSESSMENT_MAX_LENGTH).toBe(4000);
    const textOver = "a".repeat(4001);
    const vOver = validateAssessmentValue(textOver, `<p>${textOver}</p>`);
    expect(vOver.textLength).toBe(4001);
    expect(vOver.overLimit).toBe(true);

    // 3998 char teks → fallback <p>...</p> = 4005 char HTML > 4000 (paritas @MaxLength)
    const near = "a".repeat(3998);
    const vHtmlOver = validateAssessmentValue(near, `<p>${near}</p>`);
    expect(vHtmlOver.textLength).toBeLessThanOrEqual(4000);
    expect(vHtmlOver.htmlLength).toBeGreaterThan(4000);
    expect(vHtmlOver.overLimit).toBe(true);

    const ok = "a".repeat(3990);
    expect(validateAssessmentValue(ok, `<p>${ok}</p>`).overLimit).toBe(false);
  });

  it("tombol Simpan disabled saat kosong/over-limit + error inline per kolom + toast programatik", () => {
    expect(ROUTE_SRC).toContain("disabled={pending || allEmpty || anyOverLimit}");
    expect(ROUTE_SRC).toContain("toast.error(reason)");
    expect(ROUTE_SRC).toContain('return "Tulis minimal satu kolom SOAP terlebih dahulu.";');
    expect(ROUTE_SRC).toContain("Isi SOAP terlalu panjang — kurangi isi pada kolom yang melebihi ");
    expect(ROUTE_SRC).toContain('role="alert"');
    expect(EDITOR_SRC).toContain('role="alert"');
    expect(EDITOR_SRC).toContain("Asesmen terlalu panjang — kurangi isi asesmen");
    expect(EDITOR_SRC).toContain("{shownLength}/{ASSESSMENT_MAX_LENGTH} karakter");
  });
});

describe("AT-06 / AT-12 — payload subset SOAP & seed per-field + mitigasi sec #2", () => {
  it("payload create/update = subset {subjective?,objective?,assessment?,plan?} tanpa chiefComplaint", () => {
    expect(ROUTE_SRC).toContain("createMedicalRecord(visitId, rmeSoapPayload(editorValues))");
    expect(ROUTE_SRC).toContain("updateMedicalRecord(record!.id, rmeSoapPayload(editorValues))");
    expect(ROUTE_SRC).toContain("if (!value.empty) payload[key] = sanitizeAssessmentHtml(value.html);");
    expect(ROUTE_SRC).toContain("<AssessmentEditor");
    expect(ROUTE_SRC).toContain('key={`${editorKey}-${key}`}');
    expect(ROUTE_SRC).toContain("SOAP_FIELDS.map(({ key, label }) =>");
    for (const label of ["Subjective (S)", "Objective (O)", "Assessment (A)", "Plan (P)"]) {
      expect(ROUTE_SRC).toContain(`label: "${label}"`);
    }
    expect(ROUTE_SRC).not.toContain("chiefComplaint:");
    expect(ROUTE_SRC).not.toContain("setNotes(a.notes");
  });

  it("editor menerima seed per-field tersanitasi & remount terkendali per record id", () => {
    expect(EDITOR_SRC).toContain("initialHtml?: string;");
    expect(EDITOR_SRC).toContain("initialHtml = \"\"");
    expect(EDITOR_SRC).toContain("content: sanitizeAssessmentHtml(initialHtml)");
    expect(EDITOR_SRC).not.toContain('content: ""');
    expect(ROUTE_SRC).toContain("initialHtml={editorSeeds[key]}");
    expect(ROUTE_SRC).toContain("onChange={(value) => onEditorChange(key, value)}");
    for (const field of ["subjective", "objective", "assessment", "plan"]) {
      expect(ROUTE_SRC).toContain(`${field}: sanitizeAssessmentHtml(record?.${field})`);
    }
    expect(ROUTE_SRC).toContain("if (!record || hydratedFor === record.id) return;");
    expect(ROUTE_SRC).toContain('editorKey={`rme-editor-${hydratedFor ?? "new"}`}');
  });

  it("sec #2: indikator role=status per kolom dikosongkan; tanpa toast/klaim terhapus", () => {
    expect(ROUTE_SRC).toContain('role="status"');
    expect(ROUTE_SRC).toContain("Kolom dikosongkan di form; nilai tersimpan tidak dihapus dan tetap tampil di blok baca.");
    expect(ROUTE_SRC).not.toContain("berhasil menghapus");
    expect(ROUTE_SRC).not.toContain("terhapus dari RME");
    expect(ROUTE_SRC).toContain('const chiefComplaint = rawChief.trim() ? rawChief : "";');
    expect(ROUTE_SRC).toContain('<p className="whitespace-pre-wrap text-sm">{chiefComplaint}</p>');
  });

  it("kartu triage/admisi & gating canWrite tidak berubah", () => {
    expect(ROUTE_SRC).toContain('hasPermission(profile.data ?? { permissions: [], roles: [] }, "visits.write")');
    expect(ROUTE_SRC).toContain("upsertVisitTriage(id, { notes: triageNotes, actionReferred })");
    expect(ROUTE_SRC).toContain("updateVisitAdmission(id, { reason, careReferred })");
    expect(ROUTE_SRC).toContain('placeholder="Catatan triage (opsional)"');
    expect(ROUTE_SRC).toContain('placeholder="Alasan admisi (opsional)"');
    expect(ROUTE_SRC).not.toContain('(jalur === "RAJAL" || jalur === "IGD")');
  });
});
