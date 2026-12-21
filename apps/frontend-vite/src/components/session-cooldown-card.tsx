/**
 * @file session-cooldown-card.tsx
 * @path apps/frontend-vite/src/components/session-cooldown-card.tsx
 * @description SA-SIMRS-0015: kartu cooldown untuk 429 dari GET /v1/auth/me.
 *   Memakai pola `too-many-attempts` yang sudah ada (konstanta 60 dtk + tombol
 *   countdown, TANPA auto-retry). 429 = kuota throttle, BUKAN sesi invalid:
 *   TIDAK redirect /login?error=session-invalid, TIDAK initiate SSO ulang.
 */
import { useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { invalidateSession } from "@/lib/api";
import { useRouter } from "@/lib/navigation";
import { SSO_THROTTLE_COOLDOWN_S } from "@/lib/sso/pkce";

export function SessionCooldownCard({ retryAfterMs }: { retryAfterMs?: number } = {}) {
  const router = useRouter();
  // SA-0025: pakai Retry-After dari backend bila ada; fallback konstanta 60 dtk.
  const initialSeconds =
    typeof retryAfterMs === "number" && retryAfterMs > 0
      ? Math.ceil(retryAfterMs / 1000)
      : SSO_THROTTLE_COOLDOWN_S;
  const [remaining, setRemaining] = useState(initialSeconds);

  // Countdown murni UX — identik dengan SsoLoginButton: habis waktu = tombol
  // aktif KEMBALI, tanpa aksi otomatis (JANGAN refresh/klik berulang).
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);

  const blocked = remaining > 0;

  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-muted px-6 py-8">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <p className="text-sm font-medium text-muted-foreground">Nathara SIMRS</p>
          <CardTitle>Terlalu banyak permintaan</CardTitle>
          <CardDescription>
            Permintaan ke server dibatasi. Tunggu ±{initialSeconds} detik lalu muat ulang halaman
            sekali. Jangan refresh/klik berulang.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="rounded-control bg-warning/10 p-3 text-sm text-warning" role="alert">
            {blocked ? `Tunggu ${remaining} detik sebelum mencoba lagi.` : "Anda dapat mencoba lagi sekarang."}
          </p>
          <button
            type="button"
            className={buttonVariants({ className: "w-full" })}
            disabled={blocked}
            aria-disabled={blocked}
            onClick={() => {
              if (blocked) return;
              // 429 BUKAN sesi invalid: reset cache sesi lalu jalankan ulang
              // beforeLoad → ensureSession. TIDAK redirect /login, TIDAK SSO.
              invalidateSession();
              router.refresh();
            }}
          >
            {blocked ? `Coba lagi dalam ${remaining} detik` : "Muat ulang dashboard"}
          </button>
          <p className="text-xs text-muted-foreground">
            Sesi Anda tidak otomatis keluar dan tidak ada login ulang otomatis.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
