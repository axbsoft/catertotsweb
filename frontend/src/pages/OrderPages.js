// Emergency Lunch, Family Trays and Birthday Treat.
//
// On the previous site each of these was a form that charged a card on the spot.
// This site does not handle card details, so each form here sends a REQUEST: it
// lands in the staff inbox, and the team confirms it and arranges payment. Every
// page says so plainly, above the button, so nobody believes they have paid.
import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertCircle, Loader2, Send, Info } from "lucide-react";
import { PageHero } from "../components/Shared";
import { api } from "../lib/api";
import { useContent } from "../lib/content";
import { BRAND } from "../lib/data";
import { DOCS, money } from "../lib/site";
import { useSeo } from "../lib/seo";

const input = "mt-1.5 w-full rounded-2xl border border-brand-green/15 bg-brand-cream/60 px-4 py-3 text-stone-900 outline-none transition focus:border-brand-green focus:bg-white focus:ring-2 focus:ring-brand-green/20";
const label = "block text-sm font-bold text-stone-800";

function Field({ id, title, required, children, hint }) {
  return (
    <div>
      <label htmlFor={id} className={label}>{title}{required && <span className="text-brand-red"> *</span>}</label>
      {children}
      {hint && <p className="mt-1 text-xs text-stone-500">{hint}</p>}
    </div>
  );
}

const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const isWeekend = (s) => { const d = new Date(`${s}T12:00:00`).getDay(); return d === 0 || d === 6; };
const pretty = (s) => (s ? new Date(`${s}T12:00:00`).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }) : "");
function addBusinessDays(n) {
  const d = new Date();
  while (n > 0) { d.setDate(d.getDate() + 1); if (d.getDay() !== 0 && d.getDay() !== 6) n -= 1; }
  return iso(d);
}

function Unavailable({ title }) {
  return (
    <div className="container-x py-24 text-center" data-testid="order-page-off">
      <h1 className="font-display text-3xl font-extrabold text-stone-900">{title} isn't available right now</h1>
      <p className="mt-3 text-stone-600">Please call us at {BRAND.phone} and we'll help you directly.</p>
      <Link to="/contact" className="btn-primary mt-8">Contact us</Link>
    </div>
  );
}

