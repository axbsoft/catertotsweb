// The standards we follow and the associations we belong to, shown on the home
// page, the About page and in the footer.
//
// Each one shows its organisation's logo once a file is named for it in
// CERTIFICATIONS (lib/data.js). Until then it shows a badge and the name, so the
// row reads properly either way.
import React from "react";
import { BadgeCheck, Star } from "lucide-react";
import { CERTIFICATIONS } from "../lib/data";

function Mark({ cert }) {
  return cert.logo
    ? <img src={cert.logo} alt="" loading="lazy" className="max-h-16 w-auto max-w-full object-contain sm:max-w-[11rem]" />
    : <span className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-green/10 text-brand-green"><BadgeCheck className="h-7 w-7" /></span>;
}

// Four across; two across on a phone.
export function StandardsList({ className = "" }) {
  return (
    <ul className={`grid grid-cols-2 gap-x-6 gap-y-8 lg:grid-cols-4 ${className}`} data-testid="standards-list" data-stagger>
      {CERTIFICATIONS.map((c) => (
        <li key={c.name} className="flex flex-col items-center gap-3 text-center">
          <span className="flex h-16 w-full items-center justify-center"><Mark cert={c} /></span>
          <span className="text-sm font-bold leading-snug text-stone-700">{c.name}</span>
        </li>
      ))}
    </ul>
  );
}

// The strip at the foot of the home page.
export default function Standards() {
  return (
    <div className="rounded-4xl border border-brand-green/10 bg-white px-6 py-9 sm:px-10" data-testid="standards-strip">
      <p className="flex items-center justify-center gap-2 font-display text-sm font-black uppercase tracking-widest text-stone-400">
        <Star className="h-4 w-4 text-brand-amber" /> Trusted &amp; Certified
      </p>
      <StandardsList className="mt-7" />
    </div>
  );
}

// The footer's version, on a dark background: logos sit on white tiles so any
// logo stays readable; without logos it is a plain list.
export function FooterStandards() {
  if (!CERTIFICATIONS.some((c) => c.logo)) {
    return (
      <ul className="mt-5 space-y-3 text-sm">
        {CERTIFICATIONS.map((c) => (
          <li key={c.name} className="flex items-start gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-brand-lime" />{c.name}</li>
        ))}
      </ul>
    );
  }
  return (
    <ul className="mt-5 grid grid-cols-2 gap-3" data-testid="footer-standards-logos">
      {CERTIFICATIONS.map((c) => (
        <li key={c.name} title={c.name} className="flex h-20 items-center justify-center rounded-2xl bg-white p-3 text-center text-[11px] font-bold leading-tight text-stone-700">
          {c.logo ? <img src={c.logo} alt={c.name} loading="lazy" className="max-h-14 w-auto max-w-full object-contain" /> : c.name}
        </li>
      ))}
    </ul>
  );
}
