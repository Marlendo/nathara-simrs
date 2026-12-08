/**
 * @file login.tsx — SATU pintu login SSO Nathara SIMRS (NOL input kredensial).
 * @path apps/frontend-vite/src/routes/login.tsx
 * @description Copy-paste 1:1 dari app/login/page.tsx. Beda: async searchParams
 *   → TanStack search hook; tombol initiate PKCE client-side (BFF dihapus).
 *   Login lokal/passport/bcrypt/MFA/demo/signup/portal pasien NON-AKTIF permanen.
 */
import { Card, CardContent } from "@/components/ui/card";
import { SsoLoginButton } from "@/components/sso-login-button";
import { useSearchParams } from "@/lib/navigation";
import { errorCopy, safeNext, SSO_THROTTLE_COOLDOWN_S } from "@/lib/sso/pkce";

export default function LoginPage() {
  const search = useSearchParams();
  const error = search.get("error") ?? "";
  const message = errorCopy(error);
  // `next` dari guard/interceptor ikut ke initiate → callback kembali ke sini.
  const next = safeNext(search.get("next"));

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
          <SsoLoginButton
            next={next}
            cooldownSeconds={error === "too-many-attempts" ? SSO_THROTTLE_COOLDOWN_S : 0}
          />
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
