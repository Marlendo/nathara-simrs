/**
 * @file landing-footer.tsx
 * @path apps/frontend/src/components/landing/landing-footer.tsx
 * @description Footer enterprise minimal untuk landing Nathara SIMRS.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Link } from "@/lib/navigation";

import { BrandMark } from "./brand-mark";
import { LANDING_NAV } from "./content";

export function LandingFooter() {
  return (
    <footer className="lp-footer">
      <div className="lp-container">
        <div className="lp-footer__grid">
          <div className="lp-footer__about">
            <BrandMark />
            <p>
              Sistem Informasi Manajemen Rumah Sakit yang menyatukan operasional, pelayanan klinis,
              dan tata kelola data dalam satu ekosistem.
            </p>
          </div>

          <div className="lp-footer__col">
            <h3>Sistem</h3>
            {LANDING_NAV.map((item) => (
              <a href={item.href} key={item.href}>
                {item.label}
              </a>
            ))}
          </div>

          <div className="lp-footer__col">
            <h3>Modul</h3>
            <a href="#fitur">Front Office</a>
            <a href="#fitur">Layanan Medis</a>
            <a href="#modul">Penunjang</a>
            <a href="#fitur">Administrasi</a>
          </div>

          <div className="lp-footer__col">
            <h3>Akses</h3>
            <Link href="/login">Masuk dengan SSO</Link>
            <a href="#keunggulan">Keunggulan Sistem</a>
            <a href="#tentang-sistem">Keamanan</a>
          </div>
        </div>

        <div className="lp-footer__bottom">
          <span>© {new Date().getFullYear()} Nathara SIMRS. Seluruh hak dilindungi.</span>
          <span>Sistem Informasi Manajemen Rumah Sakit</span>
        </div>
      </div>
    </footer>
  );
}
