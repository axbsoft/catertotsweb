import React from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Utensils } from "lucide-react";
import { PageHero } from "../components/Shared";
import { IMAGES } from "../lib/data";
import { useContent } from "../lib/content";
import { mediaUrl } from "../lib/api";
import { useSeo } from "../lib/seo";

export default function Menus() {
  useSeo("Menus", "Browse the Cater Tots school lunch menu: hot entrées, soups and salads, sandwiches and wraps, cold entrées, fresh sides and drinks.");
  // Staff can hide a dish without deleting it; hidden dishes never reach the page.
  const MENU_CATEGORIES = useContent("menu").categories
    .map((c) => ({ ...c, items: c.items.filter((i) => !i.hidden) }))
    .filter((c) => c.items.length > 0);
  // The chosen category lives in the address (/menus?category=sides) so it can be
  // linked to, and so the previous site's category pages have somewhere to land.
  const [params, setParams] = useSearchParams();
  const category = MENU_CATEGORIES.find((c) => c.id === params.get("category")) || MENU_CATEGORIES[0];
  const active = category ? category.id : "";
  const setActive = (id) => setParams({ category: id }, { replace: true, preventScrollReset: true });
  if (!category) return <div className="container-x py-24 text-center text-stone-500">Our menu is being updated — please check back shortly.</div>;

  return (
    <div data-testid="page-menus">
      <PageHero
        eyebrow="Our Menus"
        title="Nutritious menus built for every appetite"
        subtitle="Every meal includes an entree, a fresh farm-direct side, and a beverage of choice. Explore our certified, kid-tested offerings below."
        testId="menus-hero"
      />

      {/* FILTER TABS */}
      <section className="container-x">
        <div className="flex flex-wrap justify-center gap-2.5" data-testid="menu-category-filters">
          {MENU_CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setActive(c.id)}
              data-testid={`menu-category-filter-${c.id}`}
              className={`rounded-full px-5 py-2.5 text-sm font-bold transition-all duration-150 ${
                active === c.id
                  ? "bg-brand-green text-white shadow-soft"
                  : "bg-white text-stone-600 ring-1 ring-brand-green/15 hover:ring-brand-green/40"
              }`}
            >
              {c.name} <span className="ml-1 text-xs font-black opacity-60">{c.items.length}</span>
            </button>
          ))}
        </div>
      </section>

      {/* ITEMS */}
      <section className="container-x py-14">
        <div className="mb-8 flex items-center gap-3">
          <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-lime/25 text-brand-greenDark">
            <Utensils className="h-5 w-5" />
          </span>
          <div>
            <h2 className="font-display text-2xl font-extrabold text-stone-900">{category.name}</h2>
            <p className="text-sm font-semibold text-brand-green">{category.badge}</p>
          </div>
        </div>

        <div key={active} className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {category.items.map((item, i) => (
            <div
              key={item.name}
              className="group card overflow-hidden shadow-sm transition-transform duration-150 hover:-translate-y-1 hover:shadow-soft animate-fade-up"
              style={{ animationDelay: `${i * 40}ms` }}
              data-testid="menu-item-card"
            >
              <div className="relative overflow-hidden bg-brand-cream">
                <img
                  src={mediaUrl(item.img)}
                  alt={item.name}
                  loading="lazy"
                  decoding="async"
                  width="800"
                  height="800"
                  className="h-48 w-full object-cover transition-transform duration-500 group-hover:scale-105"
                />
                {item.diet && (
                  <span className="absolute left-3 top-3 rounded-full bg-white/95 px-3 py-1 text-xs font-black uppercase tracking-wide text-brand-red shadow-sticker">
                    {item.diet}
                  </span>
                )}
              </div>
              <div className="p-5">
                <h3 className="font-display text-lg font-bold text-stone-900">{item.name}</h3>
                {item.desc && <p className="mt-2 text-sm leading-relaxed text-stone-600">{item.desc}</p>}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* MEAL BUILDER NOTE */}
      <section className="container-x pb-8">
        <div className="grid overflow-hidden rounded-5xl bg-brand-cream ring-1 ring-brand-green/15 lg:grid-cols-2">
          <div className="p-8 sm:p-12">
            <p className="eyebrow">Build-a-Lunch</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900">
              Every child, their own perfect plate
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-stone-600">
              We know each child has their own likes and dislikes. That's why every meal can be
              customized — pair any entree with a choice of fresh fruit or veggie side and a
              hormone-free drink.
            </p>
            <div className="mt-6 flex flex-wrap gap-3 text-sm font-bold text-brand-greenDark">
              <span className="rounded-full bg-white px-4 py-2 ring-1 ring-brand-green/15">1 · Pick an entree</span>
              <span className="rounded-full bg-white px-4 py-2 ring-1 ring-brand-green/15">2 · Add a fresh side</span>
              <span className="rounded-full bg-white px-4 py-2 ring-1 ring-brand-green/15">3 · Choose a drink</span>
            </div>
            <Link to="/contact" className="btn-primary mt-8">
              Ask about pricing <ArrowRight className="h-5 w-5" />
            </Link>
          </div>
          <div className="relative min-h-[280px]">
            <img src={IMAGES.produceTable} alt="Fresh daily produce" className="h-full w-full object-cover" />
          </div>
        </div>
      </section>
    </div>
  );
}
