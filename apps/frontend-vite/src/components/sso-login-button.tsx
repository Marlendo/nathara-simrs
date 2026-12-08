/**
 * @file sso-login-button.tsx
 * @path apps/frontend-vite/src/components/sso-login-button.tsx
 * @description Tombol initiate SSO — sama persis dengan FE lama (teks/kelas/disabled),
 *   beda: kini menjalankan PKCE WebCrypto client-side (tanpa BFF /api/auth/login).
 */
import { useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";
import { initiateSso } from "@/lib/sso/pkce";

export function SsoLoginButton({ next }: { next: string }) {
  const [pending, setPending] = useState(false);

  // Navigation gagal/diblokir → tombol hidup lagi, user tidak terjebak disabled.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setPending(false), 15_000);
    return () => window.clearTimeout(timer);
  }, [pending]);

  return (
    <button
      type="button"
      className={buttonVariants({ className: "w-full" })}
      disabled={pending}
      aria-disabled={pending}
      onClick={() => {
        if (pending) return;
        setPending(true);
        void initiateSso(next).catch(() => setPending(false));
      }}
    >
      {pending ? "Mengarahkan ke SSO Nathara…" : "Masuk via SSO Nathara"}
    </button>
  );
}
