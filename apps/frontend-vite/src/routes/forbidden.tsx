/**
 * @file forbidden.tsx — [SA-SIMRS-0026 / FASE A] halaman akses ditolak.
 * @path apps/frontend-vite/src/routes/forbidden.tsx
 * @description Copy generik: TIDAK menampilkan email, role, UUID, atau tenant.
 */
import { Link } from "@/lib/navigation";

import { PageHeader } from "@/components/shared/page";
import { Button } from "@/components/ui/button";

export default function ForbiddenPage() {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 p-6 text-center">
      <PageHeader
        description="Akun Anda tidak memiliki izin untuk membuka halaman ini. Hubungi administrator bila membutuhkan akses."
        title="403 — Akses ditolak"
      />
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Button asChild>
          <Link href="/dashboard">Kembali ke Dashboard</Link>
        </Button>
        <Button asChild variant="outline">
          <Link href="/login">Masuk dengan akun lain</Link>
        </Button>
      </div>
    </main>
  );
}
