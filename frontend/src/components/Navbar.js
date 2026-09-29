import React, { useState, useEffect } from "react";
import { NavLink, Link, useLocation } from "react-router-dom";
import { Menu, X, Phone } from "lucide-react";
import { BRAND } from "../lib/data";

const LINKS = [
  { to: "/", label: "Home", id: "home" },
  { to: "/about", label: "About Us", id: "about" },
  { to: "/menus", label: "Menus", id: "menus" },
  { to: "/our-dietitian", label: "Our Dietitian", id: "dietitian" },
  { to: "/contact", label: "Contact", id: "contact" },
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const location = useLocation();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  return (
    <header
      className={`sticky top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "bg-brand-cream/90 backdrop-blur-xl border-b border-brand-green/10 shadow-sm"
          : "bg-brand-cream/60 backdrop-blur-md border-b border-transparent"
      }`}
      data-testid="site-navbar"
    >
      <nav className="container-x flex items-center justify-between py-3">
        <Link to="/" className="flex items-center gap-2 shrink-0" data-testid="nav-brand-logo">
          <img src="/brand/logo.png" alt="Cater Tots" className="h-11 w-auto" />
        </Link>

        <div className="hidden lg:flex items-center gap-1">
          {LINKS.map((l) => (
            <NavLink
              key={l.id}
              to={l.to}
              end={l.to === "/"}
              data-testid={`nav-link-${l.id}`}
              className={({ isActive }) =>
                `rounded-full px-4 py-2 text-sm font-bold transition-colors duration-150 ${
                  isActive
                    ? "bg-brand-green text-white"
                    : "text-stone-700 hover:bg-brand-green/10 hover:text-brand-greenDark"
                }`
              }
            >
              {l.label}
            </NavLink>
          ))}
        </div>

        <div className="hidden lg:flex items-center gap-3">
          <a
            href={`tel:${BRAND.phone.replace(/[^0-9]/g, "")}`}
            data-testid="nav-phone-link"
            className="flex items-center gap-2 text-sm font-bold text-brand-greenDark"
          >
            <Phone className="h-4 w-4" />
            {BRAND.phone}
          </a>
          <Link to="/contact" className="btn-red !px-5 !py-2.5 !text-sm" data-testid="nav-cta-contact">
            Get Started
          </Link>
        </div>

        <button
          className="lg:hidden rounded-full p-2 text-brand-greenDark hover:bg-brand-green/10"
          onClick={() => setOpen((v) => !v)}
          data-testid="nav-mobile-toggle"
          aria-label="Toggle menu"
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </nav>

      {open && (
        <div className="lg:hidden border-t border-brand-green/10 bg-brand-cream" data-testid="nav-mobile-menu">
          <div className="container-x flex flex-col gap-1 py-4">
            {LINKS.map((l) => (
              <NavLink
                key={l.id}
                to={l.to}
                end={l.to === "/"}
                data-testid={`nav-mobile-link-${l.id}`}
                className={({ isActive }) =>
                  `rounded-2xl px-4 py-3 text-base font-bold transition-colors ${
                    isActive ? "bg-brand-green text-white" : "text-stone-700 hover:bg-brand-green/10"
                  }`
                }
              >
                {l.label}
              </NavLink>
            ))}
            <Link to="/contact" className="btn-red mt-2 w-full" data-testid="nav-mobile-cta">
              Get Started
            </Link>
          </div>
        </div>
      )}
    </header>
  );
}
