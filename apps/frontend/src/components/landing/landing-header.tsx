/**
 * @file landing-header.tsx
 * @path apps/frontend/src/components/landing/landing-header.tsx
 * @description Header floating landing: glass, transisi scroll, nav, dan tautan SSO existing.
 * @see docs/CODEBASE.md — dokumentasi arsitektur lengkap SIMRS
 */

"use client";

import { ArrowUpRight, Menu, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import { BrandMark } from "./brand-mark";
import { LANDING_NAV } from "./content";

export function LandingHeader() {
  const [scrolled, setScrolled] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 16);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header className={`lp-header${scrolled ? " lp-header--scrolled" : ""}`}>
      <div className="lp-header__inner">
        <Link aria-label="Nathara SIMRS — beranda" className="lp-header__brand" href="/#beranda">
          <BrandMark />
        </Link>

        <nav aria-label="Navigasi utama" className="lp-nav">
          {LANDING_NAV.map((item) => (
            <a href={item.href} key={item.href}>
              {item.label}
            </a>
          ))}
        </nav>

        <div className="lp-header__actions">
          <Link className="lp-btn lp-btn--primary lp-btn--small" href="/login">
            Masuk dengan SSO
            <ArrowUpRight aria-hidden="true" />
          </Link>
          <button
            aria-controls="lp-mobile-nav"
            aria-expanded={open}
            aria-label={open ? "Tutup menu" : "Buka menu"}
            className="lp-menu-toggle"
            onClick={() => setOpen((current) => !current)}
            type="button"
          >
            {open ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
          </button>
        </div>

        {open ? (
          <nav aria-label="Navigasi seluler" className="lp-mobile-nav" id="lp-mobile-nav">
            {LANDING_NAV.map((item) => (
              <a href={item.href} key={item.href} onClick={() => setOpen(false)}>
                {item.label}
              </a>
            ))}
            <Link className="lp-mobile-nav__sso" href="/login" onClick={() => setOpen(false)}>
              Masuk dengan SSO
              <ArrowUpRight aria-hidden="true" />
            </Link>
          </nav>
        ) : null}
      </div>
    </header>
  );
}
