// The meal plan, with the savings shown as stickers on a picture of our food.
//
// Like everything else, the plan is bought in the app; this only describes it. The
// two percentages are the app's own (semester and annual plans) -- change them here
// if the plans change. The picture (public/art/savings.webp) is assembled from our
// own menu photos and is a stand-in until a designer makes the final artwork.
import React from "react";
import { ArrowRight, Check } from "lucide-react";
import { ORDER_SITE } from "../lib/site";

// A sticker: a circle with a scalloped edge.
function Sticker({ children, className = "" }) {
  const points = Array.from({ length: 28 }, (_, i) => {
    const r = i % 2 ? 44 : 50, a = (i / 28) * Math.PI * 2;
    return `${50 + r * Math.cos(a)},${50 + r * Math.sin(a)}`;
  }).join(" ");
  return (
    <span className={`absolute grid place-items-center ${className}`}>
      <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full drop-shadow-md" aria-hidden="true">
        <polygon points={points} fill="#FFC83D" stroke="#FFC83D" strokeWidth="5" strokeLinejoin="round" />
      </svg>
      <span className="relative text-center font-display font-black uppercase leading-[0.95] text-stone-900">{children}</span>
    </span>
  );
}

const POINTS = [
  "A full lunch — entrée, two sides and a drink — every day you order",
  "Save 10% when you pay by the semester",
  "Save 15% with the annual plan",
];

export default function Savings() {
  return (
    <section className="container-x pb-20 lg:pb-28" data-testid="savings">
      <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-16">
        <div className="relative mx-auto w-full max-w-xl">
          <img src="/art/savings.webp" alt="" width="1100" height="820" loading="lazy" decoding="async" className="h-auto w-full" />
          <Sticker className="left-[38%] top-[2%] h-[21%] w-[16%] -rotate-6 text-[clamp(0.6rem,2.1vw,1.05rem)]">10%<br />off</Sticker>
          <Sticker className="right-[3%] top-[30%] h-[30%] w-[22%] rotate-6 text-[clamp(0.8rem,3vw,1.5rem)]">15%<br />off</Sticker>
        </div>
        <div>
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
