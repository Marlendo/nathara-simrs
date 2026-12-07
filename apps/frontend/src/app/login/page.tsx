/**
 * @file page.tsx — SATU pintu login SSO Nathara SIMRS (NOL input kredensial).
 * @path apps/frontend/src/app/login/page.tsx
 * @description §5.1: tombol mengarah ke `/api/auth/login` (BFF initiate PKCE S256),
 *   BUKAN `<a>` polos ke halaman login IdP. Kredensial HANYA di sso.nathara.ac.id.
 *   Login lokal/passport/bcrypt/MFA/demo/signup/portal pasien NON-AKTIF permanen.
 *   AUD DICABUT TOTAL (human FINAL 2026-12-07): role admin + scope SIMRS exact.
 *   SA-SIMRS-0009 §4 M3: `?next` dipertahankan, pesan sesi habis/invalid jujur,
 *   tautan/login-state yang kedaluwarsa memandu initiate BARU (bukan retry code).
 */
import { SsoLoginButton } from "./sso-login-button";

import { Card, CardContent } from "@/components/ui/card";
import { safeNext } from "@/lib/sso/flow";

const ERROR_COPY: Record<string, string> = {
  "sso-not-configured": "SSO belum dikonfigurasi di server — hubungi admin. (sso-not-configured)",
  "sso-state": "Tautan login sudah tidak berlaku (>30 menit di layar SSO) — klik Masuk via SSO sekali lagi untuk memulai yang baru. (sso-state)",
  "session-expired": "Sesi 12 jam sudah habis — masuk ulang via SSO. Pekerjaan Anda tidak hilang; Anda akan kembali ke halaman semula.",
  "session-invalid": "Sesi tidak ditemukan/tidak valid (cookie hilang/rusak atau secret dirotasi) — masuk ulang via SSO sekali saja.",
  "sso-failed": "Verifikasi SSO gagal — ulangi atau hubungi admin. (sso-failed)",
  forbidden: "Akses ditolak (403) — akun wajib role admin + scope SIMRS exact. Hubungi admin.",
  "sso-cancelled": "Login SSO dibatalkan — silakan coba lagi."
};

export default async function LoginPage({
  searchParams
}: {
  searchParams?: Promise<{ error?: string; next?: string }>;
}) {
  const resolved = await searchParams;
  const error = resolved?.error ?? "";
  const message = ERROR_COPY[error] ?? (error ? `SSO gagal (${error}) — ulangi atau hubungi admin.` : "");
  // `next` dari middleware/interceptor ikut ke initiate → callback kembali ke sini.
  const next = safeNext(resolved?.next ?? null);
  const loginHref = `/api/auth/login?next=${encodeURIComponent(next)}`;

  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-muted px-6 py-8">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-5 p-6">
          <div className="space-y-1">
            <p className="text-xl font-semibold">Nathara SIMRS</p>
            <p className="text-sm text-muted-foreground">Masuk via SSO Supabase Production (satu-satunya jalan masuk).</p>
          </div>
          {message ? (
            <p className="rounded-control bg-warning/10 p-3 text-sm text-warning" role="alert">
              {message}
            </p>
          ) : null}
          <SsoLoginButton href={loginHref} />
          <p className="text-xs text-muted-foreground">
            Anda akan diarahkan ke halaman login SSO terpusat, lalu diminta melanjutkan ke SIMRS.
            Kredensial tidak pernah diminta di halaman ini.
          </p>
          <p className="text-xs text-muted-foreground">Akun harus memiliki role admin + scope SIMRS (exact-match). Selain itu 403 — hubungi admin.</p>
        </CardContent>
      </Card>
    </div>
  );
}
