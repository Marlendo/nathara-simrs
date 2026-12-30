/**
 * DEV-SIMRS-0076 — unit test stripper HTML→teks resume
 * (SA-SIMRS-0039 §3.2 + sec_simrs_0039 #1: 3 koreksi kasus tepi + 2 perjelasan).
 * Runner: bun test test/uat28/resume-text.util.test.ts (dari apps/backend)
 * Murni deterministik, tanpa DB/secret/PII/dependency baru.
 */

import { describe, expect, it } from "bun:test";

import { stripHtmlToResumeText } from "../../src/modules/medical-records/resume-text.util";

describe("SA-SIMRS-0039 §3.2 / sec_simrs_0039 #1 — stripHtmlToResumeText", () => {
  it("input non-string / kosong → empty string", () => {
    for (const input of [null, undefined, "", "   ", "<p></p>", "<p>  \n </p>"]) {
      expect(stripHtmlToResumeText(input as string | null | undefined)).toBe("");
    }
  });

  it("contoh pengunci SA: paragraf, inline formatting, list, br, h2", () => {
    expect(
      stripHtmlToResumeText("<p>Nyeri <strong>ringan</strong></p><ul><li>mual</li><li>demam</li></ul>")
    ).toBe("Nyeri ringan\n- mual\n- demam");
    expect(stripHtmlToResumeText("<p>TD 120/80</p>")).toBe("TD 120/80");
    expect(stripHtmlToResumeText("ok")).toBe("ok");
    expect(stripHtmlToResumeText("<h2>Judul</h2><br/><p>Isi</p><ol><li>satu</li><li>dua</li></ol>"))
      .toBe("Judul\n\nIsi\n- satu\n- dua");
    expect(stripHtmlToResumeText("<div><span>Teks</span> <em>bebas</em></div>")).toBe("Teks bebas");
  });

  it("tag wajib diawali [a-z]: teks polos '3 < 5' utuh", () => {
    expect(stripHtmlToResumeText("3 < 5")).toBe("3 < 5");
    expect(stripHtmlToResumeText("5 > 3")).toBe("5 > 3");
    expect(stripHtmlToResumeText("3 &lt; 5")).toBe("3 < 5");
  });

  it("dekode entitas SATU-PASS setelah strip (anti double-decode)", () => {
    expect(stripHtmlToResumeText("&amp; &lt; &gt; &quot; &#39; &apos; &nbsp; &#160; \u00a0"))
      .toBe("& < > \" ' '");
    expect(stripHtmlToResumeText("&amp;lt;")).toBe("&lt;");
    expect(stripHtmlToResumeText("&#x3c;")).toBe("<");
    expect(stripHtmlToResumeText("&#60;")).toBe("<");
    expect(stripHtmlToResumeText("A&nbsp;B")).toBe("A B");
    // Entitas tidak pernah diproses ulang sebagai tag
    expect(stripHtmlToResumeText("&lt;script&gt;alert(1)&lt;/script&gt;"))
      .toBe("<script>alert(1)</script>");
    // Di luar rentang / surrogate → entitas asli dipertahankan
    expect(stripHtmlToResumeText("&#x110000; &#xD800; &#99999999999999999999999;"))
      .toBe("&#x110000; &#xD800; &#99999999999999999999999;");
  });

  it("sec #1 koreksi A: atribut tahan-kutip ('>' di dalam kutip)", () => {
    expect(stripHtmlToResumeText('<div title="a>b">Halo</div>')).toBe("Halo");
    expect(stripHtmlToResumeText("<div title='a>b'>Halo</div>")).toBe("Halo");
    expect(stripHtmlToResumeText('<script title="a>b">alert(1)</script>')).toBe("");
    expect(stripHtmlToResumeText('<script title="a>b">alert(1)')).toBe("");
    expect(stripHtmlToResumeText('<p title="a>b">Aman</p><iframe title="x>y">boom</iframe>'))
      .toBe("Aman");
  });

  it("sec #1 koreksi B: fail-closed nesting & blok berbahaya tak berpasangan", () => {
    expect(stripHtmlToResumeText("<script><script>alert(1)</script>alert(2)</script>")).toBe("");
    expect(stripHtmlToResumeText("<script>alert(1)</script><p>Aman</p>")).toBe("Aman");
    expect(stripHtmlToResumeText("<p>Aman</p><script>b</script>")).toBe("Aman");
    expect(stripHtmlToResumeText("<style>body{color:red}</style><p>Aman</p>")).toBe("Aman");
    expect(stripHtmlToResumeText("<!-- <script>alert(1)</script> --><p>Aman</p>")).toBe("Aman");
    expect(stripHtmlToResumeText("<p>Aman</p><!-- komentar tak tertutup")).toBe("Aman");
    for (const tag of [
      "script", "style", "iframe", "object", "embed", "form", "svg", "math",
      "template", "noscript", "title", "textarea"
    ]) {
      expect(stripHtmlToResumeText(`<${tag}>berbahaya</${tag}><p>Aman</p>`), tag).toBe("Aman");
      expect(stripHtmlToResumeText(`<p>Aman</p><${tag}>tak tertutup`), tag).toBe("Aman");
    }
  });

  it("sec #1 koreksi C: tag biasa tak tertutup di ujung string dibuang", () => {
    expect(stripHtmlToResumeText("<p>ABC")).toBe("ABC");
    expect(stripHtmlToResumeText("<img src=x onerror=alert(1)")).toBe("");
    expect(stripHtmlToResumeText("<p>Aman</p><img src=x onerror=alert(1)")).toBe("Aman");
    expect(stripHtmlToResumeText('<a href="javascript:alert(1)')).toBe("");
  });

  it("whitespace: CRLF, run spasi, trailing spasi, maks 2 newline, trim", () => {
    expect(stripHtmlToResumeText("<p>  A   B  \r\n\r\n\r\n\r\n  C  </p>")).toBe("A B\n\n C");
    expect(stripHtmlToResumeText("A\n\n\n\n\nB")).toBe("A\n\nB");
    expect(stripHtmlToResumeText("  A \t B  ")).toBe("A B");
  });
});
