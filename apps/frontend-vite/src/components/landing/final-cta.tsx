/**
 * @file final-cta.tsx
 * @path apps/frontend/src/components/landing/final-cta.tsx
 * @description Ajakan akhir menuju /login (alur SSO yang sudah ada).
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { ArrowRight } from "lucide-react";
import { Link } from "@/lib/navigation";

export function FinalCta() {
  return (
    <section className="lp-cta" aria-label="Masuk ke Nathara SIMRS">
      <div className="lp-container">
        <div className="lp-cta__panel">
          <div aria-hidden="true" className="lp-cta__ring lp-cta__ring--one" />
          <div aria-hidden="true" className="lp-cta__ring lp-cta__ring--two" />
          <span className="lp-cta__eyebrow">Siap digunakan tim rumah sakit</span>
          <h2>Bangun Pelayanan Rumah Sakit yang Lebih Terintegrasi.</h2>
          <p>
            Satu ekosistem untuk mengelola operasional dan pelayanan klinis dengan alur kerja yang
            saling terhubung.
          </p>
          <Link className="lp-btn lp-btn--white lp-btn--lg" href="/login">
            Masuk ke Nathara SIMRS
            <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
