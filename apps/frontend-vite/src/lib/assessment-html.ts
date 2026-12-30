/**
 * @file assessment-html.ts
 * @path apps/frontend-vite/src/lib/assessment-html.ts
 * @description [SA-SIMRS-0036 / SA-SIMRS-0038 / sec_simrs_0036 & 0038] Helper
 *   sanitasi TUNGGAL untuk field `assessment` ("Isi RME"). Dipakai saat simpan,
 *   saat seed editor draft existing, dan saat render baca satu-satunya sink HTML
 *   pada FE. Allowlist ketat: 11 tag / 0 atribut tanpa profil bawaan. Jalur
 *   non-browser tidak pernah mengembalikan input mentah (fallback strip + escape).
 */

import DOMPurify from "dompurify";

/** Paritas `@MaxLength(4000)` pada `UpsertAssessmentDto` (UTF-16 `.length`). */
export const ASSESSMENT_MAX_LENGTH = 4000;

const ALLOWED_TAGS = ["p", "br", "strong", "b", "em", "i", "u", "ul", "ol", "li", "h2"];
const ALLOWED_ATTR: string[] = [];
const FORBID_TAGS = [
  "script",
  "style",
  "iframe",
  "object",
  "embed",
  "form",
  "input",
  "button",
  "a",
  "img",
  "svg",
  "math",
  "table",
  "link",
  "meta"
];

const TAG_PATTERN = /<\s*\/?\s*[a-z][^>]*>/i;
const DANGEROUS_BLOCK_PATTERN =
  /<\s*(script|style|iframe|object|embed|form|svg|math|template|noscript|title|textarea)\b[^>]*>[\s\S]*?<\s*\/\s*\1\s*>|<\s*(script|style|iframe|object|embed|form|svg|math|template|noscript|title|textarea)\b[^>]*\/?>/gi;

/** Kontrak allowlist DOMPurify (11 tag / 0 atribut; tanpa profil bawaan). */
export const ASSESSMENT_PURIFY_CONFIG = {
  ALLOWED_TAGS: [...ALLOWED_TAGS],
  ALLOWED_ATTR: [...ALLOWED_ATTR],
  FORBID_TAGS: [...FORBID_TAGS],
  ALLOW_DATA_ATTR: false,
  ALLOW_ARIA_ATTR: false
};

export interface AssessmentEditorValue {
  /** Teks terbaca editor (newline antar blok dipertahankan, paritas getText()). */
  text: string;
  /** HTML tersanitasi yang persis dikirim sebagai `assessment` RME. */
  html: string;
  textLength: number;
  htmlLength: number;
  empty: boolean;
  overLimit: boolean;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Fallback deterministik untuk lingkungan tanpa DOM (SSR / `bun:test`).
 * Menghapus blok berbahaya beserta isinya (berulang untuk payload bersarang),
 * membuang sisa tag, lalu meng-escape seluruh teks. Tidak ada passthrough.
 */
function fallbackStrip(raw: string): string {
  let stripped = raw;
  for (let pass = 0; pass < 8; pass += 1) {
    const next = stripped.replace(DANGEROUS_BLOCK_PATTERN, "");
    if (next === stripped) break;
    stripped = next;
  }
  return escapeHtml(stripped.replace(/<[^>]*>/g, ""));
}

/**
 * Sanitasi satu-satunya untuk asesmen. Entri teks polos lama tanpa pola tag
 * di-escape dan dibungkus `<p>`, sehingga `3 < 5` tetap terbaca benar.
 */
export function sanitizeAssessmentHtml(input: string | null | undefined): string {
  const source = typeof input === "string" ? input : "";
  if (!source) return "";

  const hasTag = TAG_PATTERN.test(source);
  const candidate = hasTag ? source : `<p>${escapeHtml(source)}</p>`;

  if (typeof window === "undefined") {
    return hasTag ? `<p>${fallbackStrip(source)}</p>` : candidate;
  }

  return DOMPurify.sanitize(candidate, ASSESSMENT_PURIFY_CONFIG);
}

/** Hitung validasi FE (teks terbaca & HTML tersanitasi, keduanya ≤ 4000 UTF-16). */
export function validateAssessmentValue(text: string, html: string): AssessmentEditorValue {
  const cleanHtml = html ? sanitizeAssessmentHtml(html) : "";
  const textLength = text.length;
  const htmlLength = cleanHtml.length;
  return {
    text,
    html: cleanHtml,
    textLength,
    htmlLength,
    empty: text.trim().length === 0,
    overLimit: textLength > ASSESSMENT_MAX_LENGTH || htmlLength > ASSESSMENT_MAX_LENGTH
  };
}
