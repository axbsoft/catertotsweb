import React from "react";
import { Link } from "react-router-dom";
import { useSeo } from "../lib/seo";

export default function NotFound() {
  useSeo("Page not found");
  return (
    <div className="container-x grid place-items-center py-24 text-center" data-testid="page-not-found">
      <img src="/mascot/search.webp" alt="" className="h-44 w-auto" onError={(e) => { e.currentTarget.style.display = "none"; }} />
      <p className="mt-6 font-display text-6xl font-black text-brand-green">404</p>
      <h1 className="mt-3 font-display text-3xl font-extrabold text-stone-900">We can't find that page</h1>
      <p className="mt-3 max-w-md text-stone-600">It may have moved when we rebuilt the site. These will get you where you're going:</p>
      <div className="mt-8 flex flex-wrap justify-center gap-3">
        <Link to="/" className="btn-primary">Home</Link>
        <Link to="/menus" className="btn-ghost">Menus</Link>
        <Link to="/faq" className="btn-ghost">FAQ</Link>
        <Link to="/contact" className="btn-ghost">Contact us</Link>
      </div>
    </div>
  );
}
