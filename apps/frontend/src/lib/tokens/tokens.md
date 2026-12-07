# Design Tokens — Nathara SIMRS (FASE 2)

> Sumber tunggal: `apps/frontend/src/app/globals.css`.
> Arsitektur: Tailwind 4 CSS-first — token hidup di CSS custom properties, `tailwind.config.ts` tetap kosong.
> Prinsip SSOT `plan/sa_simrs_0008_audit_ui.md`: adaptasi token existing, **JANGAN** rewrite arsitektur/shell/routing/SSO.

## 1. Palet

Palet `light` = palet medical teal existing di `globals.css :root` — **nilainya tidak diubah**
(`--primary: 199 89% 42%`, `--ring: 197 93% 45%`, `--radius: 0.75rem`).
`dark` = turunan konsisten dari palet itu (teal lebih terang, permukaan navy gelap), dioverride penuh di `.dark`.
Kecuali palet border hex persis dari SSOT Visual Refinement 2026-12-07 (§1.1),
tidak ada palet baru/hardcode warna baru.

| Grup | Token | Utility Tailwind | Catatan |
|------|-------|------------------|---------|
| Core | `--background --foreground --muted --muted-foreground --border --input --ring --primary --primary-foreground --secondary --secondary-foreground --destructive --destructive-foreground --accent --accent-foreground --card --card-foreground --popover --popover-foreground` | `bg-primary`, `text-muted-foreground`, … | existing, KEEP |
| Status | `--success --success-foreground --warning --warning-foreground --info --info-foreground` | `bg-success`, `text-warning`, … | baru, menggantikan `text-emerald-700`/`text-amber-700` hardcode di badge |
| Chart | `--chart-1 … --chart-5` | `bg-chart-1`, … | baru, warna grafik/kpi |
| Surface glow | `--surface-glow-1/2 + alpha` | — | dipakai `body` menggantikan radial-gradient hardcode |

### 1.1 Palet border — SSOT Visual Refinement 2026-12-07 (hex persis)

Border keras dihapus di sumber shared; yang tersisa memakai palet ini saja. Utamakan
**surface-contrast** (`bg-card`/`bg-muted`) di atas garis. Dark memakai perbedaan surface,
bukan shadow tebal.

| Token | Light | Dark | Utility | Pakai |
|-------|-------|------|---------|-------|
| `--border-subtle` | `#F0F3F7` | `#202D40` | `border-border-subtle` | divider header/footer, skeleton |
| `--border-soft` | `#EEF1F5` | `#1E293B` | `border-border-soft` | grid grafik, pemisah daftar |
| `--border` | `#E8EDF3` | `#273449` | `border-border` | border struktural default |
| `--border-strong` | `#DCE3EB` | `#334155` | `border-border-strong` | kontrol form (alias `--input`) |
| `--border-hover` | `#CBD5E1` | `#475569` | `border-border-hover` | hover kontrol |

Kontrol fokus **tetap** memakai `--ring` (teal primer) via `focus-visible:ring-2
focus-visible:ring-ring` — aksesibilitas tidak dikorbankan.

## 2. Token non-warna

| Grup | Token | Pemakaian |
|------|-------|-----------|
| Tipografi | `--font-family-sans`, `--font-size-xs…3xl`, `--line-height-*`, `--letter-spacing-*`, `--font-weight-*` | Font Manrope tetap dimuat via class `next/font` di `layout.tsx` (loader **JANGAN** diubah — opsi `variable` memecah build di runtime ini); token dipakai untuk skala & dokumentasi |
| Spacing | `--space-1…12`, `--space-page-x/y`, `--space-section`, `--space-card` | skala 0.25rem; pakai utility Tailwind untuk layout sehari-hari, token semantic untuk layout shell |
| Radius | `--radius-card-token` (14px), `--radius-control-token` (8px), `--radius-badge-token` | `rounded-card`, `rounded-control` (via `@theme inline`) |
| Shadow | `--elevation-card`, `--elevation-popover` | `shadow-card`, `shadow-popover` — lembut di light, `none` untuk kartu dark |
| Border | `--border`, `--border-subtle`, `--border-soft`, `--border-strong`, `--border-hover`, `--input` | palet hex persis §1.1; `--border-width*` tetap untuk kontrol |
| Z-index | `--z-base/sidebar/sticky/bottom-nav/dropdown/modal/toast` | selaras shell existing: sidebar 10, header 20, bottom-nav 30, popover 50 |
| Transisi | `--duration-fast/base/slow`, `--transition-ease-standard` | `ease-standard` via `@theme inline` |
| Breakpoint | `--breakpoint-sm/md/lg/xl/2xl` di `@theme` | literal WAJIB (CSS `var()` tidak berlaku di media query); nilai sama dengan default Tailwind |

