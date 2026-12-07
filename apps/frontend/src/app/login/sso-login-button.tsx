"use client";

/**
 * @file sso-login-button.tsx
 * @path apps/frontend/src/app/login/sso-login-button.tsx
 * @description Tombol initiate SSO yang DINONAKTIFKAN saat navigasi berjalan —
 * SA-SIMRS-0009 §4 M3(iii): cegah double-initiate (dua state/verifier) yang
 * membuat callback pertama mismatch dan user mengira "Lanjutkan" mental lagi.
 * TANPA form/kredensial lokal; tombol hanya mengarah ke BFF `/api/auth/login`.
 */

import { useEffect, useState } from "react";

import { buttonVariants } from "@/components/ui/button";

export function SsoLoginButton({ href }: { href: string }) {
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
        window.location.assign(href);
      }}
    >
      {pending ? "Mengarahkan ke SSO Nathara…" : "Masuk via SSO Nathara"}
    </button>
  );
}
