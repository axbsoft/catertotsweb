import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, GraduationCap, Newspaper, Apple, Leaf, Salad, HeartPulse } from "lucide-react";
import { PageHero } from "../components/Shared";
import { IMAGES } from "../lib/data";
import { useSeo } from "../lib/seo";

const STANDARDS = [
  { icon: Apple, title: "Real Food First", desc: "Eliminating artificial dyes, nitrates, and high-fructose corn syrup from school trays." },
  { icon: Leaf, title: "Whole Grain Goodness", desc: "White-wheat spaghetti, whole grain slider buns, and high-fiber wraps that kids adore." },
  { icon: Salad, title: "Farm-to-Tray Produce", desc: "Daily fresh seasonal fruit & vegetable portions meeting strict USDA MyPlate guidelines." },
  { icon: HeartPulse, title: "Dietary Sensitivity", desc: "Carefully labeled vegetarian, dairy-conscious, and allergen-friendly substitutions." },
];

export default function Dietitian() {
  useSeo("Our Dietitian", "Meet April Murray, the Registered Dietitian who reviews every Cater Tots recipe and menu.");
  return (
    <div data-testid="page-our-dietitian">
      <PageHero
        eyebrow="Our Dietitian"
        title="Combining the foods kids love with the nutrition parents expect"
        subtitle="Meet April Murray, MS, RD — the Registered Dietitian who helps shape every Cater Tots menu and recipe."
        testId="dietitian-hero"
      />

      {/* BIO */}
      <section className="container-x py-16 lg:py-20" data-testid="dietitian-bio-section">
        <div className="grid gap-14 lg:grid-cols-5 lg:items-start">
          <div className="lg:col-span-2">
            <div className="sticky top-24">
              <img src={IMAGES.dietitian} alt="April Murray, Registered Dietitian" className="w-full rounded-5xl border-4 border-white object-cover shadow-soft" />
              <div className="mt-5 rounded-4xl bg-brand-green px-6 py-5 text-white">
                <p className="font-display text-2xl font-black">April Murray</p>
                <p className="text-sm font-semibold text-brand-limeLight">MS, RD · Registered Dietitian</p>
                <p className="mt-2 text-sm text-white/80">Founder, Orange County Nutrition Coaching</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-3">
            <div className="space-y-6 text-lg leading-relaxed text-stone-700">
              <p>
                April Murray is a renowned Registered Dietitian who practices and preaches that healthy
                food must taste delicious. Her passion for nutrition led her to found Orange County
                Nutrition Coaching. In working with April, you learn to appreciate food in a whole new way.
              </p>
              <p>
                An in-demand health expert, April's articles and interviews have appeared in the
                <em> Los Angeles Register</em>, <em>OC Family Magazine</em>, and more. She earned her
                Bachelor of Science in Clinical Nutrition at the University of California, Davis, and
                completed her Dietetic Program at Stony Brook University in New York.
              </p>
              <p>
                With a love for cooking, April founded <em>The Thin Kitchen</em>, a popular nutrition and
                recipe blog. She has consulted for food and beverage companies, restaurants, and school
                food service programs — modifying recipes and creating healthier menu options.
              </p>
              <p>
                When she's not at work or in the kitchen, April enjoys spending time on the beach with her
                miniature Australian Shepherd.
              </p>
            </div>

            <div className="mt-8 grid gap-4 sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-3xl bg-brand-green/5 p-5">
                <GraduationCap className="mt-0.5 h-6 w-6 shrink-0 text-brand-green" />
                <div>
                  <p className="font-display font-bold text-stone-900">Education</p>
                  <p className="text-sm text-stone-600">B.S. Clinical Nutrition, UC Davis · Dietetic Program, Stony Brook University</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-3xl bg-brand-green/5 p-5">
                <Newspaper className="mt-0.5 h-6 w-6 shrink-0 text-brand-green" />
                <div>
                  <p className="font-display font-bold text-stone-900">Featured In</p>
                  <p className="text-sm text-stone-600">Los Angeles Register · OC Family Magazine · SoCal health broadcasts</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* STANDARDS */}
      <section className="relative overflow-hidden bg-brand-greenDark py-20 text-white lg:py-24">
        <div className="absolute -bottom-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-brand-lime/20 blur-3xl" />
        <div className="container-x relative">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-[11px] font-black uppercase tracking-[0.22em] text-brand-lime">Nutrition Philosophy</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight sm:text-4xl">
              How April keeps meals both healthy and beloved
            </h2>
          </div>
          <div className="mt-14 grid gap-5 sm:grid-cols-2 lg:grid-cols-4" data-stagger>
            {STANDARDS.map((s) => (
              <div key={s.title} className="rounded-4xl bg-white/10 p-6 ring-1 ring-white/15 transition-transform duration-150 hover:-translate-y-1">
                <div className="grid h-12 w-12 place-items-center rounded-2xl bg-brand-lime text-brand-greenDark">
                  <s.icon className="h-6 w-6" />
                </div>
                <h3 className="mt-4 font-display text-lg font-bold">{s.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-white/75">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="container-x py-20">
        <div className="rounded-5xl border border-brand-green/10 bg-brand-cream p-10 text-center sm:p-14">
          <h2 className="mx-auto max-w-2xl font-display text-2xl font-extrabold text-stone-900 sm:text-3xl">
            Have a dietary question or food allergy inquiry?
          </h2>
          <p className="mx-auto mt-4 max-w-xl text-lg text-stone-600">
            April's team collaborates directly with school families to keep every meal safe and satisfying.
          </p>
          <Link to="/contact" className="btn-primary mt-8">
            Contact our team <ArrowRight className="h-5 w-5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
