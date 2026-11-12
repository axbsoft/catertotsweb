import React from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight, Leaf, ShieldCheck, HeartHandshake, Salad,
  Truck, ChefHat, Sun, AlarmClock, Megaphone,
} from "lucide-react";
import {
  IMAGES, SERVICE_PILLARS, INGREDIENT_HIGHLIGHTS, FAVORITES,
} from "../lib/data";
import { AudienceCTAs, FaqPreview } from "../components/HomeSections";
import Standards from "../components/Standards";
import AppShowcase from "../components/AppShowcase";
import GoodStuff from "../components/GoodStuff";
import Savings from "../components/Savings";
import { useContent } from "../lib/content";
import { money } from "../lib/site";
import { useSeo } from "../lib/seo";

const PILLAR_ICONS = [Truck, Salad, ChefHat, Sun];
const INGREDIENT_ICONS = [Leaf, ShieldCheck, HeartHandshake, Salad];

// A wavy edge in the page's own colour, laid over the top (or, turned round, the
// bottom) of a coloured band so the band does not start on a hard line.
function Wave({ className = "" }) {
  return (
    <svg viewBox="0 0 1440 48" preserveAspectRatio="none" aria-hidden="true" className={`pointer-events-none absolute inset-x-0 h-7 w-full text-brand-cream sm:h-10 ${className}`}>
      <path fill="currentColor" d="M0 0h1440v18c-90 22-180 26-270 12S990 2 900 12s-180 34-270 26S450 6 360 10 180 40 90 34 30 22 0 18z" />
    </svg>
  );
}

