/**
 * @file legacy-hospital-admin.tsx — [SA-SIMRS-0026 / FASE A] tombstone.
 * @path apps/frontend-vite/src/routes/legacy-hospital-admin.tsx
 * @description Satu-satunya sisa `/hospital-admin` di router: SELALU
 *   `throw redirect()` di `beforeLoad`. TIDAK mengimpor layout RS lama maupun
 *   halaman lama mana pun — komponen di bawah tidak pernah di-render.
 */
import { redirect } from "@tanstack/react-router";

import { SessionHttpError } from "@/lib/api";
import { ensureActiveSession } from "@/lib/auth-session";
import {
  mapLegacyHospitalAdminPath,
  resolveLegacyDecision
} from "@/lib/nav/legacy-redirects";

type LegacyLocation = { pathname: string; searchStr: string };

export async function legacyHospitalAdminBeforeLoad(location: LegacyLocation): Promise<never> {
  const splat = location.pathname.replace(/^\/hospital-admin\/?/, "");
  const search = location.searchStr.replace(/^\?/, "");
  const target = mapLegacyHospitalAdminPath(splat);

  let me: Awaited<ReturnType<typeof ensureActiveSession>> = null;
  try {
    me = await ensureActiveSession();
  } catch (error) {
    if (error instanceof SessionHttpError) {
      if (error.status === 403) throw redirect({ to: "/403" });
      if (error.status === 503) throw redirect({ to: "/maintenance" });
      // 429 = kuota throttle: lempar ke error boundary (kartu cooldown).
      if (error.status === 429) throw error;
    }
    throw error;
  }

  const decision = resolveLegacyDecision(target, me, search);
  switch (decision.action) {
    case "system-admin":
      throw redirect({ to: "/system-admin" });
    case "login":
      throw redirect({
        to: "/login",
        search: { next: decision.next, error: "session-invalid" }
      });
    case "deny-403":
      throw redirect({ to: "/403" });
    case "redirect":
      // Target berasal dari peta statis tervalidasi (safeNext dipanggil ulang di
      // resolveLegacyDecision). `search: true` mempertahankan query string asli.
      throw redirect({ to: decision.to as never, search: true });
  }
}

/** Placeholder — tidak pernah dirender karena beforeLoad selalu melempar. */
export default function LegacyHospitalAdminRoute() {
  return null;
}
