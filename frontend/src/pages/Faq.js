import React, { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PageHero } from "../components/Shared";
import { FaqAccordion } from "../components/FaqAccordion";
import { useContent } from "../lib/content";
import { useSeo } from "../lib/seo";

const TABS = [{ key: "parent", label: "For Parents" }, { key: "school", label: "For Schools" }];

export default function Faq() {
  useSeo("Frequently Asked Questions", "Answers for parents and schools: allergies, cancelling an order, credit for sick days, minimums, contracts and more.");
  const { items } = useContent("faqs");
  const [tab, setTab] = useState("parent");
  const shown = items.filter((f) => f.audience === tab);

  return (
    <div data-testid="page-faq">
      <PageHero eyebrow="FAQ" title="Frequently asked questions" subtitle="Quick answers for families and for schools. Can't find yours? We're happy to help." testId="faq-hero" mascot="/mascot/search.webp" />
      <section className="container-x max-w-3xl pb-8">
        <div className="mb-8 flex justify-center gap-2.5" data-testid="faq-audience-tabs">
          {TABS.map((t) => (
            <button key={t.key} onClick={() => setTab(t.key)} data-testid={`faq-tab-${t.key}`}
              className={`rounded-full px-5 py-2.5 text-sm font-bold transition-all duration-150 ${tab === t.key ? "bg-brand-green text-white shadow-soft" : "bg-white text-stone-600 ring-1 ring-brand-green/15 hover:ring-brand-green/40"}`}>
              {t.label} <span className="ml-1 text-xs font-black opacity-60">{items.filter((f) => f.audience === t.key).length}</span>
            </button>
          ))}
        </div>
        <FaqAccordion key={tab} items={shown} testId="faq-page" />
        <div className="mt-12 text-center">
          <Link to="/contact" className="btn-primary">Ask us something else <ArrowRight className="h-5 w-5" /></Link>
        </div>
      </section>
    </div>
  );
}
