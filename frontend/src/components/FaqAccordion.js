import React, { useState } from "react";
import { ChevronDown } from "lucide-react";

export function FaqAccordion({ items, testId = "faq-list" }) {
  const [open, setOpen] = useState(0);
  return (
    <div className="space-y-3" data-testid={testId}>
      {items.map((f, i) => {
        const isOpen = open === i;
        return (
          <div key={f.q} className="card overflow-hidden">
            <button
              onClick={() => setOpen(isOpen ? -1 : i)}
              className="flex w-full items-center justify-between gap-4 px-6 py-5 text-left"
              aria-expanded={isOpen}
              data-testid={`${testId}-toggle-${i}`}
            >
              <span className="font-display text-base font-bold text-stone-900 sm:text-lg">{f.q}</span>
              <ChevronDown className={`h-5 w-5 shrink-0 text-brand-green transition-transform duration-200 ${isOpen ? "rotate-180" : ""}`} />
            </button>
            {isOpen && (
              <div className="px-6 pb-5 text-sm leading-relaxed text-stone-600 animate-fade-up" data-testid={`${testId}-answer-${i}`}>
                {f.a}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
