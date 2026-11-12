import React from "react";
import { Link } from "react-router-dom";
import { Phone, Mail, MapPin, Clock, Facebook, Twitter } from "lucide-react";
import { BRAND, CERTIFICATIONS } from "../lib/data";
import { ORDER_SITE, SOCIAL } from "../lib/site";

export default function Footer() {
  return (
    <footer className="mt-24 bg-stone-900 text-stone-300" data-testid="site-footer">
      <div className="container-x py-16">
        <div className="grid gap-12 md:grid-cols-2 lg:grid-cols-4">
          <div className="lg:col-span-1">
            <img src="/brand/logo-knockout.png" alt="Cater Tots" className="h-14 w-auto" />
            <p className="mt-5 text-sm leading-relaxed text-stone-400">
              Healthy school lunches for growing minds. Proudly feeding kids across {BRAND.serviceArea} since {BRAND.founded}.
            </p>
          </div>

          <div>
            <h4 className="font-display text-sm font-black uppercase tracking-widest text-brand-lime">Explore</h4>
            <ul className="mt-5 space-y-3 text-sm">
              <li><Link to="/about" className="hover:text-white transition-colors">About Us</Link></li>
              <li><Link to="/menus" className="hover:text-white transition-colors">Our Menus</Link></li>
              <li><Link to="/our-dietitian" className="hover:text-white transition-colors">Our Dietitian</Link></li>
              <li><Link to="/news" className="hover:text-white transition-colors">News</Link></li>
              <li><Link to="/faq" className="hover:text-white transition-colors">FAQ</Link></li>
              <li><Link to="/contact" className="hover:text-white transition-colors">Contact</Link></li>
            </ul>
            <h4 className="mt-8 font-display text-sm font-black uppercase tracking-widest text-brand-lime">Order</h4>
            <ul className="mt-5 space-y-3 text-sm">
              <li><a href={ORDER_SITE.signIn} className="hover:text-white transition-colors" data-testid="footer-sign-in">Sign In</a></li>
              <li><a href={ORDER_SITE.register} className="hover:text-white transition-colors" data-testid="footer-register">Register</a></li>
              <li><Link to="/emergency-lunch" className="hover:text-white transition-colors">Emergency Lunch</Link></li>
              <li><Link to="/family-trays" className="hover:text-white transition-colors">Family Trays</Link></li>
              <li><Link to="/birthday-treat" className="hover:text-white transition-colors">Birthday Treat</Link></li>
            </ul>
          </div>

          <div>
            <h4 className="font-display text-sm font-black uppercase tracking-widest text-brand-lime">Get in Touch</h4>
            <ul className="mt-5 space-y-4 text-sm">
              <li className="flex items-start gap-3">
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-brand-lime" />
                <span>{BRAND.address}</span>
              </li>
              <li className="flex items-center gap-3">
                <Phone className="h-4 w-4 shrink-0 text-brand-lime" />
                <a href={`tel:${BRAND.phone.replace(/[^0-9]/g, "")}`} className="hover:text-white" data-testid="footer-phone-link">{BRAND.phone}</a>
              </li>
              <li className="flex items-center gap-3">
                <Mail className="h-4 w-4 shrink-0 text-brand-lime" />
                <a href={`mailto:${BRAND.email}`} className="hover:text-white" data-testid="footer-email-link">{BRAND.email}</a>
              </li>
              <li className="flex items-center gap-3">
                <Clock className="h-4 w-4 shrink-0 text-brand-lime" />
                <span>{BRAND.hours}</span>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="font-display text-sm font-black uppercase tracking-widest text-brand-lime">Standards</h4>
            <ul className="mt-5 space-y-3 text-sm">
              {CERTIFICATIONS.map((c) => (
                <li key={c} className="flex items-center gap-2">
                  <span className="h-1.5 w-1.5 rounded-full bg-brand-lime" />
                  {c}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-14 flex flex-col items-center justify-between gap-4 border-t border-white/10 pt-8 text-xs text-stone-500 sm:flex-row">
          <p>© {new Date().getFullYear()} Cater Tots. All rights reserved. · <Link to="/terms" className="underline hover:text-white" data-testid="footer-terms">Terms &amp; Privacy</Link></p>
          <div className="flex items-center gap-3">
            <a href={SOCIAL.facebook} target="_blank" rel="noopener noreferrer" aria-label="Cater Tots on Facebook" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-stone-200 hover:bg-white/20"><Facebook className="h-4 w-4" /></a>
            <a href={SOCIAL.twitter} target="_blank" rel="noopener noreferrer" aria-label="Cater Tots on Twitter" className="grid h-9 w-9 place-items-center rounded-full bg-white/10 text-stone-200 hover:bg-white/20"><Twitter className="h-4 w-4" /></a>
          </div>
        </div>
      </div>
    </footer>
  );
}
