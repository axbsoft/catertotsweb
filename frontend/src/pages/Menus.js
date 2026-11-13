import React, { useEffect, useRef } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlarmClock, ArrowRight, Check, Utensils } from "lucide-react";
import { PageHero } from "../components/Shared";
import { useContent } from "../lib/content";
import { mediaUrl } from "../lib/api";
import { useSeo } from "../lib/seo";
import { EMERGENCY_WINDOW, ORDER_SITE, money } from "../lib/site";

// The Build-a-Lunch picture: one of each choice, cut out of our own menu photos.
const LUNCH_PARTS = [
  { label: "Entrée", img: "/art/lunch-entree.webp", alt: "Teriyaki chicken bowl" },
  { label: "Side", img: "/art/lunch-side.webp", alt: "Orange slices" },
  { label: "Drink", img: "/art/lunch-drink.webp", alt: "Organic milk" },
];

// The emergency meal is a tab of its own beside the menu categories.
const EMERGENCY = "emergency-meal";

function EmergencyMeal({ cfg, dishes }) {
  // Show the dish's photo when this month's entrée is on the menu. Compared loosely,
  // so "Mac & Cheese" finds "Macaroni & Cheese".
  const plain = (s) => (s || "").toLowerCase().replace(/macaroni/g, "mac").replace(/\band\b/g, "").replace(/[^a-z0-9]/g, "");
  const photo = (name) => dishes.find((d) => plain(d.name) === plain(name))?.img;
  const entrees = [
    { kind: "Vegetarian", name: cfg.vegetarian_option },
    { kind: "Non-vegetarian", name: cfg.non_vegetarian_option },
  ].filter((e) => e.name);
  return (
    <section className="container-x py-12" data-testid="menu-emergency">
      <div className="grid gap-6 lg:grid-cols-5">
        <div className="card p-7 shadow-sm sm:p-10 lg:col-span-3">
          <div className="flex flex-wrap items-center gap-3">
            <span className="grid h-11 w-11 place-items-center rounded-2xl bg-brand-red/10 text-brand-red"><AlarmClock className="h-5 w-5" /></span>
            <div className="mr-auto">
              <p className="eyebrow !text-brand-red">Forgot to order?</p>
              <h2 className="font-display text-2xl font-extrabold text-stone-900 sm:text-3xl">Emergency Meal</h2>
            </div>
            <span className="rounded-full bg-brand-red px-4 py-2 font-display text-base font-black text-white" data-testid="emergency-price">{money(cfg.price)} <span className="text-xs font-bold opacity-80">per meal</span></span>
          </div>
          <p className="mt-6 text-lg leading-relaxed text-stone-700" data-testid="emergency-window">{cfg.ordering_window || EMERGENCY_WINDOW}</p>
          <ul className="mt-6 space-y-2.5 text-stone-600">
            {[
              "One hot entrée — vegetarian or non-vegetarian — in a regular portion.",
              "Apples (sliced or whole), carrot sticks and a water.",
              "Delivered only on days your school has Cater Tots service.",
            ].map((line) => (
              <li key={line} className="flex items-start gap-2.5"><Check className="mt-1 h-4 w-4 shrink-0 text-brand-green" />{line}</li>
            ))}
          </ul>
          {cfg.note && <p className="mt-5 rounded-2xl bg-brand-amber/10 p-4 text-sm text-stone-700">{cfg.note}</p>}
          <a href={ORDER_SITE.signIn} className="btn-red mt-8" data-testid="emergency-order-link">Order in the app <ArrowRight className="h-5 w-5" /></a>
        </div>
        <div className="lg:col-span-2">
          <h3 className="font-display text-lg font-bold text-stone-900">This month's entrées</h3>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-1" data-testid="emergency-entrees">
            {entrees.map((e) => (
              <div key={e.kind} className="card flex items-center gap-4 overflow-hidden p-3 shadow-sm">
                {photo(e.name)
                  ? <img src={mediaUrl(photo(e.name))} alt="" loading="lazy" className="h-20 w-20 shrink-0 rounded-3xl object-cover" />
                  : <span className="grid h-20 w-20 shrink-0 place-items-center rounded-3xl bg-brand-lime/25 text-brand-greenDark"><Utensils className="h-7 w-7" /></span>}
                <div>
                  <p className="text-xs font-black uppercase tracking-wider text-brand-green">{e.kind}</p>
                  <p className="mt-0.5 font-display text-lg font-bold leading-snug text-stone-900">{e.name}</p>
                </div>
              </div>
            ))}
            {entrees.length === 0 && <p className="text-sm text-stone-500">This month's entrées will be posted shortly.</p>}
          </div>
        </div>
      </div>
    </section>
  );
}

export default function Menus() {
  useSeo("Menus", "Browse the Cater Tots school lunch menu: hot entrées, soups and salads, sandwiches and wraps, cold entrées, fresh sides and drinks — plus the emergency meal for when you forget to order.");
  // Staff can hide a dish without deleting it; hidden dishes never reach the page.
  const MENU_CATEGORIES = useContent("menu").categories
    .map((c) => ({ ...c, items: c.items.filter((i) => !i.hidden) }))
    .filter((c) => c.items.length > 0);
  // The chosen category lives in the address (/menus?category=sides) so it can be
  // linked to, and so the previous site's category pages have somewhere to land.
  const [params, setParams] = useSearchParams();
  const emergency = useContent("emergency");
  const onEmergency = emergency.enabled && params.get("category") === EMERGENCY;
  const category = MENU_CATEGORIES.find((c) => c.id === params.get("category")) || MENU_CATEGORIES[0];
  const active = onEmergency ? EMERGENCY : category ? category.id : "";
  const setActive = (id) => setParams({ category: id }, { replace: true, preventScrollReset: true });
  // Arriving from a link to the emergency meal (the home page, the footer): bring
  // the tabs to the top so the answer is on screen, not below the page header.
  const tabs = useRef(null);
  const arrivedOnEmergency = useRef(onEmergency);
  useEffect(() => { if (arrivedOnEmergency.current) tabs.current?.scrollIntoView({ block: "start" }); }, []);
  if (!category) return <div className="container-x py-24 text-center text-stone-500">Our menu is being updated — please check back shortly.</div>;

  return (
    <div data-testid="page-menus">
      <PageHero
        eyebrow="Our Menus"
        title="Nutritious menus built for every appetite"
        subtitle="Every meal includes an entree, a fresh farm-direct side, and a beverage of choice. Explore our certified, kid-tested offerings below."
        testId="menus-hero"
        mascot="/mascot/menu.webp"
      />

      {/* FILTER TABS */}
      <section className="container-x scroll-mt-24" ref={tabs}>
        <div className="flex flex-wrap justify-center gap-2" data-testid="menu-category-filters">
          {MENU_CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setActive(c.id)}
              data-testid={`menu-category-filter-${c.id}`}
              className={`rounded-full px-4 py-2.5 text-sm font-bold transition-all duration-150 ${
                active === c.id
                  ? "bg-brand-green text-white shadow-soft"
                  : "bg-white text-stone-600 ring-1 ring-brand-green/15 hover:ring-brand-green/40"
              }`}
            >
              {c.name} <span className="ml-1 text-xs font-black opacity-60">{c.items.length}</span>
            </button>
          ))}
          {emergency.enabled && (
            <button
              onClick={() => setActive(EMERGENCY)}
              data-testid={`menu-category-filter-${EMERGENCY}`}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-bold transition-all duration-150 ${
                active === EMERGENCY
                  ? "bg-brand-red text-white shadow-soft"
                  : "bg-white text-brand-red ring-1 ring-brand-red/25 hover:ring-brand-red/50"
              }`}
            >
              <AlarmClock className="h-4 w-4" /> Emergency Meal
            </button>
          )}
        </div>
      </section>

      {onEmergency ? <EmergencyMeal cfg={emergency} dishes={MENU_CATEGORIES.flatMap((c) => c.items)} /> : (
      /* ITEMS */
      <section className="container-x py-12">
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
      )}

      {/* MEAL BUILDER NOTE */}
      <section className="container-x pb-8">
        <div className="grid overflow-hidden rounded-5xl bg-brand-cream ring-1 ring-brand-green/15 lg:grid-cols-2" data-reveal>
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
          {/* The three choices, in our own food: an entrée, a side and a drink. */}
          <div className="flex items-center justify-center bg-brand-limeLight/35 p-6 sm:p-10" data-testid="build-a-lunch-picture">
            <ol className="flex w-full max-w-lg items-stretch justify-center gap-2 sm:gap-3">
              {LUNCH_PARTS.map((part, i) => (
                <React.Fragment key={part.label}>
                  {i > 0 && <li aria-hidden="true" className="flex items-center font-display text-2xl font-black text-brand-green sm:text-3xl">+</li>}
                  <li className="flex min-w-0 flex-1 flex-col items-center rounded-4xl bg-white p-3 text-center shadow-sm ring-1 ring-brand-green/10 sm:p-4">
                    <img src={part.img} alt={part.alt} width="480" height="480" loading="lazy" decoding="async" className="aspect-square w-full object-contain" />
                    <span className="mt-2 text-[11px] font-black uppercase tracking-wider text-brand-green">{i + 1} · {part.label}</span>
                  </li>
                </React.Fragment>
              ))}
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}
