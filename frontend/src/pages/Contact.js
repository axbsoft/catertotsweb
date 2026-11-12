import React, { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { FaqAccordion } from "../components/FaqAccordion";
import { Phone, Mail, MapPin, Clock, Send, CheckCircle2, Loader2 } from "lucide-react";
import { PageHero } from "../components/Shared";
import { BRAND } from "../lib/data";
import { api } from "../lib/api";
import { useContent } from "../lib/content";
import { useSeo } from "../lib/seo";


const INQUIRY_TYPES = [
  "Parent Lunch Ordering Question",
  "New School Cafeteria Partnership",
  "Summer Camp Lunch Catering",
  "Dietary / Allergy Inquiry",
  "Emergency Meal Question",
  "Other",
];

const AUDIENCES = [
  { key: "parent", label: "I'm a Parent", inquiry: INQUIRY_TYPES[0] },
  { key: "school", label: "I'm a School", inquiry: INQUIRY_TYPES[1] },
];

const emptyFor = (audience) => ({
  name: "", email: "", phone: "", child_or_school: "", message: "",
  audience, inquiry_type: AUDIENCES.find((a) => a.key === audience).inquiry,
});

export default function Contact() {
  const [params] = useSearchParams();
  const initial = params.get("for") === "school" ? "school" : "parent";
  const [form, setForm] = useState(() => emptyFor(initial));
  const [status, setStatus] = useState("idle"); // idle | loading | success | error
  const [trap, setTrap] = useState(""); // honeypot: hidden from people, filled by bots
  const FAQS = useContent("faqs").items.slice(0, 6);
  useSeo("Contact Us", "Talk to Cater Tots about school lunch delivery, cafeteria management, camp catering or pricing.");

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e) => {
    e.preventDefault();
    setStatus("loading");
    try {
      await api("/contact", { method: "POST", body: { ...form, company: trap } });
      setStatus("success");
      setForm(emptyFor(form.audience));
    } catch (err) {
      setStatus("error");
    }
  };

  return (
    <div data-testid="page-contact">
      <PageHero
        eyebrow="Contact Us"
        title="Let's connect — we're here for your school & family"
        subtitle="Questions about lunch delivery, cafeteria management, camp catering, or pricing? Drop us a note or call our Santa Ana kitchen."
        testId="contact-hero"
        mascot="/mascot/welcome.png"
      />

      <section className="container-x pb-12">
        <div className="grid gap-8 lg:grid-cols-5">
          {/* FORM */}
          <div className="lg:col-span-3">
            <div className="card p-7 shadow-sm sm:p-9">
              {status === "success" ? (
                <div className="flex flex-col items-center justify-center py-16 text-center" data-testid="contact-form-success-banner">
                  <CheckCircle2 className="h-16 w-16 text-brand-green" />
                  <h3 className="mt-5 font-display text-2xl font-extrabold text-stone-900">Message sent!</h3>
                  <p className="mt-2 max-w-sm text-stone-600">
                    Thanks for reaching out to Cater Tots. We've received your message and will be in touch soon.
                  </p>
                  <button className="btn-ghost mt-8" onClick={() => setStatus("idle")} data-testid="contact-send-another">
                    Send another message
                  </button>
                </div>
              ) : (
                <form onSubmit={submit} className="space-y-5" data-testid="contact-form">
              <div className="hidden" aria-hidden="true">
                <label htmlFor="contact-company">Company</label>
                <input id="contact-company" tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
              </div>
                  <div className="grid grid-cols-2 gap-2 rounded-full bg-brand-cream p-1.5" role="radiogroup" data-testid="contact-audience-toggle">
                    {AUDIENCES.map((a) => (
                      <button
                        key={a.key} type="button" role="radio" aria-checked={form.audience === a.key}
                        onClick={() => setForm((f) => ({ ...f, audience: a.key, inquiry_type: a.inquiry }))}
                        className={`rounded-full px-4 py-2.5 text-sm font-bold transition-colors duration-200 ${form.audience === a.key ? "bg-brand-green text-white shadow-sm" : "text-stone-600 hover:text-brand-greenDark"}`}
                        data-testid={`contact-audience-${a.key}-button`}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="Your Name" required>
                      <input
                        type="text" required value={form.name} onChange={set("name")}
                        placeholder="Jane Doe" data-testid="contact-form-name-input" className={inputCls}
                      />
                    </Field>
                    <Field label="Email Address" required>
                      <input
                        type="email" required value={form.email} onChange={set("email")}
                        placeholder="jane@example.com" data-testid="contact-form-email-input" className={inputCls}
                      />
                    </Field>
                    <Field label="Phone Number">
                      <input
                        type="tel" value={form.phone} onChange={set("phone")}
                        placeholder="(714) 555-0199" data-testid="contact-form-phone-input" className={inputCls}
                      />
                    </Field>
                    <Field label={form.audience === "school" ? "School Name & City" : "Child's Name & School"}>
                      <input
                        type="text" value={form.child_or_school} onChange={set("child_or_school")}
                        placeholder="St. Anne School, Laguna Niguel" data-testid="contact-form-school-input" className={inputCls}
                      />
                    </Field>
                  </div>

                  <Field label="Topic / Interest">
                    <select value={form.inquiry_type} onChange={set("inquiry_type")} data-testid="contact-form-inquiry-select" className={inputCls}>
                      {INQUIRY_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </Field>

                  <Field label="Message" required>
                    <textarea
                      required rows={5} value={form.message} onChange={set("message")}
                      placeholder="Tell us how we can help your student or school community..."
                      data-testid="contact-form-message-input" className={`${inputCls} resize-none`}
                    />
                  </Field>

                  {status === "error" && (
                    <p className="rounded-2xl bg-brand-red/10 px-4 py-3 text-sm font-semibold text-brand-red" data-testid="contact-form-error">
                      Something went wrong. Please try again or call us at {BRAND.phone}.
                    </p>
                  )}

                  <button
                    type="submit" disabled={status === "loading"}
                    className="btn-primary w-full disabled:opacity-70" data-testid="contact-form-submit-button"
                  >
                    {status === "loading" ? (
                      <><Loader2 className="h-5 w-5 animate-spin" /> Sending...</>
                    ) : (
                      <>Send Message <Send className="h-5 w-5" /></>
                    )}
                  </button>
                </form>
              )}
            </div>
          </div>

          {/* DETAILS */}
          <div className="lg:col-span-2">
            <div className="card overflow-hidden">
              <div className="bg-brand-greenDark p-7 text-white">
                <h3 className="font-display text-xl font-bold">Cater Tots HQ</h3>
                <p className="mt-1 text-sm text-white/70">Fresh meals cooked & delivered daily.</p>
              </div>
              <ul className="space-y-5 p-7 text-sm">
                <Detail icon={MapPin} label="Address">{BRAND.address}</Detail>
                <Detail icon={Phone} label="Phone">
                  <a href={`tel:${BRAND.phone.replace(/[^0-9]/g, "")}`} className="text-brand-greenDark hover:underline">{BRAND.phone}</a>
                  <span className="block text-stone-400">Fax: {BRAND.fax}</span>
                </Detail>
                <Detail icon={Mail} label="Email">
                  <a href={`mailto:${BRAND.email}`} className="text-brand-greenDark hover:underline">{BRAND.email}</a>
                </Detail>
                <Detail icon={Clock} label="Office Hours">{BRAND.hours}</Detail>
              </ul>
              <div className="border-t border-brand-green/10 bg-brand-cream px-7 py-5">
                <p className="text-xs font-bold uppercase tracking-widest text-brand-green">Service Area</p>
                <p className="mt-1 text-sm text-stone-600">{BRAND.serviceArea}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="container-x py-14">
        <div className="mx-auto max-w-3xl">
          <div className="text-center">
            <p className="eyebrow">Frequently Asked</p>
            <h2 className="mt-3 font-display text-3xl font-extrabold tracking-tight text-stone-900 sm:text-4xl">
              Quick answers for families & schools
            </h2>
          </div>
          <div className="mt-10">
            <FaqAccordion items={FAQS} />
          </div>
        </div>
      </section>
    </div>
  );
}

const inputCls =
  "w-full rounded-2xl border border-brand-green/15 bg-brand-cream px-4 py-3 text-stone-800 outline-none transition-colors placeholder:text-stone-400 focus:border-brand-green focus:bg-white focus:ring-2 focus:ring-brand-green/20";

function Field({ label, required, children }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-bold text-stone-700">
        {label} {required && <span className="text-brand-red">*</span>}
      </span>
      {children}
    </label>
  );
}

function Detail({ icon: Icon, label, children }) {
  return (
    <li className="flex items-start gap-3">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand-green/10 text-brand-green">
        <Icon className="h-4 w-4" />
      </span>
      <div>
        <p className="text-xs font-bold uppercase tracking-widest text-stone-400">{label}</p>
        <div className="mt-0.5 text-stone-700">{children}</div>
      </div>
    </li>
  );
}
