/**
 * @file page.tsx — SATU pintu login SSO Nathara SIMRS (NOL input kredensial).
 * @path apps/frontend/src/app/login/page.tsx
 * @description §5.1: tombol mengarah ke `/api/auth/login` (BFF initiate PKCE S256),
 *   BUKAN `<a>` polos ke halaman login IdP. Kredensial HANYA di sso.nathara.ac.id.
 *   Login lokal/passport/bcrypt/MFA/demo/signup/portal pasien NON-AKTIF permanen.
 *   AUD DICABUT TOTAL (human FINAL 2026-12-07): role admin + scope SIMRS exact.
 */
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

const ERROR_COPY: Record<string, string> = {
  "sso-not-configured": "SSO belum dikonfigurasi di server — hubungi admin. (sso-not-configured)",
  "sso-state": "Sesi login tidak cocok atau kedaluwarsa — ulangi dari awal. (sso-state)",
  "sso-failed": "Verifikasi SSO gagal — ulangi atau hubungi admin. (sso-failed)",
  forbidden: "Akses ditolak (403) — akun wajib role admin + scope SIMRS exact. Hubungi admin.",
  "sso-cancelled": "Login SSO dibatalkan — silakan coba lagi."
};

export default async function LoginPage({
  searchParams
}: {
  searchParams?: Promise<{ error?: string }>;
}) {
  const resolved = await searchParams;
  const error = resolved?.error ?? "";
  const message = ERROR_COPY[error] ?? (error ? `SSO gagal (${error}) — ulangi atau hubungi admin.` : "");

  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-muted px-6 py-8">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-5 p-6">
          <div className="space-y-1">
            <p className="text-xl font-semibold">Nathara SIMRS</p>
            <p className="text-sm text-muted-foreground">Masuk via SSO Supabase Production (satu-satunya jalan masuk).</p>
          </div>
          {message ? (
            <p className="rounded-control border border-warning/30 bg-warning/10 p-3 text-sm text-warning" role="alert">
              {message}
            </p>
          ) : null}
          <a className={buttonVariants({ className: "w-full" })} href="/api/auth/login">
            Masuk via SSO Nathara
          </a>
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
