/**
 * @file callback.tsx — /auth/callback SEBAGAI CLIENT ROUTE (bukan route handler).
 * @path apps/frontend-vite/src/routes/callback.tsx
 * @description SA-SIMRS-0010 §6.3: baca ?code&state → cocok state sessionStorage →
 *   POST same-origin /v1/auth/sso/exchange → hapus state/verifier di finally →
 *   history.replaceState buang query → navigate ke safeNext. NOL token di log.
 */
import { useEffect } from "react";
import { useNavigate } from "@tanstack/react-router";

import { useSearchParams } from "@/lib/navigation";
import { handleSsoCallback } from "@/lib/sso/pkce";

export default function CallbackPage() {
  const navigate = useNavigate();
  const search = useSearchParams();

  useEffect(() => {
    let active = true;
    // Tangkap params sekali saat mount; replaceState berikutnya tidak memicu ulang.
    const params = {
      code: search.get("code"),
      state: search.get("state"),
      error: search.get("error"),
      next: search.get("next")
    };
    void handleSsoCallback(params).then((result) => {
      if (!active) return;
      if (result.ok) {
        navigate({ to: result.next as never, replace: true });
      } else {
        // SA-SIMRS-0014: teruskan `next` aktual hasil safeNext (bukan string kosong).
        // TANPA auto-retry: user memutuskan sendiri kapan initiate baru setelah cooldown.
        navigate({ to: "/login", search: { error: result.error, next: result.next }, replace: true });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-muted px-6 py-8">
      <p className="text-sm text-muted-foreground">Memproses login SSO Nathara…</p>
    </div>
  );
}
