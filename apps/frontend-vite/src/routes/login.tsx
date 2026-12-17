/**
 * @file login.tsx — SATU halaman /login Nathara SIMRS (keputusan human D3).
 * @path apps/frontend-vite/src/routes/login.tsx
 * @description Form internal SIMRS sebagai DEFAULT + separator + tombol sekunder
 *   "Masuk dengan SSO" (PKCE existing, khusus admin SIMRS). MFA DEFERRED (D5),
 *   lupa password F6 belum ada → tombol disabled dengan catatan. NOL token di
 *   localStorage/sessionStorage; NOL input kredensial di jalur SSO.
 * @see plan/sa_simrs_0019_internal_auth.md §2.1 · plan/sa_simrs_0020_f1_contract.md §0 D3/§7
 */
import { useEffect, useState, type FormEvent } from "react";

import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SsoLoginButton } from "@/components/sso-login-button";
import { useRouter, useSearchParams } from "@/lib/navigation";
import { establishInternalSession } from "@/lib/auth-session";
import { invalidateSession } from "@/lib/api";
import {
  formatRetrySeconds,
  isCooldownCode,
  type InternalLoginError
} from "@/lib/internal-auth-errors";
import { internalLogin } from "@/lib/internal-auth-api";
import { errorCopy, safeNext, SSO_THROTTLE_COOLDOWN_S } from "@/lib/sso/pkce";

export default function LoginPage() {
  const search = useSearchParams();
  const router = useRouter();
  const ssoError = search.get("error") ?? "";
  const ssoMessage = errorCopy(ssoError);
  // `next` dari guard/interceptor ikut ke initiate → callback kembali ke sini.
  const next = search.get("next") ?? "";
  const destination = safeNext(next);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [inlineError, setInlineError] = useState<InternalLoginError | null>(null);
  const [cooldown, setCooldown] = useState(0);

  // Countdown murni UX (sama dengan SSO): habis = tombol aktif, TANPA auto-retry.
  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  async function handleInternalSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || cooldown > 0) return;
    setPending(true);
    setInlineError(null);

    const result = await internalLogin(email, password);
    if (!result.ok) {
      setInlineError(result.error);
      setPending(false);
      if (isCooldownCode(result.error.code) && result.error.retryAfterSeconds) {
        setCooldown(result.error.retryAfterSeconds);
      }
      return;
    }

    // Tukar pintu: invalidasi cache SSO + internal, tandai pintu internal aktif.
    invalidateSession();
    establishInternalSession();
    // SA-0022 F3: setelah login internal sukses, hapus `error`/`next` bawaan
    // redirect lama supaya banner `session-invalid` tidak tertinggal di URL /
    // state router. `search: {}` menggantikan (bukan menggabung) query lama.
    router.replace(destination, {});
  }

  const blocked = pending || cooldown > 0;
  const retryLabel = formatRetrySeconds(cooldown || inlineError?.retryAfterSeconds || null);

  return (
    <div className="flex min-h-svh flex-col items-center justify-center bg-muted px-6 py-8">
      <Card className="w-full max-w-md">
        <CardContent className="space-y-5 p-6">
          <div className="space-y-1">
            <p className="text-xl font-semibold">Nathara SIMRS</p>
            <p className="text-sm text-muted-foreground">Masuk dengan akun internal SIMRS.</p>
          </div>

          {ssoMessage ? (
            <p className="rounded-control bg-warning/10 p-3 text-sm text-warning" role="alert">
              {ssoMessage}
            </p>
          ) : null}

          <form className="space-y-4" onSubmit={handleInternalSubmit} noValidate>
            <div className="space-y-2">
              <Label htmlFor="internal-email">Email</Label>
              <Input
                id="internal-email"
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                disabled={blocked}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="internal-password">Password</Label>
              <Input
                id="internal-password"
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                disabled={blocked}
                required
              />
            </div>

            {inlineError ? (
              <p className="rounded-control bg-destructive/10 p-3 text-sm text-destructive" role="alert">
                {inlineError.message}
                {retryLabel ? ` Sisa tunggu: ${retryLabel}.` : ""}
              </p>
            ) : null}

            <button type="submit" className={buttonVariants({ className: "w-full" })} disabled={blocked}>
              {cooldown > 0 ? `Coba lagi dalam ${cooldown} detik` : pending ? "Memproses…" : "Masuk"}
            </button>
          </form>

          <div className="flex items-center gap-3 text-xs text-muted-foreground" aria-hidden="true">
            <span className="h-px flex-1 bg-border" />
            <span>atau</span>
            <span className="h-px flex-1 bg-border" />
          </div>

          <div className="space-y-2">
            <SsoLoginButton
              next={destination}
              label="Masuk dengan SSO"
              variant="secondary"
              cooldownSeconds={ssoError === "too-many-attempts" ? SSO_THROTTLE_COOLDOWN_S : 0}
            />
            <p className="text-xs text-muted-foreground">Khusus admin SIMRS.</p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <button
              type="button"
              disabled
              title="Pemulihan password belum tersedia — hubungi admin SIMRS"
              className="cursor-not-allowed underline-offset-4 opacity-60"
              aria-disabled="true"
            >
              Lupa password? <span className="ml-1">(belum tersedia — hubungi admin SIMRS)</span>
            </button>
          </div>

          <p className="text-xs text-muted-foreground">
            Akun internal dikelola admin SIMRS. SSO khusus admin SIMRS dan tidak meminta kredensial di halaman ini.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
