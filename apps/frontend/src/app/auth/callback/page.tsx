/**
 * @file page.tsx — /auth/callback SSO (interim Opsi 1 SA0002 §8: fail-closed jujur anti-loop).
 * Handoff sentral (G1–G5) BELUM hijau → tanpa token/konfigurasi TAMPILKAN error jelas
 * (`?error=sso-not-configured` → tautan ke /login), BUKAN `router.replace` buta yang loop.
 * NOL PKCE/implicit baru, NOL allowlist baru. Token di hash (legacy) tetap diteruskan
 * ke flow lama BUKAN di sini — halaman ini tidak membangun sesi sendiri.
 * TODO VERIFIKASI_PM_PROD: URL callback allowlist di Supabase prod.
 */
"use client";
import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";

function SsoCallbackInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [msg, setMsg] = useState("Memverifikasi sesi SSO…");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    (async () => {
      try {
        const err = searchParams.get("error");
        if (err) {
          setMsg(
            err === "sso-not-configured"
              ? "Login via SSO sentral segera hadir — hubungi admin. (sso-not-configured)"
              : `SSO gagal (${err}) — kembali ke halaman login.`
          );
          setFailed(true);
          return;
        }
        const hash = window.location.hash;
        const m = hash.match(/access_token=([^&]+)/);
        const token = m?.[1];
        if (!token) {
          // JANGAN router.replace buta ke /login (loop) — tampilkan error + tautan eksplisit.
          setMsg("Login via SSO sentral segera hadir — hubungi admin. (sso-not-configured)");
          setFailed(true);
          return;
        }
        await api.post("/auth/sso/login", {}, { headers: { Authorization: `Bearer ${decodeURIComponent(token)}` } });
        const next = new URLSearchParams(window.location.search).get("next") || "/dashboard";
        router.replace(next);
      } catch {
        setMsg("SSO ditolak (403) — hubungi admin");
        setFailed(true);
      }
    })();
  }, [router, searchParams]);

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-6">
      <p className="text-sm">{msg}</p>
      {failed ? (
        <Link className="text-sm underline" href="/login?error=sso-not-configured">
          Kembali ke halaman login
        </Link>
      ) : null}
    </div>
  );
}

export default function SsoCallbackPage() {
  return (
    <Suspense fallback={<div className="flex min-h-svh items-center justify-center p-6"><p className="text-sm">Memverifikasi sesi SSO…</p></div>}>
      <SsoCallbackInner />
    </Suspense>
  );
}
