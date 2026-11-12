// "What's on the tray": one wide picture of food and brand products, edge to edge.
//
// PLACEHOLDER: the picture is from another company's website, used at the owner's
// request until a designer makes our own. Replace public/art/placeholder-strip.webp
// before launch (see WEBSITE.md) and remove the tag below.
import React from "react";
import PlaceholderTag from "./Placeholder";

export default function GoodStuff() {
  return (
    <section className="pt-20 lg:pt-28" data-testid="good-stuff">
      <div className="container-x text-center" data-reveal>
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
      <div className="relative mt-8 flex justify-center overflow-hidden" data-testid="good-stuff-spread" data-reveal>
        <img src="/art/placeholder-strip.webp" width="1920" height="392" loading="lazy" decoding="async" alt=""
          className="h-auto w-[1100px] max-w-none shrink-0 sm:w-[1400px] xl:w-full xl:max-w-[1920px]" />
        <PlaceholderTag className="bottom-2 right-3" />
      </div>
    </section>
  );
}
