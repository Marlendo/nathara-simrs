/**
 * @file page.tsx
 * @path apps/frontend/src/app/403/page.tsx
 * @description Halaman akses ditolak — design system Nathara SIMRS (FASE 6).
 */

import { Link } from "@/lib/navigation";

import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";

export default function ForbiddenPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 text-center">
      <PageHeader
        description="Akun Anda tidak memiliki akses Nathara SIMRS (bukan admin + SIMRS). Hubungi administrator."
        title="403 — Akses ditolak"
      />
      <Button asChild variant="outline">
        <Link href="/login">Kembali ke masuk SSO</Link>
      </Button>
    </main>
  );
}