## 3. Kontrak tema 3 mode

- `light` / `dark` / `system` — diatur di `app/providers.tsx` (`ThemeProvider` next-themes).
- `defaultTheme="system"`, `enableSystem`, `attribute="class"`, `enableColorScheme`, `storageKey="theme"`.
- **Persist**: next-themes menyimpan pilihan ke `localStorage` (`theme`).
- **No-flash**: next-themes menyuntik inline script sebelum paint + `suppressHydrationWarning` di `<html>`.
- **Deteksi OS**: `systemTheme` dari `useTheme()`; `system` mengikuti `prefers-color-scheme`.
- **Toggle**: `components/theme-toggle.tsx`, dipasang di header `DashboardShell` dan `(app)/layout`.
- Refresh/re-login tidak mengubah preferensi tema (disimpan lokal, bukan sesi/token).

## 4. Aturan pakai (adaptasi, bukan rewrite)

1. Pakai token, **jangan** `bg-white/90`, `bg-gray-200`, `text-emerald-700`, dll. di komponen baru.
1a. Borderless enterprise: kartu = `rounded-card bg-card shadow-card` (tanpa `border`);
   tabel = tanpa outline sel, header `bg-muted/40`, hover baris halus; input = `border-input`
   + `hover:border-border-hover` + focus ring primer; badge = surface tanpa border.
   Divider memakai `border-border-subtle`/`border-border-soft`, bukan `--border` default.
2. Primitive baru: `ui/dialog.tsx`, `ui/alert-dialog.tsx`, `ui/pagination.tsx`.
   Yang sudah KEEP dan **jangan diduplikat**: avatar, badge, breadcrumb, button, card, collapsible,
   dropdown-menu, form, input, label, select, separator, sheet, sidebar, skeleton, table, textarea,
   tooltip, state-block.
3. Ikuti pola existing: `PageHeader` untuk judul halaman, `LoadingBlock/ErrorBlock/EmptyBlock`
   untuk state, `getApiErrorMessage` dari `lib/simrs-api.ts` untuk pesan error (bahasa Indonesia).
4. NOL perubahan BE/API/SSO/routing/permission. NOL secret. NOL mock.

## 5. Fase 3 — app shell

- Sidebar: 4 grup tetap (`Operasional`, `Master Data`, `Penunjang Medis`, `Administrasi`).
  Data grup ada di `lib/shell/navigation.ts`; render di `components/shell/sidebar-nav.tsx`.
- Warna sidebar F3: light = putih (`--sidebar: hsl(0 0% 100%)`) + aksen teal;
  dark = navy (`--sidebar: hsl(213 45% 9%)`). Palet teal existing tidak diganti.
- Collapse/expand desktop + drawer mobile memakai primitive `ui/sidebar.tsx` apa adanya.
  Preferensi buka/tutup tersimpan di cookie `sidebar_state` (sudah ditulis primitive) dan
  dibaca sekali saat mount via `lib/shell/sidebar-preference.ts`.
- Header (`components/shell/app-header.tsx`): breadcrumb + konteks unit/RS + `ThemeToggle`
  existing + menu user (Avatar inisial, nama, role, Keluar). Tidak merender UUID/token/email.
- NOL route baru, NOL perubahan role-gating, NOL dependency baru.
