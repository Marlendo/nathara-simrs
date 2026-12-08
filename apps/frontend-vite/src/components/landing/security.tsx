/**
 * @file security.tsx
 * @path apps/frontend/src/components/landing/security.tsx
 * @description Section keamanan: SSO, RBAC, audit trail, pengguna tersentral. Tanpa klaim sertifikasi.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { LANDING_SECURITY_ITEMS } from "./content";

export function Security() {
  return (
    <section className="lp-security" id="tentang-sistem">
      <div aria-hidden="true" className="lp-security__grid-pattern" />
      <div className="lp-container lp-security__grid">
        <div className="lp-security__copy">
          <span className="lp-section__eyebrow lp-section__eyebrow--light">
            Keamanan &amp; Tata Kelola
          </span>
          <h2>Keamanan Data dan Kontrol Akses di Setiap Lapisan.</h2>
          <p className="lp-security__desc">
            Nathara SIMRS memakai identitas terpusat dan pembatasan akses berbasis peran agar setiap
            pengguna hanya melihat bagian yang menjadi tanggung jawabnya.
          </p>
          <p className="lp-security__note">
            Informasi sistem ini tidak menyatakan sertifikasi atau pengakuan formal tertentu.
          </p>
        </div>

        <ul className="lp-security__list">
          {LANDING_SECURITY_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <li className="lp-security__item" key={item.title}>
                <span className="lp-security__icon">
                  <Icon aria-hidden="true" />
                </span>
                <span>
                  <strong>{item.title}</strong>
                  <small>{item.description}</small>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
