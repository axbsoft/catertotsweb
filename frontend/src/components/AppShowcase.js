// How ordering works, shown with real screens from the app.
//
// The website takes no orders: this section explains the three steps and sends
// parents to the app. The screens are screenshots of the app with sample data (a
// made-up family and school) and no prices; they live in public/app/.
import React from "react";
import { ArrowRight, LogIn } from "lucide-react";
import { ORDER_SITE } from "../lib/site";

const STEPS = [
  { title: "Register and add your child", text: "Create your account in the app, choose your school, and add each child with their grade and any allergies." },
  { title: "Plan the week", text: "For each school day, pick an entrée, up to two sides and a drink. Every dish is shown with its photo." },
  { title: "We cook and deliver", text: "Lunch is made fresh and delivered to your child's school, labelled with their name." },
];

const SCREENS = [
  { src: "/app/pick-an-entree.webp", alt: "Choosing an entrée for Monday's lunch in the Cater Tots app" },
  { src: "/app/plan-the-week.webp", alt: "The week's lunch planner in the Cater Tots app" },
  { src: "/app/nutrition-report.webp", alt: "A child's lunch and nutrition report in the Cater Tots app" },
];

function Phone({ screen, className = "" }) {
  return (
    <div className={`shrink-0 overflow-hidden rounded-[2rem] border-[6px] border-stone-900 bg-stone-900 shadow-soft ${className}`}>
      <img src={screen.src} alt={screen.alt} width="585" height="1266" loading="lazy" decoding="async" className="block h-auto w-full rounded-[1.6rem]" />
    </div>
  );
}

export default function AppShowcase() {
  return (
    <section className="container-x pt-20 lg:pt-28" data-testid="how-it-works">
      <div className="pattern-food-green relative grid items-center gap-12 overflow-hidden rounded-5xl bg-brand-limeLight/30 px-6 py-12 ring-1 ring-brand-green/10 sm:px-10 lg:grid-cols-2 lg:gap-8 lg:py-16 lg:pl-14 lg:pr-6">
        <div className="relative" data-reveal="left">
          <p className="eyebrow">How it works</p>
          <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
            Lunch for the week, planned in minutes
          </h2>
          <ol className="mt-8 space-y-6">
            {STEPS.map((s, i) => (
              <li key={s.title} className="flex gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-brand-green font-display text-lg font-black text-white">{i + 1}</span>
                <div>
                  <h3 className="font-display text-lg font-bold text-stone-900">{s.title}</h3>
                  <p className="mt-1 leading-relaxed text-stone-600">{s.text}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="mt-9 flex flex-wrap items-center gap-3">
            <a href={ORDER_SITE.register} className="btn-red" data-testid="how-register">Register <ArrowRight className="h-5 w-5" /></a>
            <a href={ORDER_SITE.signIn} className="btn-ghost" data-testid="how-sign-in"><LogIn className="h-5 w-5" /> Sign In</a>
          </div>
        </div>

        {/* Three screens: the middle one forward, the others tucked behind it. On a
            phone they sit in a row that scrolls sideways inside the card. */}
        <div className="relative -mx-6 flex items-center gap-4 overflow-x-auto px-6 pb-2 sm:mx-0 sm:justify-center sm:gap-0 sm:overflow-visible sm:px-0 sm:pb-0" data-testid="app-screens" data-reveal="right">
          <Phone screen={SCREENS[0]} className="w-[62%] max-w-[230px] sm:w-[32%] sm:translate-x-6 sm:-rotate-6 sm:animate-bob-slow sm:opacity-95 sm:[animation-delay:-2s]" />
          <Phone screen={SCREENS[1]} className="relative z-10 w-[62%] max-w-[250px] sm:w-[38%] sm:animate-bob" />
          <Phone screen={SCREENS[2]} className="w-[62%] max-w-[230px] sm:w-[32%] sm:-translate-x-6 sm:rotate-6 sm:animate-bob-slow sm:opacity-95 sm:[animation-delay:-4s]" />
        </div>
      </div>
    </section>
  );
}
