/**
 * @file resume-text.util.ts
 * @path apps/backend/src/modules/medical-records/resume-text.util.ts
 * @description [SA-SIMRS-0039 §3.2 + sec_simrs_0039 #1] Util murni strip HTML→teks
 *   polos untuk ringkasan resume medis. Nol import / nol dependency baru:
 *   regex bawaan bahasa, sinkron, tanpa DOM/network/eval.
 *   Urutan dikunci: buang komentar + blok berbahaya beserta isi (pasangan dulu,
 *   fail-closed untuk bersarang/tak berpasangan) → konversi struktural → dekode
 *   entitas SATU-PASS sesudah strip → rapikan whitespace.
 */

const DANGEROUS_NAMES =
  "script|style|iframe|object|embed|form|svg|math|template|noscript|title|textarea";

/** [sec #1] Pola atribut tahan-kutip: `>` di dalam `"…"`/`'…'` tidak mengakhiri tag. */
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;

const COMMENT_RE = /<!--[\s\S]*?-->/g;
const UNCLOSED_COMMENT_RE = /<!--[\s\S]*$/;

const DANGEROUS_SCAN_RE = new RegExp(`<\\s*(/?)\\s*(${DANGEROUS_NAMES})\\b${ATTRS}\\s*/?>`, "gi");
const DANGEROUS_PAIRED_RE = new RegExp(
  `<\\s*(${DANGEROUS_NAMES})\\b${ATTRS}>\\s*[\\s\\S]*?<\\s*\\/\\s*\\1\\s*>`,
  "gi"
);

/** Tag = wajib diawali `[a-z]` setelah `<`/`</` agar teks polos `3 < 5` utuh. */
const TAG_RE = new RegExp(`<\\s*/?\\s*[a-z]${ATTRS}>`, "gi");
const UNFINISHED_TAG_RE = new RegExp(`<\\s*/?\\s*[a-z]${ATTRS}$`, "i");
const UNFINISHED_TAG_LOOSE_RE = /<\s*\/?\s*[a-z][^>]*$/i;

const STRUCTURAL_CLOSE_RE = /^<\s*\/\s*([a-z][a-z0-9]*)/i;
const STRUCTURAL_OPEN_RE = /^<\s*([a-z][a-z0-9]*)/i;

const ENTITY_RE = /&(?:nbsp|amp|lt|gt|quot|apos|#(?:x([0-9a-f]+)|(\d+)));|\u00a0/gi;
const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'"
};

/**
 * [sec #1 koreksi B] Fail-closed untuk blok berbahaya bersarang / tak berpasangan:
 * bila pembuka jenis sama muncul lagi sebelum pasangan penutupnya, atau pembuka
 * tetap tak tertutup, buang dari pembuka terluar sampai akhir string (konten
 * tak-tertutup tidak pernah dikutip ke summary).
 */
function cutDangerousTail(text: string): string {
  const stack: Array<{ name: string; index: number }> = [];
  let cutFrom = -1;
  for (const match of text.matchAll(DANGEROUS_SCAN_RE)) {
    const full = match[0];
    const isClosing = match[1] === "/";
    const name = (match[2] ?? "").toLowerCase();
    if (isClosing) {
      const idx = stack.map((entry) => entry.name).lastIndexOf(name);
      if (idx !== -1) stack.splice(idx, 1);
      continue;
    }
    // Tag mandiri (mis. <embed .../>) tidak memiliki konten yang dibuang.
    if (/\/\s*>$/.test(full)) continue;
    const openIdx = stack.findIndex((entry) => entry.name === name);
    const openEntry = openIdx !== -1 ? stack[openIdx] : undefined;
    if (openEntry) {
      cutFrom = openEntry.index;
      break;
    }
    stack.push({ name, index: match.index ?? 0 });
  }
  const firstUnclosed = stack[0];
  if (cutFrom === -1 && firstUnclosed) cutFrom = firstUnclosed.index;
  return cutFrom === -1 ? text : text.slice(0, cutFrom);
}

function decodeEntity(match: string, hex: string | undefined, dec: string | undefined): string {
  if (match === "\u00a0") return " ";
  const key = match.slice(1, -1).toLowerCase();
  const named = NAMED_ENTITIES[key];
  if (named !== undefined) return named;
  const codePoint = hex !== undefined ? Number.parseInt(hex, 16) : Number.parseInt(dec ?? "", 10);
  if (
    !Number.isSafeInteger(codePoint) ||
    codePoint < 0 ||
    codePoint > 0x10ffff ||
    (codePoint >= 0xd800 && codePoint <= 0xdfff)
  ) {
    return match;
  }
  if (codePoint === 160) return " ";
  return String.fromCodePoint(codePoint);
}

export function stripHtmlToResumeText(input: string | null | undefined): string {
  if (typeof input !== "string" || !input) return "";

  // 1. Komentar + blok berbahaya: pasangan dulu (≤8 pass), fail-closed nesting,
  //    baru pembuka tak berpasangan di sisa string dibuang sampai akhir.
  let text = input.replace(COMMENT_RE, "").replace(UNCLOSED_COMMENT_RE, "");
  text = cutDangerousTail(text);
  for (let pass = 0; pass < 8; pass += 1) {
    const next = text.replace(DANGEROUS_PAIRED_RE, "");
    if (next === text) break;
    text = next;
  }
  text = cutDangerousTail(text);

  // 2. Konversi struktural + [sec #1 koreksi C] buang tag tak tertutup di ujung string.
  text = text.replace(TAG_RE, (tag) => {
    const close = STRUCTURAL_CLOSE_RE.exec(tag);
    if (close) {
      const name = (close[1] ?? "").toLowerCase();
      return name === "p" || name === "h2" || name === "li" || name === "ul" || name === "ol"
        ? "\n"
        : "";
    }
    const open = STRUCTURAL_OPEN_RE.exec(tag);
    if (!open) return "";
    const name = (open[1] ?? "").toLowerCase();
    if (name === "br") return "\n";
    if (name === "li") return "- ";
    return "";
  });
  text = text.replace(UNFINISHED_TAG_RE, "").replace(UNFINISHED_TAG_LOOSE_RE, "");

  // 3. Dekode entitas SATU-PASS sesudah strip (&amp;lt; → &lt;, bukan `<`).
  text = text.replace(ENTITY_RE, decodeEntity);

  // 4. Rapikan whitespace.
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/[ \t]+$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
