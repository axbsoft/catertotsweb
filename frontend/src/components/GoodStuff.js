// "What's on the tray": one wide picture of our own dishes, sides and the brand
// products on our menu, running edge to edge.
//
// The picture (public/art/tray-strip.webp) is assembled from Cater Tots' own menu
// photos, cut out from their backgrounds. It is a stand-in until a designer makes
// the final artwork: replace that one file to change it. Only show food and brands
// that are actually served.
import React from "react";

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
      {/* Wider than a phone on purpose, and centred: small screens see the middle of
          the spread at a readable size instead of the whole of it shrunk. */}
      <div className="mt-8 flex justify-center overflow-hidden" data-testid="good-stuff-spread">
        <img src="/art/tray-strip.webp" width="2880" height="700" loading="lazy" decoding="async"
          alt="Cater Tots lunches, fresh fruit and vegetables, with Horizon Organic milk, Honest Kids juice and Cinnamon Toast Crunch"
          className="h-auto w-[1100px] max-w-none shrink-0 sm:w-[1400px] xl:w-full xl:max-w-[1920px]" />
      </div>
    </section>
  );
}