export default function Home() {
  useSeo("", "Healthy school lunch delivery and onsite cafeteria management across Orange County since 2001. Kid-tested, dietitian-approved meals made fresh every day.");
  const emergency = useContent("emergency");
  const notice = useContent("notice");
  const showNotice = notice.enabled && (notice.title || notice.text);
  return (
    <div data-testid="page-home">
      {/* HERO */}
      <section className="relative overflow-hidden">
        <div className="absolute -top-32 -right-24 h-96 w-96 animate-blob rounded-full bg-brand-limeLight/40 blur-3xl" />
        <div className="absolute top-40 -left-32 h-80 w-80 animate-blob rounded-full bg-brand-lime/20 blur-3xl [animation-delay:-9s]" />
        <div className="container-x relative grid items-center gap-12 py-14 lg:grid-cols-2 lg:py-20">
          <div className="animate-fade-up">
            <span className="inline-flex items-center gap-2 rounded-full border border-brand-green/20 bg-white px-4 py-2 text-xs font-black uppercase tracking-widest text-brand-greenDark shadow-sticker">
              <Sun className="h-4 w-4 text-brand-amber" /> OC Local • Hormone-Free • Since 2001
            </span>
            <h1 className="mt-6 font-display text-5xl font-black leading-[1.02] tracking-tight text-stone-900 sm:text-6xl lg:text-7xl">
              Great meals for <span className="text-brand-green">growing</span>{" "}
              <span className="relative whitespace-nowrap text-brand-red">minds
                <svg className="absolute -bottom-2 left-0 w-full" height="10" viewBox="0 0 200 10" fill="none">
                  <path d="M2 7C50 2 150 2 198 7" stroke="#8FCB3F" strokeWidth="4" strokeLinecap="round" />
                </svg>
              </span>
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-relaxed text-stone-600">
              Healthy, kid-tested, parent-approved school lunch delivery and onsite cafeteria
              management across Orange County preschools and private schools.
            </p>
            <div className="mt-8 flex flex-wrap gap-4">
              <Link to="/menus" className="btn-primary" data-testid="hero-cta-explore-menus">
                Explore Our Menus <ArrowRight className="h-5 w-5" />
              </Link>
              <Link to="/our-dietitian" className="btn-ghost" data-testid="hero-cta-meet-dietitian">
                Meet Our Dietitian
              </Link>
            </div>
            <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-3 text-sm font-semibold text-stone-500">
              <span className="flex items-center gap-2"><Leaf className="h-4 w-4 text-brand-green" /> Farm-fresh daily</span>
              <span className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-brand-green" /> USDA guidelines</span>
              <span className="flex items-center gap-2"><HeartHandshake className="h-4 w-4 text-brand-green" /> Dietitian approved</span>
            </div>
          </div>

          <div className="relative animate-pop-in">
            <div className="overflow-hidden rounded-5xl border-4 border-white shadow-soft">
              <img src={IMAGES.heroKids} alt="Kids enjoying healthy school lunch" className="h-[420px] w-full object-cover lg:h-[520px]" />
            </div>
            <div className="absolute -bottom-6 -left-6 hidden animate-bob rounded-4xl bg-white p-4 shadow-soft sm:block">
              <img src="/mascot/lunchbox.png" alt="" className="h-20 w-20 object-contain" />
            </div>
            <div className="absolute -top-5 right-6 rotate-3 animate-wiggle rounded-2xl bg-brand-red px-4 py-2 text-sm font-black text-white shadow-sticker">
              Kid Approved! ★
            </div>
          </div>
        </div>
      </section>

      {/* CALLOUT STRIP */}
      <section className="container-x -mt-2">
        <div className={`grid gap-5 ${showNotice ? "md:grid-cols-2" : ""}`} data-stagger>
          <div className="card flex items-start gap-4 p-6 shadow-sm" data-testid="emergency-banner-alert">
            <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-red/10 text-brand-red">
              <AlarmClock className="h-6 w-6 animate-wiggle" />
            </div>
            <div>
              <h3 className="font-display text-lg font-bold text-stone-900">Forgot to order lunch?</h3>
              <p className="mt-1 text-sm text-stone-600">
                Emergency meals are available at <strong>{money(emergency.price)}/meal</strong> — order in the app any time from 9:01 AM until 11:30 PM the day prior to service.
              </p>
              <Link to="/menus?category=emergency-meal" className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-brand-red hover:underline" data-testid="emergency-banner-link">
                See the emergency meal <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
          {/* The notice: staff change it through the year, or switch it off, in the
              back end. It is not written here, so it cannot go out of date. */}
          {showNotice && (
            <div className="card flex items-start gap-4 p-6 shadow-sm" data-testid="home-notice">
              <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-brand-green/10 text-brand-green">
                <Megaphone className="h-6 w-6" />
              </div>
              <div>
                {notice.title && <h3 className="font-display text-lg font-bold text-stone-900">{notice.title}</h3>}
                {notice.text && <p className="mt-1 text-sm text-stone-600">{notice.text}</p>}
                {notice.link_label && notice.link_url && (/^\/(?![/\\])/.test(notice.link_url)
                  ? <Link to={notice.link_url} className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-brand-green hover:underline" data-testid="home-notice-link">{notice.link_label} <ArrowRight className="h-4 w-4" /></Link>
                  : <a href={notice.link_url} className="mt-2 inline-flex items-center gap-1 text-sm font-bold text-brand-green hover:underline" data-testid="home-notice-link">{notice.link_label} <ArrowRight className="h-4 w-4" /></a>)}
              </div>
            </div>
          )}
        </div>
      </section>

      <AppShowcase />
      <GoodStuff />

      {/* WHO WE ARE / SERVICES */}
      <section className="container-x py-20 lg:py-28">
        <div className="grid gap-14 lg:grid-cols-2 lg:items-center">
          <div className="relative order-2 lg:order-1" data-reveal="left">
            {/* Our mascot with a lunch: assembled from our own photos, a stand-in until
                a designer makes the final artwork (public/art/mascot-tray.webp). */}
            <img src="/art/mascot-tray.webp" alt="Too, the Cater Tots chef, with a salad, fresh melon and organic milk" width="900" height="1060" loading="lazy" decoding="async" className="mx-auto h-auto w-full max-w-md" />
            <div className="absolute bottom-2 right-2 rounded-3xl bg-brand-green px-5 py-4 text-white shadow-soft sm:right-8">
              <p className="font-display text-3xl font-black leading-none">24+</p>
              <p className="text-xs font-semibold uppercase tracking-widest">Years serving OC kids</p>
            </div>
          </div>
          <div className="order-1 lg:order-2" data-reveal="right">
            <p className="eyebrow">Who We Are</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
              Wholesome meals crafted with a parent's heart
            </h2>
            <p className="mt-5 text-lg leading-relaxed text-stone-600">
              As parents ourselves, we understand how demanding life can be. Cater Tots steps in
              to provide customized hot and cold lunches kids actually want to eat — with entrees,
              farm-fresh sides, and hormone-free drinks. We keep it simple, just the way your kids like it.
            </p>
            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              {SERVICE_PILLARS.map((p, i) => {
                const Icon = PILLAR_ICONS[i];
                return (
                  <div key={p.title} className="rounded-3xl bg-white p-5 border border-brand-green/10 transition-transform duration-150 hover:-translate-y-1">
                    <Icon className="h-6 w-6 text-brand-green" />
                    <h3 className="mt-3 font-display text-base font-bold text-stone-900">{p.title}</h3>
                    <p className="mt-1 text-sm text-stone-600">{p.desc}</p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* INGREDIENTS */}
      <section className="pattern-food relative overflow-hidden bg-brand-greenDark py-24 text-white lg:py-32" data-testid="ingredients">
        <div className="absolute -top-20 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-brand-lime/20 blur-3xl" />
        <Wave className="top-0" />
        <Wave className="bottom-0 rotate-180" />
        {/* Too, with the day's vegetables, in the corner on wide screens. */}
        <img src="/mascot/veggies.png" alt="" width="800" height="974" loading="lazy" decoding="async" className="absolute bottom-3 right-[4%] hidden h-28 w-auto animate-bob-slow xl:block" data-testid="mascot-ingredients" />
        <div className="container-x relative">
          <div className="mx-auto max-w-2xl text-center" data-reveal>
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-brand-lime">Our Ingredients</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              Farm-fresh produce, delivered daily
            </h2>
            <p className="mt-4 text-lg leading-relaxed text-white/80">
              Meeting your child's nutritional needs is at the forefront of what we do. We only
              purchase from reputable, USDA-approved suppliers and rate every ingredient with our dietitian.
            </p>
          </div>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4" data-stagger>
            {INGREDIENT_HIGHLIGHTS.map((h, i) => {
              const Icon = INGREDIENT_ICONS[i];
              return (
                <div key={h.title} className="rounded-4xl bg-white/10 p-6 backdrop-blur-sm ring-1 ring-white/15 transition-transform duration-150 hover:-translate-y-1">
                  <div className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-lime text-brand-greenDark">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 font-display text-lg font-bold">{h.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-white/75">{h.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* FAVORITES */}
      <section className="container-x py-20 lg:py-28">
        <div className="flex flex-col items-end justify-between gap-6 sm:flex-row" data-reveal>
          <div className="max-w-xl">
            <p className="eyebrow">Kid Approved</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
              Picky-eater tested, kid-approved favorites
            </h2>
          </div>
          <Link to="/menus" className="btn-ghost !py-3 !px-6 shrink-0">
            See full menu <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <div className="mt-12 grid gap-6 sm:grid-cols-2 lg:grid-cols-3" data-stagger>
          {FAVORITES.map((f) => (
            <div
              key={f.name}
              className="group card overflow-hidden shadow-sm transition-transform duration-200 hover:-translate-y-1.5 hover:shadow-soft"
              data-testid="favorite-card"
            >
              <div className="relative overflow-hidden bg-brand-cream">
                <img
                  src={f.img}
                  alt={f.name}
                  loading="lazy"
                  decoding="async"
                  width="800"
                  height="800"
                  className={`w-full object-cover transition-transform duration-500 group-hover:scale-105 h-56`}
                />
                <span className="absolute left-4 top-4 rounded-full bg-white/95 px-3 py-1 text-xs font-black uppercase tracking-wide text-brand-greenDark shadow-sticker">
                  {f.tag}
                </span>
              </div>
              <div className="p-6">
                <h3 className="font-display text-xl font-bold text-stone-900">{f.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-stone-600">{f.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>


      <Savings />

      {/* DIETITIAN TEASER */}
      <section className="container-x pb-20 lg:pb-28">
        <div className="relative overflow-hidden rounded-5xl bg-brand-cream ring-1 ring-brand-green/15" data-reveal>
          <div className="grid gap-8 lg:grid-cols-2 lg:items-center">
            <div className="p-8 sm:p-12 lg:p-16">
              <p className="eyebrow">Our Dietitian</p>
              <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
                Nutrition backed by science & taste
              </h2>
              <blockquote className="mt-6 border-l-4 border-brand-lime pl-5 text-lg italic leading-relaxed text-stone-700">
                "Healthy food should taste delicious. Combining the foods kids love with the
                nutrition parents expect is how we build lifelong wellness."
              </blockquote>
              <p className="mt-5 font-display text-lg font-bold text-brand-greenDark">— April Murray, RD</p>
              <Link to="/our-dietitian" className="btn-primary mt-8">
                Learn about April <ArrowRight className="h-5 w-5" />
              </Link>
            </div>
            <div className="relative h-full min-h-[320px]">
              <img src={IMAGES.dietitian} alt="Registered Dietitian April Murray" className="h-full w-full object-cover" />
            </div>
          </div>
        </div>
      </section>

      <AudienceCTAs />
      <FaqPreview />

      <section className="container-x" data-reveal>
        <Standards />
      </section>
    </div>
  );
}
