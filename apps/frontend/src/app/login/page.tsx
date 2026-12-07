/**
 * @file page.tsx — SATU pintu SSO (link murni ke IdP, tanpa UI kredensial kedua).
 * Login password lokal DIMATIKAN. Portal pasien/signup NON-AKTIF -> /login.
 * Sentral-direct PKCE (sa_0003) BELUM dibangun → tombol = <a> biasa ke
 * https://sso.nathara.ac.id/login, TANPA tebak token / PKCE sementara / allowlist baru.
 * Copy jujur: callback SIMRS belum tersambung, klik belum membuat sesi otomatis.
 * TODO VERIFIKASI_PM_PROD: callback allowlist + iss dari PM Production (aud DICABUT TOTAL 2026-12-07).
 */
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

export default async function LoginPage({
  searchParams
}: {
  searchParams?: Promise<{ error?: string }>;
}) {
  const resolved = await searchParams;
  const ssoNotConfigured = resolved?.error === "sso-not-configured";
  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-muted px-6 py-8">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-5 p-6">
          <div className="space-y-1">
            <p className="text-xl font-semibold">Nathara SIMRS</p>
            <p className="text-sm text-muted-foreground">Masuk via SSO Supabase Production (satu-satunya jalan masuk).</p>
          </div>
          {ssoNotConfigured ? (
            <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
              Callback SSO ke SIMRS belum terhubung — sesi belum dibuat otomatis. (sso-not-configured)
            </p>
          ) : null}
          <a className={buttonVariants({ className: "w-full" })} href="https://sso.nathara.ac.id/login">
            Masuk via SSO Nathara
          </a>
          <p className="text-xs text-muted-foreground">
            Tombol di atas hanya membuka halaman login SSO terpusat. Alur balik (callback) ke SIMRS
            belum tersambung — tidak ada klaim bahwa login sudah berjalan otomatis.
          </p>
          <p className="text-xs text-muted-foreground">Akun harus memiliki role admin + scope SIMRS (exact-match). Selain itu 403 — hubungi admin.</p>
        </CardContent>
      </Card>
    </div>
  );
}
