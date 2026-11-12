// The meal plan, beside a picture of food with savings stickers.
//
// Like everything else, the plan is bought in the app; this only describes it. The
// two percentages in the list are the app's own (semester and annual plans).
//
// PLACEHOLDER: the picture is from another company's website, used at the owner's
// request until a designer makes our own -- its stickers (5%, 10%, 15%) are that
// company's offers, not ours. Replace public/art/placeholder-savings.webp before
// launch (see WEBSITE.md) and remove the tag below.
import React from "react";
import { ArrowRight, Check } from "lucide-react";
import { ORDER_SITE } from "../lib/site";
import PlaceholderTag from "./Placeholder";

const POINTS = [
  "A full lunch — entrée, two sides and a drink — every day you order",
  "Save 10% when you pay by the semester",
  "Save 15% with the annual plan",
];

export default function Savings() {
  return (
    <section className="container-x pb-20 lg:pb-28" data-testid="savings">
      <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
        <div className="relative mx-auto w-full max-w-xl" data-reveal="pop">
          <img src="/art/placeholder-savings.webp" alt="" width="484" height="350" loading="lazy" decoding="async" className="h-auto w-full" />
          <PlaceholderTag className="bottom-1 left-1/2 -translate-x-1/2" />
        </div>
        <div data-reveal="right">
          <p className="eyebrow">Tots Club meal plan</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
            Save up to 15% on every lunch
          </h2>
          <p className="mt-4 text-lg leading-relaxed text-stone-600">
            Made for busy families: one plan covers lunch for the whole term, and you still pick
            each day's meal yourself.
          </p>
          <ul className="mt-6 space-y-3">
            {POINTS.map((p) => (
              <li key={p} className="flex items-start gap-3 text-stone-700"><Check className="mt-1 h-5 w-5 shrink-0 text-brand-green" />{p}</li>
            ))}
          </ul>
          <a href={ORDER_SITE.signIn} className="btn-primary mt-8" data-testid="savings-link">See plans in the app <ArrowRight className="h-5 w-5" /></a>
        </div>
      </div>
    </section>
  );
}
