import React, { useState, useEffect, useRef } from "react";
import { NavLink, Link, useLocation } from "react-router-dom";
import { Menu, X, ChevronDown, LogIn } from "lucide-react";
import { ORDER_SITE } from "../lib/site";

const LINKS = [
  { to: "/about", label: "About Us", id: "about" },
  { to: "/our-dietitian", label: "Our Dietitian", id: "dietitian" },
  { to: "/menus", label: "Menus", id: "menus" },
  { id: "order", label: "Order", children: [
    { to: "/menus?category=emergency-meal", label: "Emergency Meal", id: "emergency" },
    { to: "/family-trays", label: "Family Trays", id: "trays" },
    { to: "/birthday-treat", label: "Birthday Treat", id: "birthday" },
  ] },
  { to: "/news", label: "News", id: "news" },
  { to: "/faq", label: "FAQ", id: "faq" },
  { to: "/contact", label: "Contact", id: "contact" },
];

const pill = (active) => `rounded-full px-3.5 py-2 text-sm font-bold transition-colors duration-150 ${active ? "bg-brand-green text-white" : "text-stone-700 hover:bg-brand-green/10 hover:text-brand-greenDark"}`;

// A link is "current" when the address matches it, including any ?category= it
// carries -- otherwise Emergency Meal would light up on every menu tab.
const isCurrent = (to, { pathname, search }) => {
  const [path, query] = to.split("?");
  return query ? pathname === path && search === `?${query}` : pathname === path || pathname.startsWith(`${path}/`);
};

function OrderMenu({ item, location }) {
  const { pathname } = location;
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  // A child that is a tab of another page (Emergency Meal, on Menus) leaves that
  // page's own link lit instead of this one.
  const active = item.children.some((c) => !c.to.includes("?") && isCurrent(c.to, location));
  useEffect(() => setOpen(false), [pathname, location.search]);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="true" data-testid="nav-link-order" className={`${pill(active)} inline-flex items-center gap-1`}>
        {item.label} <ChevronDown className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-2 w-56 rounded-3xl border border-brand-green/10 bg-white p-2 shadow-soft" data-testid="nav-order-menu">
          {item.children.map((c) => (
            <Link key={c.id} to={c.to} data-testid={`nav-link-${c.id}`} className={`block rounded-2xl px-4 py-2.5 text-sm font-bold ${isCurrent(c.to, location) ? "bg-brand-green text-white" : "text-stone-700 hover:bg-brand-green/10"}`}>{c.label}</Link>
          ))}
        </div>
      )}
    </div>
  );
}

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
  }, [location.pathname, location.search]);

  return (
    <header
      className={`sticky top-0 z-50 transition-all duration-300 ${
        scrolled
          ? "bg-brand-cream/90 backdrop-blur-xl border-b border-brand-green/10 shadow-sm"
          : "bg-brand-cream/60 backdrop-blur-md border-b border-transparent"
      }`}
      data-testid="site-navbar"
    >
      <nav className="container-x flex items-center justify-between gap-4 py-3">
        <Link to="/" className="flex items-center gap-2 shrink-0" data-testid="nav-brand-logo" aria-label="Cater Tots — home">
          <img src="/brand/logo.png" alt="Cater Tots" className="h-11 w-auto" />
        </Link>

        <div className="hidden xl:flex items-center gap-0.5">
          {LINKS.map((l) => l.children
            ? <OrderMenu key={l.id} item={l} location={location} />
            : <NavLink key={l.id} to={l.to} data-testid={`nav-link-${l.id}`} className={({ isActive }) => pill(isActive)}>{l.label}</NavLink>)}
        </div>

        {/* All ordering is in the app: these two are the way in. */}
        <div className="hidden xl:flex items-center gap-2">
          <a href={ORDER_SITE.signIn} data-testid="nav-sign-in" className="inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold text-brand-greenDark hover:bg-brand-green/10">
            <LogIn className="h-4 w-4" /> Sign In
          </a>
          <a href={ORDER_SITE.register} className="btn-red !px-5 !py-2.5 !text-sm" data-testid="nav-register">Register</a>
        </div>

        <div className="flex items-center gap-2 xl:hidden">
          <a href={ORDER_SITE.signIn} data-testid="nav-mobile-sign-in" className="rounded-full bg-brand-green px-4 py-2 text-sm font-bold text-white">Sign In</a>
          <button
            className="rounded-full p-2 text-brand-greenDark hover:bg-brand-green/10"
            onClick={() => setOpen((v) => !v)}
            data-testid="nav-mobile-toggle"
            aria-label="Toggle menu"
            aria-expanded={open}
          >
            {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
          </button>
        </div>
      </nav>

      {open && (
        <div className="xl:hidden max-h-[calc(100vh-4.5rem)] overflow-y-auto border-t border-brand-green/10 bg-brand-cream" data-testid="nav-mobile-menu">
          <div className="container-x flex flex-col gap-1 py-4">
            {LINKS.flatMap((l) => (l.children ? l.children : [l])).map((l) => (
              <Link key={l.id} to={l.to} data-testid={`nav-mobile-link-${l.id}`}
                className={`rounded-2xl px-4 py-3 text-base font-bold transition-colors ${isCurrent(l.to, location) ? "bg-brand-green text-white" : "text-stone-700 hover:bg-brand-green/10"}`}>
                {l.label}
              </Link>
            ))}
            <a href={ORDER_SITE.register} className="btn-red mt-2 w-full" data-testid="nav-mobile-register">Register to order</a>
          </div>
        </div>
      )}
    </header>
  );
}
