/**
 * @file features.tsx
 * @path apps/frontend/src/components/landing/features.tsx
 * @description Empat grup modul dengan panel variatif, bukan kartu identik.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { ChevronRight } from "lucide-react";

import { LANDING_FEATURES, type FeatureGroup } from "./content";

function FeatureBody({ group }: { group: FeatureGroup }) {
  switch (group.variant) {
    case "split":
      return (
        <div className="lp-feature__split">
          <div className="lp-feature__pills">
            {group.modules.map((module) => {
              const Icon = module.icon;
              return (
                <span className="lp-pill" key={module.label}>
                  <Icon aria-hidden="true" />
                  {module.label}
                </span>
              );
            })}
          </div>
          <div aria-hidden="true" className="lp-mini-queue">
            <span className="lp-mini-queue__title">Antrean aktif</span>
            <span className="lp-mini-queue__row">
              <i /> <b />
            </span>
            <span className="lp-mini-queue__row">
              <i /> <b />
            </span>
            <span className="lp-mini-queue__row">
              <i /> <b />
            </span>
          </div>
        </div>
      );
    case "rows":
      return (
        <ul className="lp-feature__rows">
          {group.modules.map((module) => {
            const Icon = module.icon;
            return (
              <li key={module.label}>
                <Icon aria-hidden="true" />
                <span>{module.label}</span>
                <ChevronRight aria-hidden="true" />
              </li>
            );
          })}
        </ul>
      );
    case "soft":
      return (
        <div className="lp-feature__tiles">
          {group.modules.map((module) => {
            const Icon = module.icon;
            return (
              <div key={module.label}>
                <Icon aria-hidden="true" />
                <span>{module.label}</span>
              </div>
            );
          })}
        </div>
      );
    default:
      return (
        <div className="lp-feature__split">
          <div className="lp-feature__pills">
            {group.modules.map((module) => {
              const Icon = module.icon;
              return (
                <span className="lp-pill" key={module.label}>
                  <Icon aria-hidden="true" />
                  {module.label}
                </span>
              );
            })}
          </div>
          <svg aria-hidden="true" className="lp-mini-line" viewBox="0 0 160 84" fill="none">
            <path
              d="M2 70C26 64 32 42 54 46C76 50 80 22 104 28C126 34 132 12 158 8"
              stroke="url(#lpMiniLine)"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              d="M2 70C26 64 32 42 54 46C76 50 80 22 104 28C126 34 132 12 158 8V84H2V70Z"
              fill="url(#lpMiniFill)"
            />
            <defs>
              <linearGradient
                id="lpMiniLine"
                x1="2"
                y1="70"
                x2="158"
                y2="8"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor="#0D94C8" />
                <stop offset="1" stopColor="#28B8D5" />
              </linearGradient>
              <linearGradient
                id="lpMiniFill"
                x1="80"
                y1="8"
                x2="80"
                y2="84"
                gradientUnits="userSpaceOnUse"
              >
                <stop stopColor="#28B8D5" stopOpacity="0.22" />
                <stop offset="1" stopColor="#28B8D5" stopOpacity="0" />
              </linearGradient>
            </defs>
          </svg>
        </div>
      );
  }
}

export function Features() {
  return (
    <section className="lp-section lp-features" id="fitur">
      <div className="lp-container">
        <div className="lp-section__head">
          <span className="lp-section__eyebrow">Kapabilitas Sistem</span>
          <h2>Seluruh Operasional Rumah Sakit, Terhubung dalam Satu Sistem.</h2>
          <p className="lp-section__desc">
            Setiap modul dirancang untuk bekerja bersama — dari penyambutan pasien hingga pelaporan,
            tanpa perpindahan sistem yang terpisah.
          </p>
        </div>

        <div className="lp-features__grid">
          {LANDING_FEATURES.map((group) => {
            const Icon = group.icon;
            const wide = group.variant === "split" || group.variant === "tint";
            return (
              <article
                className={`lp-feature lp-feature--${group.variant}${wide ? " lp-feature--wide" : " lp-feature--narrow"}`}
                key={group.title}
              >
                <div aria-hidden="true" className="lp-feature__glow" />
                <div className="lp-feature__head">
                  <span className="lp-feature__icon">
                    <Icon aria-hidden="true" />
                  </span>
                  <div>
                    <h3>{group.title}</h3>
                    <p>{group.subtitle}</p>
                  </div>
                </div>
                <FeatureBody group={group} />
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
