import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Quote, School, Heart, Check } from "lucide-react";
import { TESTIMONIALS, FAQS, AUDIENCE_CTAS } from "../lib/data";
import { SectionHeading } from "./Shared";
import { FaqAccordion } from "./FaqAccordion";

export function Testimonials() {
  return (
    <section className="container-x pb-20 lg:pb-28" data-testid="testimonials-section">
      <SectionHeading eyebrow="Kind Words" title="Loved by parents, trusted by schools" />
      <div className="mt-12 grid gap-6 md:grid-cols-3">
        {TESTIMONIALS.map((t, i) => (
          <figure
            key={t.name}
            className={`card relative flex flex-col p-8 shadow-sm transition-transform duration-200 hover:-translate-y-1 ${i === 1 ? "md:translate-y-6 hover:md:translate-y-5" : ""}`}
            data-testid={`testimonial-card-${i}`}
          >
            <Quote className="h-8 w-8 text-brand-lime" />
            <blockquote className="mt-4 flex-1 text-base leading-relaxed text-stone-700">"{t.quote}"</blockquote>
            <figcaption className="mt-6 border-t border-brand-green/10 pt-5">
              <p className="font-display font-bold text-stone-900">{t.name}</p>
              <p className="text-sm text-brand-green">{t.role}</p>
            </figcaption>
          </figure>
        ))}
      </div>
      <p className="mt-10 text-xs text-stone-400" data-testid="testimonials-sample-note">Sample testimonials shown for illustration.</p>
    </section>
  );
}

const CTA_STYLES = {
  school: { icon: School, wrap: "bg-brand-greenDark text-white", sub: "text-white/75", btn: "bg-white text-brand-greenDark hover:bg-brand-cream", check: "text-brand-lime" },
  parent: { icon: Heart, wrap: "bg-brand-red text-white", sub: "text-white/80", btn: "bg-white text-brand-red hover:bg-brand-cream", check: "text-white" },
};

export function AudienceCTAs() {
  return (
    <section className="container-x pb-20 lg:pb-28" data-testid="audience-cta-section">
      <div className="grid gap-6 lg:grid-cols-2">
        {AUDIENCE_CTAS.map((c) => {
          const s = CTA_STYLES[c.key];
          const Icon = s.icon;
          return (
            <div key={c.key} className={`relative overflow-hidden rounded-5xl p-8 sm:p-12 ${s.wrap}`} data-testid={`cta-${c.key}-card`}>
              <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-white/10" />
              <Icon className="relative h-10 w-10" />
              <p className={`relative mt-6 text-xs font-black uppercase tracking-widest ${s.sub}`}>{c.eyebrow}</p>
              <h3 className="relative mt-2 font-display text-3xl font-extrabold tracking-tight">{c.title}</h3>
              <p className={`relative mt-4 leading-relaxed ${s.sub}`}>{c.text}</p>
              <ul className="relative mt-6 space-y-2">
                {c.points.map((p) => (
                  <li key={p} className="flex items-center gap-2 text-sm font-semibold">
                    <Check className={`h-4 w-4 ${s.check}`} /> {p}
                  </li>
                ))}
              </ul>
              <Link
                to={`/contact?for=${c.key}`}
                className={`relative mt-8 inline-flex items-center gap-2 rounded-full px-7 py-3.5 font-bold transition-colors duration-200 ${s.btn}`}
                data-testid={`cta-${c.key}-button`}
              >
                {c.button} <ArrowRight className="h-5 w-5" />
              </Link>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function FaqPreview() {
  return (
    <section className="container-x pb-20 lg:pb-28" data-testid="home-faq-section">
      <div className="grid gap-10 lg:grid-cols-5">
        <div className="lg:col-span-2">
          <SectionHeading eyebrow="FAQ" title="Questions families & schools ask us" subtitle="Can't find your answer? Our Santa Ana team is happy to help." />
          <Link to="/contact" className="btn-ghost mt-8" data-testid="home-faq-contact-link">
            Ask us anything <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        <div className="lg:col-span-3">
          <FaqAccordion items={FAQS} testId="home-faq" />
        </div>
      </div>
    </section>
  );
}
