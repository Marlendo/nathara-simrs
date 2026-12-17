/**
 * @file sso-login-button.tsx
 * @path apps/frontend-vite/src/components/sso-login-button.tsx
 * @description Tombol initiate SSO — sama persis dengan FE lama (teks/kelas/disabled),
 *   beda: kini menjalankan PKCE WebCrypto client-side (tanpa BFF /api/auth/login).
 *   SA-SIMRS-0014: 429 → cooldown 60 dtk; countdown HANYA menghitung, TIDAK auto-retry.
 */
import { useEffect, useState } from "react";

import { buttonVariants, type ButtonProps } from "@/components/ui/button";
import { initiateSso } from "@/lib/sso/pkce";

export function SsoLoginButton({
  next,
  cooldownSeconds = 0,
  label = "Masuk via SSO Nathara",
  variant = "default"
}: {
  next: string;
  cooldownSeconds?: number;
  /** F3: halaman login memakai "Masuk dengan SSO" (default lama dipertahankan). */
  label?: string;
  variant?: ButtonProps["variant"];
}) {
  const [pending, setPending] = useState(false);
  const [remaining, setRemaining] = useState(Math.max(0, Math.floor(cooldownSeconds)));

  useEffect(() => {
    setRemaining(Math.max(0, Math.floor(cooldownSeconds)));
  }, [cooldownSeconds]);

  // Countdown murni UX: habis waktu = tombol aktif KEMBALI, tanpa initiate otomatis.
  useEffect(() => {
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => setRemaining((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [remaining]);

  // Navigation gagal/diblokir → tombol hidup lagi, user tidak terjebak disabled.
  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setPending(false), 15_000);
    return () => window.clearTimeout(timer);
  }, [pending]);

  const blocked = pending || remaining > 0;
  const buttonLabel = pending
    ? "Mengarahkan ke SSO Nathara…"
    : remaining > 0
      ? `Coba lagi dalam ${remaining} detik`
      : label;

  return (
    <button
      type="button"
      className={buttonVariants({ variant, className: "w-full" })}
      disabled={blocked}
      aria-disabled={blocked}
      onClick={() => {
        if (blocked) return;
        setPending(true);
        void initiateSso(next).catch(() => setPending(false));
      }}
    >
      {buttonLabel}
    </button>
  );
}
