import React from "react";

// Small reusable page header used on inner pages. `mascot` (an image path) puts
// Too at the side of the header on wide screens; most pages leave it out.
//
// The header carries the whole gap down to the page's first content (its bottom
// padding), so that gap is the same on every page. The section that follows must
// not add top padding of its own.
export function PageHero({ eyebrow, title, subtitle, testId, mascot }) {
  return (
    <section className="relative overflow-hidden" data-testid={testId}>
      <div className="absolute -top-24 -left-24 h-72 w-72 animate-blob rounded-full bg-brand-limeLight/40 blur-3xl" />
      <div className="absolute -bottom-32 right-0 h-80 w-80 animate-blob rounded-full bg-brand-lime/20 blur-3xl [animation-delay:-9s]" />
      {/* Fade the colour into the page, so the header has no hard bottom edge for
          whatever comes next to sit across. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-b from-transparent to-brand-cream" />
      {mascot && <img src={mascot} alt="" className="absolute bottom-3 right-[6%] hidden h-44 w-auto animate-bob-slow xl:block 2xl:right-[12%] 2xl:h-52" data-testid="hero-mascot" />}
      <div className="container-x relative pb-14 pt-16 text-center sm:pb-16 sm:pt-20 lg:pb-20 lg:pt-24">
        {eyebrow && <p className="eyebrow animate-fade-up">{eyebrow}</p>}
        <h1 className="mx-auto mt-4 max-w-3xl font-display text-4xl font-black tracking-tight text-stone-900 sm:text-5xl lg:text-6xl animate-fade-up">
          {title}
        </h1>
        {subtitle && (
          <p className="mx-auto mt-5 max-w-2xl text-lg leading-relaxed text-stone-600 animate-fade-up">
            {subtitle}
          </p>
        )}
      </div>
    </section>
  );
}

export function SectionHeading({ eyebrow, title, subtitle, center }) {
  return (
    <div className={`max-w-2xl ${center ? "mx-auto text-center" : ""}`}>
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
        {title}
      </h2>
      {subtitle && <p className="mt-4 text-lg leading-relaxed text-stone-600">{subtitle}</p>}
    </div>
  );
}
