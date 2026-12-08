/**
 * @file capabilities.tsx
 * @path apps/frontend/src/components/landing/capabilities.tsx
 * @description Baris kapabilitas utama — tanpa angka operasional rekaan.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { LANDING_CAPABILITIES } from "./content";

export function Capabilities() {
  return (
    <section aria-label="Kapabilitas sistem" className="lp-cap" id="keunggulan">
      <div className="lp-container">
        <div className="lp-cap__grid">
          {LANDING_CAPABILITIES.map((item) => {
            const Icon = item.icon;
            return (
              <div className="lp-cap__item" key={item.title}>
                <div className="lp-cap__top">
                  <span className="lp-cap__number" aria-hidden="true">
                    {item.number}
                  </span>
                  <span className="lp-cap__icon">
                    <Icon aria-hidden="true" />
                  </span>
                </div>
                <h2>{item.title}</h2>
                <p>{item.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
