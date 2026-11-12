import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, School, Heart, Check } from "lucide-react";
import { AUDIENCE_CTAS } from "../lib/data";
import { useContent } from "../lib/content";
import { ORDER_SITE } from "../lib/site";
import { SectionHeading } from "./Shared";
import { FaqAccordion } from "./FaqAccordion";

const CTA_STYLES = {
  school: { icon: School, wrap: "bg-brand-greenDark text-white", sub: "text-white/75", btn: "bg-white text-brand-greenDark hover:bg-brand-cream", check: "text-brand-lime" },
  parent: { icon: Heart, wrap: "bg-brand-red text-white", sub: "text-white/80", btn: "bg-white text-brand-red hover:bg-brand-cream", check: "text-white" },
};

export function AudienceCTAs() {
  return (
    <section className="container-x pb-20 lg:pb-28" data-testid="audience-cta-section">
      <div className="grid gap-6 lg:grid-cols-2" data-stagger>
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
              {/* Schools talk to us first; parents go straight to the ordering system. */}
              {c.key === "parent" ? (
                <a href={ORDER_SITE.register} className={`relative mt-8 inline-flex items-center gap-2 rounded-full px-7 py-3.5 font-bold transition-colors duration-200 ${s.btn}`} data-testid="cta-parent-button">
                  Register to order <ArrowRight className="h-5 w-5" />
                </a>
              ) : (
                <Link to={`/contact?for=${c.key}`} className={`relative mt-8 inline-flex items-center gap-2 rounded-full px-7 py-3.5 font-bold transition-colors duration-200 ${s.btn}`} data-testid={`cta-${c.key}-button`}>
                  {c.button} <ArrowRight className="h-5 w-5" />
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function FaqPreview() {
  const faqs = useContent("faqs").items.slice(0, 6);
  return (
    <section className="container-x pb-20 lg:pb-28" data-testid="home-faq-section">
      <div className="grid gap-10 lg:grid-cols-5">
        <div className="lg:col-span-2" data-reveal="left">
          <SectionHeading eyebrow="FAQ" title="Questions families & schools ask us" subtitle="Can't find your answer? Our Santa Ana team is happy to help." />
          <Link to="/faq" className="btn-ghost mt-8" data-testid="home-faq-all-link">
            See all questions <ArrowRight className="h-4 w-4" />
          </Link>
          {/* Too, looking for the answer. */}
          <img src="/mascot/search.webp" alt="" width="400" height="567" loading="lazy" decoding="async" className="mt-10 hidden h-48 w-auto animate-bob-slow lg:block" data-testid="mascot-faq" />
        </div>
        <div className="lg:col-span-3" data-reveal="right">
          <FaqAccordion items={faqs} testId="home-faq" />
        </div>
      </div>
    </section>
  );
}
