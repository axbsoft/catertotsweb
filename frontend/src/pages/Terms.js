import React from "react";
import { PageHero } from "../components/Shared";
import { BRAND } from "../lib/data";
import { useSeo } from "../lib/seo";

// Carried over word for word from the Terms page of the previous site, which is
// what applies to orders placed in the ordering system. The last section is new: it
// covers the forms on this website.
const SECTIONS = [
  { h: "Delivery policy", p: "Meals will be delivered in accordance with purchasing requests and payment." },
  { h: "Return / refund policy", p: `No refunds or returns. Cancellation of orders must be made no later than 3 business days prior to delivery by contacting Cater Tots at ${BRAND.phone}.` },
  { h: "Privacy", p: "We respect the privacy of all our customers. We use your email address to notify you of changes and updates only. We assure you your address will not be made available to other companies. We maintain a high level of security to protect your privacy at all times." },
  { h: "Forms on this website", p: "When you send us a message or an order request through this website, we keep the details you enter — such as your name, email, phone number, school and your child's name — so that we can reply and fulfil the request. We do not sell or share them, and no card details are collected on this website." },
];

export default function Terms() {
  useSeo("Terms & Privacy", "Cater Tots delivery, cancellation and privacy terms.");
  return (
    <div data-testid="page-terms">
      <PageHero eyebrow="The fine print" title="Terms & privacy" testId="terms-hero" />
      <section className="container-x max-w-3xl pb-8">
        <div className="card space-y-8 p-8 sm:p-12">
          {SECTIONS.map((s) => (
            <div key={s.h}>
              <h2 className="font-display text-xl font-extrabold text-stone-900">{s.h}</h2>
              <p className="mt-3 leading-relaxed text-stone-700">{s.p}</p>
            </div>
          ))}
          <p className="border-t border-brand-green/10 pt-6 text-sm text-stone-500">
            Questions? Call {BRAND.phone} or email <a className="font-semibold text-brand-green" href={`mailto:${BRAND.email}`}>{BRAND.email}</a>.
          </p>
        </div>
      </section>
    </div>
  );
}
