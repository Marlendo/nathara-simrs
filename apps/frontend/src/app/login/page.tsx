/**
 * @file page.tsx — SATU pintu SSO (interim Opsi 1 SA0002 §8: fail-closed jujur anti-loop).
 * Login password lokal DIMATIKAN. Portal pasien/signup NON-AKTIF -> /login.
 * Handoff sentral (G1–G5) BELUM hijau → tombol SSO DINONAKTIKAN jujur
 * ("Login via SSO sentral segera hadir — hubungi admin"), NOL redirect buta,
 * NOL PKCE/implicit baru, NOL allowlist baru.
 * TODO VERIFIKASI_PM_PROD: callback allowlist + iss dari PM Production (aud DICABUT TOTAL 2026-12-07).
 */
import { Button } from "@/components/ui/button";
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
              Login via SSO sentral segera hadir — hubungi admin. (sso-not-configured)
            </p>
          ) : null}
          <Button className="w-full" disabled aria-disabled="true" title="Login via SSO sentral segera hadir">
            Masuk dengan SSO (segera hadir)
          </Button>
          <p className="text-xs text-muted-foreground">Akun harus memiliki role admin + scope SIMRS (exact-match). Selain itu 403 — hubungi admin.</p>
        </CardContent>
      </Card>
    </div>
  );
}
