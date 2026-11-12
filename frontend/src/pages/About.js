import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Sparkles, ShieldCheck, Users, MapPin } from "lucide-react";
import { PageHero } from "../components/Shared";
import { IMAGES, CERTIFICATIONS, BRAND } from "../lib/data";
import { useSeo } from "../lib/seo";

const VALUES = [
  {
    icon: Sparkles,
    title: "Simple is Best",
    desc: "Kid palates need accessible comfort food. If it's not kid-friendly, it doesn't get on our menu — served in portions that are right for children.",
  },
  {
    icon: ShieldCheck,
    title: "Commitment to Quality",
    desc: "Strict sanitation, temperature-controlled delivery, and thorough recipe taste-testing. Quality is the backbone of everything we do.",
  },
  {
    icon: Users,
    title: "Community Partnership",
    desc: "We work closely with principals, cafeteria coordinators, and parent associations to make healthy meals an achievable, shared goal.",
  },
];

export default function About() {
  useSeo("About Us", "Founded by parents in 2001, Cater Tots makes nutritious, hassle-free lunches an everyday reality for schools and families across Southern California.");
  return (
    <div data-testid="page-about">
      <PageHero
        eyebrow="About Cater Tots"
        title="Understanding what kids love & what parents want"
        subtitle="Founded by parents in 2001, Cater Tots exists to make nutritious, hassle-free lunches an everyday reality for schools and families across Southern California."
        testId="about-hero"
      />

      {/* STORY */}
      <section className="container-x py-16 lg:py-24">
        <div className="grid gap-14 lg:grid-cols-2 lg:items-center">
          <div className="relative">
            <img src={IMAGES.kidEating} alt="Child enjoying a healthy lunch" className="w-full rounded-5xl border-4 border-white object-cover shadow-soft" />
            <div className="absolute -bottom-6 -right-4 hidden rounded-4xl bg-white p-4 shadow-soft sm:block">
              <img src="/mascot/eating.png" alt="" className="h-24 w-24 object-contain" />
            </div>
          </div>
          <div>
            <p className="eyebrow">Local & Orange County Based</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
              A group effort for growing kids
            </h2>
            <div className="mt-6 space-y-5 text-lg leading-relaxed text-stone-600">
              <p>
                Although we're a full-service caterer, we choose to focus our knowledge and expertise
                on children. We began servicing preschools and private and parochial schools in Orange
                County in 2001 and, through the grace of client referrals, quickly expanded to Riverside,
                San Bernardino, and Los Angeles counties.
              </p>
              <p>
                Good nutrition is only part of living a healthy lifestyle. In addition to providing meals,
                we offer resources for educators, families, and kids — because feeding growing minds takes
                a genuine partnership between the family, the school, and Cater Tots.
              </p>
            </div>
            <div className="mt-8 flex items-center gap-3 rounded-3xl bg-brand-green/5 px-5 py-4 text-brand-greenDark">
              <MapPin className="h-5 w-5 shrink-0" />
              <span className="text-sm font-bold">Serving {BRAND.serviceArea}</span>
            </div>
          </div>
        </div>
      </section>

      {/* QUOTE */}
      <section className="container-x">
        <div className="rounded-5xl bg-brand-greenDark px-8 py-14 text-center text-white sm:px-16">
          <p className="mx-auto max-w-3xl font-display text-2xl font-bold leading-relaxed sm:text-3xl">
            "As parents ourselves, we understand the importance of providing healthy, simple options for
            kids. A healthy meal may seem out of reach at times — but we're here to help."
          </p>
        </div>
      </section>

      {/* VALUES */}
      <section className="container-x py-20 lg:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="eyebrow">What We Stand For</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
            Our commitment, on every tray
          </h2>
        </div>
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {VALUES.map((v) => (
            <div key={v.title} className="card p-8 transition-transform duration-150 hover:-translate-y-1.5 hover:shadow-soft">
              <div className="grid h-14 w-14 place-items-center rounded-2xl bg-brand-lime/25 text-brand-greenDark">
                <v.icon className="h-7 w-7" />
              </div>
              <h3 className="mt-5 font-display text-xl font-bold text-stone-900">{v.title}</h3>
              <p className="mt-3 text-base leading-relaxed text-stone-600">{v.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* CERTS */}
      <section className="container-x pb-20 lg:pb-28">
        <div className="rounded-5xl border border-brand-green/10 bg-white p-10 text-center">
          <p className="eyebrow">Standards & Memberships</p>
          <h2 className="mt-3 font-display text-2xl font-extrabold text-stone-900 sm:text-3xl">
            Held to the highest nutritional standards
          </h2>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-4">
            {CERTIFICATIONS.map((c) => (
              <span key={c} className="rounded-full bg-brand-green/8 px-5 py-2.5 text-sm font-bold text-brand-greenDark ring-1 ring-brand-green/15">
                {c}
              </span>
            ))}
          </div>
          <Link to="/contact" className="btn-primary mt-10">
            Partner with us <ArrowRight className="h-5 w-5" />
          </Link>
        </div>
      </section>
    </div>
  );
}
