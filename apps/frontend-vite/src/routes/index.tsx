/**
 * @file page.tsx
 * @path apps/frontend/src/app/page.tsx
 * @description Landing Nathara SIMRS — enterprise healthcare. Route, SSO dan logika bisnis tidak diubah.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

import { Capabilities } from "@/components/landing/capabilities";
import { Features } from "@/components/landing/features";
import { FinalCta } from "@/components/landing/final-cta";
import { Hero } from "@/components/landing/hero";
import { Integration } from "@/components/landing/integration";
import { LandingFooter } from "@/components/landing/landing-footer";
import { LandingHeader } from "@/components/landing/landing-header";
import { Reveal } from "@/components/landing/reveal";
import { Security } from "@/components/landing/security";

import "../components/landing/landing.css";

export default function HomePage() {
  return (
    <div className="lp-page">
      <LandingHeader />
      <main>
        <Hero />
        <Reveal>
          <Capabilities />
        </Reveal>
        <Reveal>
          <Features />
        </Reveal>
        <Reveal>
          <Integration />
        </Reveal>
        <Reveal>
          <Security />
        </Reveal>
        <Reveal>
          <FinalCta />
        </Reveal>
      </main>
      <LandingFooter />
    </div>
  );
}