// Wraps a form: honeypot, sending / error / thank-you states, and the payment note.
function RequestForm({ kind, testId, total, build, validate, children, submitLabel }) {
  const [status, setStatus] = useState("idle"); // idle | sending | done
  const [error, setError] = useState("");
  const [trap, setTrap] = useState("");

  const submit = async (e) => {
    e.preventDefault();
    const problem = validate ? validate() : "";
    if (problem) { setError(problem); return; }
    setError(""); setStatus("sending");
    try {
      await api(`/requests/${kind}`, { method: "POST", body: { ...build(), estimated_total: Number(total.toFixed(2)), company: trap } });
      setStatus("done");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err) {
      setError(err.status === 0 || err.status >= 500
        ? `We couldn't send your request. Please try again, or call us at ${BRAND.phone}.`
        : err.message);
      setStatus("idle");
    }
  };

  if (status === "done") {
    return (
      <div className="card p-10 text-center shadow-sm" data-testid={`${testId}-success`} role="status">
        <img src="/mascot/thumbsup.png" alt="" className="mx-auto h-36 w-auto" />
        <h2 className="mt-5 font-display text-2xl font-extrabold text-stone-900">We've got your request!</h2>
        <p className="mx-auto mt-3 max-w-md text-stone-600">
          Our team will confirm it with you and arrange payment. <strong>Nothing has been charged.</strong> If your
          request is for tomorrow and you haven't heard from us by this evening, please call {BRAND.phone}.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="card space-y-5 p-6 shadow-sm sm:p-8" data-testid={testId} noValidate={false}>
      <div className="hidden" aria-hidden="true">
        <label htmlFor={`${testId}-company`}>Company</label>
        <input id={`${testId}-company`} tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
      </div>
      {children}
      <div className="flex items-start gap-3 rounded-2xl bg-brand-amber/10 p-4 text-sm text-stone-700" data-testid={`${testId}-payment-note`}>
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-brand-amber" />
        <p><strong>No payment is taken on this page.</strong> Sending this form is a request. We'll confirm it with you and arrange payment{total > 0 && <> — estimated total <strong>{money(total)}</strong></>}.</p>
      </div>
      {error && (
        <p className="flex items-start gap-2 rounded-2xl bg-brand-red/10 p-4 text-sm font-semibold text-brand-red" role="alert" data-testid={`${testId}-error`}>
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </p>
      )}
      <button type="submit" disabled={status === "sending"} className="btn-primary w-full disabled:cursor-wait disabled:opacity-60" data-testid={`${testId}-submit`}>
        {status === "sending" ? <><Loader2 className="h-5 w-5 animate-spin" /> Sending…</> : <><Send className="h-5 w-5" /> {submitLabel}</>}
      </button>
    </form>
  );
}

function useFields(initial) {
  const [f, setF] = useState(initial);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  return [f, set, setF];
}

// ------------------------------------------------------------ Emergency ----
export function EmergencyLunch() {
  const cfg = useContent("order_pages").emergency;
  useSeo("Emergency Lunch", "Forgot to order? Request an emergency school lunch by 11:30 PM the night before.");
  const [f, set] = useFields({ name: "", email: "", phone: "", child: "", school: "", grade: "", pack: "", date: "", notes: "" });
  if (!cfg.enabled) return <Unavailable title="Emergency lunch ordering" />;

  const packs = [
    { key: "Vegetarian", item: cfg.vegetarian_option },
    { key: "Non-vegetarian", item: cfg.non_vegetarian_option },
  ];
  const validate = () => (!f.pack ? "Please choose a lunch pack." : isWeekend(f.date) ? "We deliver on school days only — please pick a weekday." : "");
  const build = () => ({
    name: f.name, email: f.email, phone: f.phone, school: f.school, service_date: f.date, notes: f.notes,
    details: { "Child": f.child, "Grade": f.grade, "Lunch pack": `${f.pack}${packs.find((p) => p.key === f.pack)?.item ? ` — ${packs.find((p) => p.key === f.pack).item}` : ""}`, "Service date": pretty(f.date) },
  });

  return (
    <div data-testid="page-emergency">
      <PageHero eyebrow="Forgot to order?" title="Emergency lunch" subtitle={`${money(cfg.price)} per meal, regular portion. Request it by 11:30 PM the night before.`} testId="emergency-hero" />
      <section className="container-x grid gap-10 pb-8 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-2">
          <div className="card p-6 shadow-sm">
            <h2 className="font-display text-lg font-bold text-stone-900">How it works</h2>
            <ul className="mt-3 space-y-3 text-sm leading-relaxed text-stone-600">
              <li>Emergency lunches cost <strong>{money(cfg.price)}</strong> per meal for a regular portion.</li>
              <li>Order between <strong>9:01 AM and 11:30 PM the day before</strong> service for Tuesday–Friday, and between <strong>Friday 9:01 AM and Sunday 11:30 PM</strong> for a Monday.</li>
              <li>Each lunch is one hot entrée (vegetarian or non-vegetarian), apples (sliced or whole), carrot sticks and a water.</li>
              <li>Emergency lunches can only be delivered on days your school has Cater Tots service.</li>
            </ul>
          </div>
          <div className="card p-6 shadow-sm" data-testid="emergency-options">
            <h2 className="font-display text-lg font-bold text-stone-900">This month's entrées</h2>
            <dl className="mt-3 space-y-2 text-sm">
              {packs.map((p) => (
                <div key={p.key} className="flex justify-between gap-4"><dt className="font-semibold text-stone-500">{p.key}</dt><dd className="text-right font-bold text-stone-900">{p.item || "—"}</dd></div>
              ))}
            </dl>
            {cfg.note && <p className="mt-4 text-sm text-stone-600">{cfg.note}</p>}
          </div>
        </div>
        <div className="lg:col-span-3">
          <RequestForm kind="emergency" testId="emergency-form" total={cfg.price} build={build} validate={validate} submitLabel="Request emergency lunch">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="em-name" title="Your name" required><input id="em-name" required className={input} value={f.name} onChange={set("name")} autoComplete="name" /></Field>
              <Field id="em-phone" title="Phone" required><input id="em-phone" required type="tel" className={input} value={f.phone} onChange={set("phone")} autoComplete="tel" /></Field>
              <Field id="em-email" title="Email" required hint="We send your confirmation here."><input id="em-email" required type="email" className={input} value={f.email} onChange={set("email")} autoComplete="email" /></Field>
              <Field id="em-child" title="Child's name" required><input id="em-child" required className={input} value={f.child} onChange={set("child")} /></Field>
              <Field id="em-school" title="School" required><input id="em-school" required className={input} value={f.school} onChange={set("school")} /></Field>
              <Field id="em-grade" title="Grade" required><input id="em-grade" required className={input} value={f.grade} onChange={set("grade")} /></Field>
            </div>
            <fieldset>
              <legend className={label}>Lunch pack <span className="text-brand-red">*</span></legend>
              <div className="mt-2 grid gap-3 sm:grid-cols-2">
                {packs.map((p) => (
                  <label key={p.key} className={`flex cursor-pointer items-start gap-3 rounded-2xl border-2 p-4 transition ${f.pack === p.key ? "border-brand-green bg-brand-green/5" : "border-brand-green/15 hover:border-brand-green/40"}`}>
                    <input type="radio" name="pack" value={p.key} checked={f.pack === p.key} onChange={set("pack")} className="mt-1 accent-[#2F8F4F]" />
                    <span><span className="block font-bold text-stone-900">{p.key}</span><span className="text-sm text-stone-600">{p.item || "Entrée to be confirmed"} · {money(cfg.price)}</span></span>
                  </label>
                ))}
              </div>
            </fieldset>
            <Field id="em-date" title="Service date" required hint="A school day your school receives Cater Tots service."><input id="em-date" required type="date" min={addBusinessDays(1)} className={input} value={f.date} onChange={set("date")} /></Field>
            <Field id="em-notes" title="Anything we should know?"><textarea id="em-notes" rows={3} className={input} value={f.notes} onChange={set("notes")} placeholder="Allergies, classroom, teacher…" /></Field>
          </RequestForm>
        </div>
      </section>
    </div>
  );
}

// --------------------------------------------------------- Family trays ----
export function FamilyTrays() {
  const cfg = useContent("order_pages").family_trays;
  useSeo("Family Dinner Trays", "Weekly rotating family dinner trays that feed 4 to 6 — request yours for the next service morning.");
  const [f, set] = useFields({ name: "", email: "", phone: "", school: "", notes: "" });
  const [picks, setPicks] = useState({});
  const chosen = useMemo(() => cfg.days.filter((d) => picks[d.day]), [cfg.days, picks]);
  const total = chosen.length * cfg.price;
  if (!cfg.enabled) return <Unavailable title="Family tray ordering" />;

  const validate = () => (chosen.length === 0 ? "Please choose a tray for at least one day." : "");
  const build = () => ({
    name: f.name, email: f.email, phone: f.phone, school: f.school, notes: f.notes,
    service_date: chosen.map((d) => d.day).join(", "),
    details: { ...Object.fromEntries(chosen.map((d) => [d.day, picks[d.day]])), "Trays": String(chosen.length) },
  });

  return (
    <div data-testid="page-family-trays">
      <PageHero eyebrow="Dinner, sorted" title="Family dinner trays" subtitle={`Take the guesswork out of dinner. Each tray feeds 4 to 6 — ${money(cfg.price)}.`} testId="trays-hero" />
      <section className="container-x grid gap-10 pb-8 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-2">
          <div className="card p-6 shadow-sm">
            <h2 className="font-display text-lg font-bold text-stone-900">What's in a tray</h2>
            <ul className="mt-3 space-y-3 text-sm leading-relaxed text-stone-600">
              <li><strong>Protein (meat / main):</strong> 6–8 oz per person.</li>
              <li><strong>Sides (rice / pasta / veg):</strong> 5–8 oz per person.</li>
              <li><strong>Dessert</strong> of choice.</li>
              <li>The menu rotates each week.</li>
              <li>Requests placed between <strong>9 AM and 11:30 PM</strong> the day before are delivered the following service morning.</li>
            </ul>
            {cfg.note && <p className="mt-4 text-sm text-stone-600">{cfg.note}</p>}
          </div>
        </div>
        <div className="lg:col-span-3">
          <RequestForm kind="family_tray" testId="trays-form" total={total} build={build} validate={validate} submitLabel="Request family trays">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="ft-name" title="Family name" required><input id="ft-name" required className={input} value={f.name} onChange={set("name")} autoComplete="family-name" /></Field>
              <Field id="ft-school" title="School" required><input id="ft-school" required className={input} value={f.school} onChange={set("school")} /></Field>
              <Field id="ft-phone" title="Phone" required><input id="ft-phone" required type="tel" className={input} value={f.phone} onChange={set("phone")} autoComplete="tel" /></Field>
              <Field id="ft-email" title="Email"><input id="ft-email" type="email" className={input} value={f.email} onChange={set("email")} autoComplete="email" /></Field>
            </div>
            <fieldset data-testid="trays-week">
              <legend className={label}>This week's menu — pick a tray for each day you'd like one</legend>
              <div className="mt-2 space-y-2.5">
                {cfg.days.map((d) => (
                  <div key={d.day} className="flex flex-col gap-2 rounded-2xl border border-brand-green/15 p-3 sm:flex-row sm:items-center">
                    <span className="w-28 shrink-0 font-bold text-stone-900">{d.day}</span>
                    <select aria-label={`${d.day} tray`} className={`${input} !mt-0`} value={picks[d.day] || ""} onChange={(e) => setPicks((p) => ({ ...p, [d.day]: e.target.value }))}>
                      <option value="">No tray</option>
                      {d.options.map((o) => <option key={o} value={o}>{o}</option>)}
                    </select>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-sm font-semibold text-stone-700" data-testid="trays-total">{chosen.length} tray{chosen.length === 1 ? "" : "s"} × {money(cfg.price)} = {money(total)}</p>
            </fieldset>
            <Field id="ft-notes" title="Notes"><textarea id="ft-notes" rows={3} className={input} value={f.notes} onChange={set("notes")} placeholder="Dessert choice, allergies, pickup details…" /></Field>
          </RequestForm>
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------- Birthday treat ----
export function BirthdayTreat() {
  const cfg = useContent("order_pages").birthday;
  useSeo("Birthday Treats", "Order nut-free birthday treats delivered to your child's classroom, at schools that have opted in.");
  const [f, set] = useFields({ name: "", email: "", phone: "", student: "", grade: "", teacher: "", school: "", date: "", notes: "" });
  const [qty, setQty] = useState({});
  const [flavor, setFlavor] = useState({});
  const lines = cfg.products.filter((p) => p.available && Number(qty[p.name]) > 0);
  const total = lines.reduce((sum, p) => sum + Number(qty[p.name]) * p.price, 0);
  const earliest = addBusinessDays(3);
  if (!cfg.enabled) return <Unavailable title="Birthday treat ordering" />;

  const validate = () => (lines.length === 0 ? "Please choose at least one treat."
    : f.date < earliest ? "Birthday treats need at least 3 business days' notice — please pick a later date."
    : isWeekend(f.date) ? "We deliver on school days only — please pick a weekday." : "");
  const build = () => ({
    name: f.name, email: f.email, phone: f.phone, school: f.school, service_date: f.date, notes: f.notes,
    details: {
      "Student": f.student, "Grade": f.grade, "Teacher": f.teacher, "Service date": pretty(f.date),
      ...Object.fromEntries(lines.map((p) => [p.name, `${qty[p.name]} × ${money(p.price)}${p.flavors.length ? ` — ${flavor[p.name] || p.flavors[0]}` : ""}`])),
    },
  });

  return (
    <div data-testid="page-birthday">
      <PageHero eyebrow="Celebrate at school" title="Birthday treats" subtitle="Nut-free treats delivered to the classroom, at schools that have opted in to this service." testId="birthday-hero" />
      <section className="container-x grid gap-10 pb-8 lg:grid-cols-5">
        <div className="space-y-5 lg:col-span-2">
          <div className="card p-6 shadow-sm">
            <h2 className="font-display text-lg font-bold text-stone-900">Before you order</h2>
            <ul className="mt-3 space-y-3 text-sm leading-relaxed text-stone-600">
              <li>Orders must be placed <strong>at least 3 business days</strong> before the service date.</li>
              <li>All treats are nut-free. Please check the <a className="font-semibold text-brand-green underline" href={DOCS.treatIngredients} target="_blank" rel="noopener noreferrer">full ingredient list</a> against your child's dietary needs.</li>
              <li>It is the parent's responsibility to make sure the school has service on the date chosen.</li>
              <li>We may substitute a product if it becomes unavailable from our vendors, and will let you know.</li>
              <li>Please consider the children's age when ordering — some components could be a choking hazard for young children.</li>
            </ul>
            {cfg.note && <p className="mt-4 text-sm text-stone-600">{cfg.note}</p>}
          </div>
        </div>
        <div className="lg:col-span-3">
          <RequestForm kind="birthday" testId="birthday-form" total={total} build={build} validate={validate} submitLabel="Request birthday treats">
            <div className="grid gap-5 sm:grid-cols-2">
              <Field id="bd-name" title="Parent name" required><input id="bd-name" required className={input} value={f.name} onChange={set("name")} autoComplete="name" /></Field>
              <Field id="bd-email" title="Parent's email" required><input id="bd-email" required type="email" className={input} value={f.email} onChange={set("email")} autoComplete="email" /></Field>
              <Field id="bd-student" title="Student name" required><input id="bd-student" required className={input} value={f.student} onChange={set("student")} /></Field>
              <Field id="bd-grade" title="Grade" required><input id="bd-grade" required className={input} value={f.grade} onChange={set("grade")} /></Field>
              <Field id="bd-teacher" title="Teacher" required><input id="bd-teacher" required className={input} value={f.teacher} onChange={set("teacher")} /></Field>
              <Field id="bd-school" title="School" required hint="Only schools that have opted in are listed.">
                <select id="bd-school" required className={input} value={f.school} onChange={set("school")}>
                  <option value="">Select school</option>
                  {cfg.schools.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </Field>
            </div>
            <Field id="bd-date" title="Service date" required hint={`Earliest available: ${pretty(earliest)}.`}><input id="bd-date" required type="date" min={earliest} className={input} value={f.date} onChange={set("date")} /></Field>
            <fieldset data-testid="birthday-products">
              <legend className={label}>Treats</legend>
              <div className="mt-2 space-y-2.5">
                {cfg.products.map((p) => (
                  <div key={p.name} className={`flex flex-wrap items-center gap-3 rounded-2xl border border-brand-green/15 p-3 ${p.available ? "" : "opacity-55"}`}>
                    <div className="min-w-0 flex-1">
                      <p className="font-bold text-stone-900">{p.name}</p>
                      <p className="text-xs text-stone-500">{p.available ? money(p.price) : "Not available until further notice"}{p.note ? ` · ${p.note}` : ""}</p>
                    </div>
                    {p.available && p.flavors.length > 1 && (
                      <select aria-label={`${p.name} flavor`} className={`${input} !mt-0 !w-auto !py-2 text-sm`} value={flavor[p.name] || p.flavors[0]} onChange={(e) => setFlavor((x) => ({ ...x, [p.name]: e.target.value }))}>
                        {p.flavors.map((fl) => <option key={fl}>{fl}</option>)}
                      </select>
                    )}
                    {p.available && p.flavors.length === 1 && <span className="text-xs font-semibold text-stone-500">{p.flavors[0]}</span>}
                    <input aria-label={`${p.name} quantity`} type="number" min="0" max="50" disabled={!p.available} placeholder="0"
                      className={`${input} !mt-0 !w-20 !py-2 text-center`} value={qty[p.name] || ""} onChange={(e) => setQty((x) => ({ ...x, [p.name]: e.target.value }))} />
                  </div>
                ))}
              </div>
              <p className="mt-3 text-sm font-semibold text-stone-700" data-testid="birthday-total">Estimated total: {money(total)}</p>
            </fieldset>
            <Field id="bd-phone" title="Phone"><input id="bd-phone" type="tel" className={input} value={f.phone} onChange={set("phone")} autoComplete="tel" /></Field>
            <Field id="bd-notes" title="Special notes"><textarea id="bd-notes" rows={3} className={input} value={f.notes} onChange={set("notes")} /></Field>
          </RequestForm>
        </div>
      </section>
    </div>
  );
}
