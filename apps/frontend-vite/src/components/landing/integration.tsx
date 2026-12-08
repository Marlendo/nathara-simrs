/**
 * @file integration.tsx
 * @path apps/frontend/src/components/landing/integration.tsx
 * @description Diagram hub-and-spoke modul yang terhubung ke Nathara SIMRS.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Network } from "lucide-react";

import { LANDING_INTEGRATION_NODES } from "./content";

export function Integration() {
  return (
    <section className="lp-section lp-integration" id="modul">
      <div aria-hidden="true" className="lp-integration__aura" />
      <div className="lp-container">
        <div className="lp-section__head lp-section__head--center">
          <span className="lp-section__eyebrow">Arsitektur Terhubung</span>
          <h2>Satu Pusat, Seluruh Layanan Rumah Sakit.</h2>
          <p className="lp-section__desc">
            Front office, layanan klinis, penunjang, hingga manajemen berbagi alur data yang sama di
            Nathara SIMRS.
          </p>
        </div>

        <div className="lp-hub">
          <svg
            aria-hidden="true"
            className="lp-hub__lines"
            preserveAspectRatio="none"
            viewBox="0 0 100 100"
          >
            {LANDING_INTEGRATION_NODES.map((node) => (
              <g key={node.label}>
                <line
                  className="lp-spoke-line lp-spoke-line--glow"
                  vectorEffect="non-scaling-stroke"
                  x1="50"
                  y1="50"
                  x2={node.x}
                  y2={node.y}
                />
                <line
                  className="lp-spoke-line"
                  vectorEffect="non-scaling-stroke"
                  x1="50"
                  y1="50"
                  x2={node.x}
                  y2={node.y}
                />
              </g>
            ))}
          </svg>

          <div className="lp-hub__core">
            <span className="lp-hub__core-icon">
              <Network aria-hidden="true" />
            </span>
            <strong>Nathara SIMRS</strong>
            <small>Pusat integrasi sistem</small>
          </div>

          {LANDING_INTEGRATION_NODES.map((node, index) => {
            const Icon = node.icon;
            return (
              <div
                className="lp-hub__node"
                key={node.label}
                style={{
                  left: `${node.x}%`,
                  top: `${node.y}%`,
                  animationDelay: `${index * 240}ms`,
                }}
              >
                <span className="lp-hub__node-icon">
                  <Icon aria-hidden="true" />
                </span>
                <span>{node.label}</span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
