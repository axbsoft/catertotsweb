import React from "react";

// Small reusable page header used on inner pages.
export function PageHero({ eyebrow, title, subtitle, testId }) {
  return (
    <section className="relative overflow-hidden dot-grid" data-testid={testId}>
      <div className="absolute -top-24 -left-24 h-72 w-72 rounded-full bg-brand-limeLight/40 blur-3xl" />
      <div className="absolute -bottom-32 right-0 h-80 w-80 rounded-full bg-brand-lime/20 blur-3xl" />
      {/* Fade the pattern into the page, so the header has no hard bottom edge for
          whatever comes next to sit across. */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-28 bg-gradient-to-b from-transparent to-brand-cream" />
      <div className="container-x relative pb-12 pt-16 text-center sm:pb-14 sm:pt-20 lg:pb-16 lg:pt-24">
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
