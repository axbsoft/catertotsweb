// Marks a picture that is NOT ours and must be replaced before the site launches.
//
// The owner asked for two pictures from another company's website to stand in
// while a designer makes Cater Tots' own. They show that company's food and
// brands, and it owns them -- so each carries this small tag, and the list of
// what to replace is in WEBSITE.md ("Before launch").
import React from "react";

export default function PlaceholderTag({ className = "" }) {
  return (
    <span className={`pointer-events-none absolute z-10 rounded-full bg-stone-900/75 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white ${className}`} data-testid="placeholder-tag">
      Placeholder image
    </span>
  );
}
