// "What's on the tray": a band of our own dishes, then the brands we serve.
//
// Every photo here is Cater Tots' own, from the menu. The brands are named in
// plain words because they are on our menu -- this is not a claim of partnership,
// and no brand's logo artwork is used on its own. To add a brand, add its product
// photo to public/menu/ and a line to BRANDS. Only list what is actually served.
import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";

// Dishes photographed on white. On the page's cream background the white is
// blended away (mix-blend-multiply), so they read as cut-outs.
const DISHES = [
  ["/menu/more/chicken-nuggets.webp", "Chicken Nuggets"],
  ["/menu/turkey-sub.webp", "Turkey Sub"],
  ["/menu/more/macaroni-cheese.webp", "Macaroni & Cheese"],
  ["/menu/taco-salad.webp", "Taco Salad"],
  ["/menu/teriyaki-chicken-bowl.webp", "Teriyaki Chicken Bowl"],
  ["/menu/more/spaghetti-and-meatballs.webp", "Spaghetti and Meatballs"],
  ["/menu/tortellini-feta-garlic.webp", "Tortellini, Feta & Garlic"],
  ["/menu/vegetable-wrap.webp", "Vegetable Wrap"],
  ["/menu/more/roasted-chicken-leg-and-rice.webp", "Roasted Chicken Leg and Rice"],
  ["/menu/veggie-confetti-bagel.webp", "Veggie Confetti Bagel"],
  ["/menu/tetrazzini.webp", "Tetrazzini"],
];

const BRANDS = [
  { brand: "Horizon Organic", product: "Organic lowfat milk", img: "/menu/organic-milk.webp" },
  { brand: "Horizon Organic", product: "Organic chocolate milk", img: "/menu/organic-chocolate-milk.webp" },
  { brand: "Honest Kids", product: "Organic juice drink", img: "/menu/organic-apple-juice.webp" },
  { brand: "Cinnamon Toast Crunch", product: "Cereal", img: "/menu/cinnamon-toast-crunch.webp" },
];

// A gentle up-and-down and tilt, so the row reads as a spread, not a grid.
const LIFT = ["translate-y-3 -rotate-3", "-translate-y-2 rotate-2", "translate-y-1 -rotate-1", "-translate-y-3 rotate-3", "translate-y-2 -rotate-2"];

export default function GoodStuff() {
  return (
    <section className="pt-20 lg:pt-28" data-testid="good-stuff">
      <div className="container-x text-center">
        <p className="eyebrow">What's on the tray</p>
        <h2 className="mx-auto mt-3 max-w-2xl font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
          Good food, and brands you already know
        </h2>
        <p className="mx-auto mt-4 max-w-2xl text-lg leading-relaxed text-stone-600">
          Entrées made in our own kitchen, fresh fruit and vegetables every day, and drinks and
          snacks from names families trust.
        </p>
      </div>

      {/* The spread: runs edge to edge and is cropped at the sides. */}
      <div className="mt-8 overflow-hidden py-4" aria-hidden="true" data-testid="good-stuff-spread">
        <div className="flex justify-center">
          {DISHES.map(([src], i) => (
            <img key={src} src={src} alt="" loading="lazy" decoding="async" width="640" height="640"
              className={`-mx-5 h-40 w-40 shrink-0 object-contain mix-blend-multiply sm:-mx-6 sm:h-52 sm:w-52 lg:h-60 lg:w-60 ${LIFT[i % LIFT.length]}`} />
          ))}
        </div>
      </div>

      <div className="container-x">
        <div className="rounded-5xl border border-brand-green/10 bg-white p-6 sm:p-10">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="eyebrow">Brands on our menu</p>
              <h3 className="mt-2 font-display text-2xl font-extrabold text-stone-900">Names you'd choose yourself</h3>
            </div>
            <Link to="/menus?category=drinks" className="inline-flex items-center gap-1 text-sm font-bold text-brand-green hover:underline">
              See drinks and sides <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
          <ul className="mt-7 grid grid-cols-2 gap-4 lg:grid-cols-4" data-testid="brand-list">
            {BRANDS.map((b) => (
              <li key={b.product} className="overflow-hidden rounded-4xl border border-brand-green/10 bg-brand-cream">
                <img src={b.img} alt={`${b.brand} ${b.product.toLowerCase()}`} loading="lazy" decoding="async" width="800" height="800" className="aspect-square w-full object-cover" />
                <div className="p-4">
                  <p className="font-display font-bold leading-snug text-stone-900">{b.brand}</p>
                  <p className="text-sm text-stone-600">{b.product}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
