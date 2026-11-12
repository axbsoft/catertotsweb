// Family Trays and Birthday Treat: what each one is, what it costs and the rules.
//
// These pages inform; they take no orders and no payment. All ordering is in the
// app, so each page ends with a button that goes there. (The emergency meal lives
// on the Menus page, as a tab of its own.)
import React from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { PageHero } from "../components/Shared";
import { useContent } from "../lib/content";
import { BRAND } from "../lib/data";
import { DOCS, ORDER_SITE, money } from "../lib/site";
import { useSeo } from "../lib/seo";

function Unavailable({ title }) {
  return (
    <div className="container-x py-24 text-center" data-testid="order-page-off">
      <h1 className="font-display text-3xl font-extrabold text-stone-900">{title} aren't available right now</h1>
      <p className="mt-3 text-stone-600">Please call us at {BRAND.phone} and we'll help you directly.</p>
      <Link to="/contact" className="btn-primary mt-8">Contact us</Link>
    </div>
  );
}

function OrderInApp({ testId }) {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-x-5 gap-y-3">
      <a href={ORDER_SITE.signIn} className="btn-primary" data-testid={testId}>Order in the app <ArrowRight className="h-5 w-5" /></a>
      <a href={ORDER_SITE.register} className="text-sm font-bold text-brand-green hover:underline">New here? Register</a>
    </div>
  );
}

// --------------------------------------------------------- Family trays ----
export function FamilyTrays() {
  const cfg = useContent("order_pages").family_trays;
  useSeo("Family Dinner Trays", "Weekly rotating family dinner trays that feed 4 to 6, ordered in the Cater Tots app.");
  if (!cfg.enabled) return <Unavailable title="Family trays" />;
  const days = cfg.days.filter((d) => d.options.length > 0);

  return (
    <div data-testid="page-family-trays">
      <PageHero eyebrow="Dinner, sorted" title="Family dinner trays" subtitle={`Take the guesswork out of dinner. Each tray feeds 4 to 6 — ${money(cfg.price)}.`} testId="trays-hero" />
      <section className="container-x grid gap-6 lg:grid-cols-5">
        <div className="card p-7 shadow-sm sm:p-8 lg:col-span-2">
          <h2 className="font-display text-xl font-bold text-stone-900">What's in a tray</h2>
          <ul className="mt-4 space-y-3 leading-relaxed text-stone-600">
            <li><strong>Protein (meat / main):</strong> 6–8 oz per person.</li>
            <li><strong>Sides (rice / pasta / veg):</strong> 5–8 oz per person.</li>
            <li><strong>Dessert</strong> of choice.</li>
            <li>The menu rotates each week.</li>
            <li>Order between <strong>9 AM and 11:30 PM</strong> the day before, for delivery the following service morning.</li>
          </ul>
          {cfg.note && <p className="mt-5 rounded-2xl bg-brand-amber/10 p-4 text-sm text-stone-700">{cfg.note}</p>}
          <OrderInApp testId="trays-order-link" />
        </div>
        <div className="card p-7 shadow-sm sm:p-8 lg:col-span-3" data-testid="trays-week">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-display text-xl font-bold text-stone-900">This week's menu</h2>
            <p className="font-display text-lg font-black text-brand-greenDark" data-testid="trays-price">{money(cfg.price)} <span className="text-sm font-bold text-stone-500">per tray</span></p>
          </div>
          {days.length === 0
            ? <p className="mt-4 text-stone-500">This week's menu will be posted shortly.</p>
            : (
              <dl className="mt-4 divide-y divide-brand-green/10">
                {days.map((d) => (
                  <div key={d.day} className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-center">
                    <dt className="w-32 shrink-0 font-display font-bold text-stone-900">{d.day}</dt>
                    <dd className="flex flex-wrap gap-2">
                      {d.options.map((o) => <span key={o} className="rounded-full bg-brand-green/8 px-3.5 py-1.5 text-sm font-bold text-brand-greenDark ring-1 ring-brand-green/15">{o}</span>)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------- Birthday treat ----
export function BirthdayTreat() {
  const cfg = useContent("order_pages").birthday;
  useSeo("Birthday Treats", "Nut-free birthday treats delivered to your child's classroom at schools that have opted in, ordered in the Cater Tots app.");
  if (!cfg.enabled) return <Unavailable title="Birthday treats" />;

  return (
    <div data-testid="page-birthday">
      <PageHero eyebrow="Celebrate at school" title="Birthday treats" subtitle="Nut-free treats delivered to the classroom, at schools that have opted in to this service." testId="birthday-hero" />
      <section className="container-x grid gap-6 lg:grid-cols-5">
        <div className="card p-7 shadow-sm sm:p-8 lg:col-span-2">
          <h2 className="font-display text-xl font-bold text-stone-900">Before you order</h2>
          <ul className="mt-4 space-y-3 leading-relaxed text-stone-600">
            <li>Orders must be placed <strong>at least 3 business days</strong> before the service date.</li>
            <li>All treats are nut-free. Please check the <a className="font-semibold text-brand-green underline" href={DOCS.treatIngredients} target="_blank" rel="noopener noreferrer">full ingredient list</a> against your child's dietary needs.</li>
            <li>It is the parent's responsibility to make sure the school has service on the date chosen.</li>
            <li>We may substitute a product if it becomes unavailable from our vendors, and will let you know.</li>
            <li>Please consider the children's age when ordering — some components could be a choking hazard for young children.</li>
          </ul>
          {cfg.note && <p className="mt-5 rounded-2xl bg-brand-amber/10 p-4 text-sm text-stone-700">{cfg.note}</p>}
          <OrderInApp testId="birthday-order-link" />
        </div>
        <div className="space-y-6 lg:col-span-3">
          <div className="card p-7 shadow-sm sm:p-8" data-testid="birthday-products">
            <h2 className="font-display text-xl font-bold text-stone-900">Treats</h2>
            <ul className="mt-4 divide-y divide-brand-green/10">
              {cfg.products.map((p) => (
                <li key={p.name} className={`flex items-center gap-4 py-3.5 ${p.available ? "" : "opacity-55"}`}>
                  <div className="min-w-0 flex-1">
                    <p className="font-bold text-stone-900">{p.name}</p>
                    <p className="text-sm text-stone-500">{[p.flavors.join(", "), p.note].filter(Boolean).join(" · ")}</p>
                  </div>
                  <p className="shrink-0 text-right font-display font-black text-brand-greenDark">{p.available ? money(p.price) : <span className="text-sm font-bold text-stone-500">Not available until further notice</span>}</p>
                </li>
              ))}
            </ul>
          </div>
          {cfg.schools.length > 0 && (
            <div className="card p-7 shadow-sm sm:p-8" data-testid="birthday-schools">
              <h2 className="font-display text-xl font-bold text-stone-900">Schools offering birthday treats</h2>
              <div className="mt-4 flex flex-wrap gap-2">
                {cfg.schools.map((s) => <span key={s} className="rounded-full bg-brand-green/8 px-3.5 py-1.5 text-sm font-bold text-brand-greenDark ring-1 ring-brand-green/15">{s}</span>)}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
