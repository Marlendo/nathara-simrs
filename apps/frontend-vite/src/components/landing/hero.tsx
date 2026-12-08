/**
 * @file hero.tsx
 * @path apps/frontend/src/components/landing/hero.tsx
 * @description Hero landing Nathara SIMRS: narasi operasional + pratinjau dasbor.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { ArrowDown, ArrowRight, Check } from "lucide-react";
import { Link } from "@/lib/navigation";

import { DashboardPreview } from "./dashboard-preview";

const TRUST_POINTS = ["Terintegrasi", "Aman", "Efisien"];

export function Hero() {
  return (
    <section className="lp-hero" id="beranda">
      <div aria-hidden="true" className="lp-hero__aura" />
      <div className="lp-container lp-hero__grid">
        <div className="lp-hero__copy">
          <span className="lp-eyebrow">
            <i aria-hidden="true" />
            INTEGRATED HOSPITAL MANAGEMENT SYSTEM
          </span>
          <h1>
            Transformasi Digital Rumah Sakit dalam <span>Satu Ekosistem Terintegrasi.</span>
          </h1>
          <p className="lp-hero__lead">
            Kelola pendaftaran, antrean, pelayanan klinis, laboratorium, radiologi, farmasi, hingga
            billing dari satu sistem yang terhubung. Data operasional tersedia di satu tempat agar
            tim rumah sakit dapat bekerja lebih cepat dan terkoordinasi.
          </p>
          <div className="lp-hero__actions">
            <Link className="lp-btn lp-btn--primary lp-btn--lg" href="/login">
              Masuk ke Sistem
              <ArrowRight aria-hidden="true" />
            </Link>
            <a className="lp-btn lp-btn--ghost lp-btn--lg" href="#fitur">
              Jelajahi Fitur
              <ArrowDown aria-hidden="true" />
            </a>
          </div>
          <div className="lp-hero__trust" aria-label="Terintegrasi, aman, efisien">
            {TRUST_POINTS.map((point, index) => (
              <span key={point}>
                <Check aria-hidden="true" />
                {point}
                {index < TRUST_POINTS.length - 1 ? <i aria-hidden="true" /> : null}
              </span>
            ))}
          </div>
        </div>

        <div className="lp-hero__visual">
          <DashboardPreview />
        </div>
      </div>
    </section>
  );
}
