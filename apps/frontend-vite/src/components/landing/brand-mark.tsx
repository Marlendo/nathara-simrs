/**
 * @file brand-mark.tsx
 * @path apps/frontend/src/components/landing/brand-mark.tsx
 * @description Tanda visual Nathara SIMRS untuk header dan footer landing.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

interface BrandMarkProps {
  compact?: boolean;
  inverse?: boolean;
}

export function BrandMark({ compact = false, inverse = false }: BrandMarkProps) {
  return (
    <span className={`lp-brand${inverse ? " lp-brand--inverse" : ""}`}>
      <span className="lp-brand__mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none" focusable="false">
          <path
            d="M12 4.5v15M4.5 12h15"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>
      </span>
      <span className="lp-brand__text">
        <span className="lp-brand__name">Nathara SIMRS</span>
        {!compact ? (
          <span className="lp-brand__tagline">Sistem Informasi Manajemen Rumah Sakit</span>
        ) : null}
      </span>
    </span>
  );
}
