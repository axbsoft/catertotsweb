import React, { useState } from 'react';
import { MENU_ITEMS } from '../constants';
import logo from '../src/assets/images/logo-trim.png';

// Public "digital sales room" for schools — a no-login marketing page you can send
// to a prospect. Reached at /for-schools. Supports personalized links:
//   /for-schools?school=Lincoln%20Elementary&logo=https://...   (greets them by name)
// Two CTAs: "Get started" → school signup, and "Book a call" → lead form.

const sampleMenu = MENU_ITEMS.filter(m => m.category === 'entree').slice(0, 6);

const STEPS = [
  { icon: '🗓️', title: 'Families order', desc: 'Parents pick meals from a rotating menu in a few taps — or you order in bulk for the whole school.' },
  { icon: '👩‍🍳', title: 'We cook fresh', desc: 'Chef-prepared, allergy-aware meals made the morning of, to nutrition standards kids actually eat.' },
  { icon: '🚚', title: 'We deliver', desc: 'Labeled, sorted by class, delivered to your door on time. No cafeteria, no staff, no mess.' },
  { icon: '💳', title: 'Billing handled', desc: 'Parents pay in-app; you get one simple invoice. We handle the rest.' },
];

const BENEFITS = [
  { icon: '🥗', title: 'Genuinely healthy', desc: 'Balanced, fresh meals — fruits, veggies, lean proteins, whole grains.' },
  { icon: '⚠️', title: 'Allergy-aware', desc: 'Per-child allergy profiles flag conflicts automatically. Halal, Kosher & Organic options.' },
  { icon: '🏫', title: 'Zero overhead', desc: 'No kitchen, no cafeteria staff, no inventory. We are your lunch program.' },
  { icon: '📊', title: 'Full visibility', desc: 'Live order counts, rosters, and reporting for your team — always know what is coming.' },
  { icon: '🧾', title: 'Simple billing', desc: 'Parents pay directly, or invoice the school. Clean records either way.' },
  { icon: '💚', title: 'Kids actually eat it', desc: 'Menus built for real kids — familiar favorites done right.' },
];

const FAQS = [
  { q: 'How do families pay?', a: 'Parents order and pay in the app with a card or wallet credit. Prefer one bill? We can invoice the school and you handle distribution — your choice.' },
  { q: 'What about allergies?', a: 'Each child has an allergy profile. The app flags any meal that conflicts, and our kitchen prepares allergy-aware. We also offer Halal, Kosher, and Organic options.' },
  { q: 'Do you deliver to our school?', a: "We're expanding fast. Tell us your location on a quick call and we'll confirm delivery and timing." },
  { q: 'How fast can we start?', a: 'Most schools are up and running within a week — we set up your school code, share it with families, and start the next menu cycle.' },
  { q: 'Is there a minimum?', a: "We work with schools of all sizes. Let's talk about what fits your roster on a short intro call." },
];

const ForSchools: React.FC = () => {
  const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const school = (params.get('school') || '').trim();
  const logoUrl = (params.get('logo') || '').trim();

  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', school, phone: '', message: '', company: '' });
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');

  const getStarted = () => {
    const q = new URLSearchParams({ school_invite: '1' });
    if (school) q.set('school', school);
    window.location.href = `/?${q.toString()}`;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (!form.name.trim() || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(form.email.trim())) { setErr('Please enter your name and a valid email.'); return; }
    setSending(true);
    try {
      const r = await fetch('/api/lead', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...form, source: 'for-schools' }) });
      if (!r.ok) throw new Error();
      setSent(true);
    } catch { setErr('Something went wrong — please email us instead.'); }
    finally { setSending(false); }
  };

  const fieldCls = "w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 placeholder:text-stone-400 outline-none focus:ring-2 focus:ring-brand-green";

  return (
    <div className="min-h-screen bg-white text-stone-800 font-sans">
      {/* Nav */}
      <header className="sticky top-0 z-40 bg-white/90 backdrop-blur-md border-b border-stone-100">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <img src={logo} alt="CaterTots" className="h-9 w-auto object-contain" referrerPolicy="no-referrer" />
          <div className="flex items-center gap-3">
            <a href="/" className="text-sm font-black text-stone-500 hover:text-stone-800 transition-colors">Log in</a>
            <button onClick={getStarted} className="px-4 py-2 rounded-xl bg-brand-green text-white text-xs font-black uppercase tracking-widest hover:bg-brand-greenDark transition-colors">Get started</button>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section className="max-w-6xl mx-auto px-5 pt-14 pb-12 text-center">
        {(school || logoUrl) && (
          <div className="flex items-center justify-center gap-3 mb-5 animate-in fade-in">
            {logoUrl && <img src={logoUrl} alt={school} className="h-12 w-12 rounded-xl object-contain border border-stone-100" referrerPolicy="no-referrer" />}
            <span className="px-4 py-1.5 rounded-full bg-brand-lime/20 text-brand-greenDark text-xs font-black uppercase tracking-widest">Prepared for {school || 'your school'}</span>
          </div>
        )}
        <h1 className="text-4xl sm:text-6xl font-black font-display leading-[1.05] max-w-3xl mx-auto">Healthy school lunches, <span className="text-brand-green">sorted.</span></h1>
        <p className="text-lg sm:text-xl text-stone-500 font-medium mt-5 max-w-2xl mx-auto">Fresh, chef-cooked, allergy-aware meals delivered to {school || 'your school'} — with zero kitchen, zero staff, and billing handled for you.</p>
        <div className="flex flex-wrap items-center justify-center gap-3 mt-8">
          <button onClick={getStarted} className="px-7 py-4 rounded-2xl bg-brand-green text-white font-black uppercase tracking-widest text-sm shadow-lg shadow-brand-green/25 hover:bg-brand-greenDark transition-colors">Get started</button>
          <button onClick={() => setShowForm(true)} className="px-7 py-4 rounded-2xl bg-stone-100 text-stone-700 font-black uppercase tracking-widest text-sm hover:bg-stone-200 transition-colors">Book a call</button>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-2 mt-10 text-sm font-bold text-stone-400">
          <span>🥗 Fresh daily</span><span>⚠️ Allergy-aware</span><span>🕌 Halal · Kosher · Organic</span><span>🚚 Delivered & sorted</span>
        </div>
      </section>

      {/* How it works */}
      <section className="bg-stone-50 py-16">
        <div className="max-w-6xl mx-auto px-5">
          <h2 className="text-3xl font-black font-display text-center mb-2">How it works</h2>
          <p className="text-stone-500 font-medium text-center mb-10">We become your lunch program — you do almost nothing.</p>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {STEPS.map((s, i) => (
              <div key={s.title} className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                <div className="text-3xl mb-3">{s.icon}</div>
                <p className="text-[11px] font-black uppercase tracking-widest text-brand-green mb-1">Step {i + 1}</p>
                <h3 className="font-black text-lg">{s.title}</h3>
                <p className="text-sm text-stone-500 font-medium mt-1">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Sample menu */}
      <section className="py-16">
        <div className="max-w-6xl mx-auto px-5">
          <div className="text-center mb-10">
            <h2 className="text-3xl font-black font-display mb-2">A taste of the menu</h2>
            <p className="text-stone-500 font-medium">Rotating, kid-approved entrées — plus fresh sides and drinks.</p>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-5">
            {sampleMenu.map(m => (
              <div key={m.id} className="rounded-[2rem] overflow-hidden border border-stone-100 shadow-sm bg-white">
                <div className="aspect-[4/3] bg-stone-100 overflow-hidden">
                  {m.image && <img src={m.image} alt={m.name} className="w-full h-full object-cover" referrerPolicy="no-referrer" loading="lazy" />}
                </div>
                <div className="p-4">
                  <h3 className="font-black text-stone-800 leading-tight">{m.name}</h3>
                  <p className="text-xs text-stone-500 font-medium mt-1 line-clamp-2">{m.description}</p>
                  {m.tags?.length > 0 && <div className="flex flex-wrap gap-1.5 mt-2">{m.tags.slice(0, 2).map(t => <span key={t} className="bg-brand-lime/20 text-brand-greenDark rounded-lg px-2 py-0.5 text-[10px] font-black uppercase tracking-wide">{t}</span>)}</div>}
                </div>
              </div>
            ))}
          </div>
          <p className="text-center text-stone-400 font-bold text-sm mt-6">Menus rotate weekly. Full menu shared at onboarding.</p>
        </div>
      </section>

      {/* Benefits */}
      <section className="bg-stone-50 py-16">
        <div className="max-w-6xl mx-auto px-5">
          <h2 className="text-3xl font-black font-display text-center mb-10">Why schools choose CaterTots</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {BENEFITS.map(b => (
              <div key={b.title} className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                <div className="text-2xl mb-2">{b.icon}</div>
                <h3 className="font-black">{b.title}</h3>
                <p className="text-sm text-stone-500 font-medium mt-1">{b.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section className="py-16">
        <div className="max-w-3xl mx-auto px-5">
          <h2 className="text-3xl font-black font-display text-center mb-10">Questions, answered</h2>
          <div className="space-y-3">
            {FAQS.map(f => (
              <details key={f.q} className="group bg-white rounded-2xl border border-stone-100 p-5 shadow-sm">
                <summary className="font-black text-stone-800 cursor-pointer list-none flex items-center justify-between gap-3">{f.q}<span className="text-stone-300 group-open:rotate-45 transition-transform text-xl leading-none">+</span></summary>
                <p className="text-sm text-stone-500 font-medium mt-3">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* Closing CTA */}
      <section className="py-16">
        <div className="max-w-4xl mx-auto px-5">
          <div className="rounded-[2.5rem] bg-gradient-to-br from-brand-greenDark to-brand-green text-white p-10 sm:p-14 text-center shadow-xl shadow-brand-green/25">
            <h2 className="text-3xl sm:text-4xl font-black font-display">Ready to feed {school || 'your school'} well?</h2>
            <p className="text-white/85 font-medium mt-3 max-w-xl mx-auto">Get set up in about a week. Start now, or book a quick call and we'll tailor a plan to your roster.</p>
            <div className="flex flex-wrap items-center justify-center gap-3 mt-8">
              <button onClick={getStarted} className="px-7 py-4 rounded-2xl bg-white text-brand-greenDark font-black uppercase tracking-widest text-sm hover:bg-stone-100 transition-colors">Get started</button>
              <button onClick={() => setShowForm(true)} className="px-7 py-4 rounded-2xl bg-white/15 text-white font-black uppercase tracking-widest text-sm hover:bg-white/25 transition-colors">Book a call</button>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-stone-100 py-10 text-center">
        <img src={logo} alt="CaterTots" className="h-8 w-auto object-contain mx-auto mb-2" referrerPolicy="no-referrer" />
        <p className="text-xs text-stone-400 font-bold">Healthy school lunches, sorted. 🍎</p>
      </footer>

      {/* Book a call / lead form */}
      {showForm && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm" onClick={() => setShowForm(false)}>
          <div className="bg-white w-full max-w-md rounded-[2rem] shadow-2xl p-7 animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
            {sent ? (
              <div className="text-center py-6">
                <div className="text-5xl mb-3">🎉</div>
                <h3 className="text-2xl font-black font-display">Thanks!</h3>
                <p className="text-stone-500 font-medium mt-2">We got your details and will reach out shortly to set up {form.school || 'your school'}.</p>
                <button onClick={() => setShowForm(false)} className="mt-6 px-6 py-3 rounded-2xl bg-brand-green text-white font-black uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors">Close</button>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-2xl font-black font-display">Book a call</h3>
                  <button type="button" onClick={() => setShowForm(false)} className="w-8 h-8 rounded-full bg-stone-100 text-stone-400 hover:bg-stone-200">✕</button>
                </div>
                <p className="text-sm text-stone-500 font-medium">Tell us a little about your school and we'll be in touch.</p>
                <input className={fieldCls} placeholder="Your name" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} />
                <input className={fieldCls} placeholder="School name" value={form.school} onChange={e => setForm(f => ({ ...f, school: e.target.value }))} />
                <input className={fieldCls} type="email" placeholder="Email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} />
                <input className={fieldCls} type="tel" placeholder="Phone (optional)" value={form.phone} onChange={e => setForm(f => ({ ...f, phone: e.target.value }))} />
                <textarea placeholder="Anything we should know? (optional)" value={form.message} onChange={e => setForm(f => ({ ...f, message: e.target.value }))} rows={3} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 placeholder:text-stone-400 outline-none focus:ring-2 focus:ring-brand-green resize-none" />
                {/* Honeypot */}
                <input type="text" tabIndex={-1} autoComplete="off" value={form.company} onChange={e => setForm(f => ({ ...f, company: e.target.value }))} className="hidden" aria-hidden="true" />
                {err && <p className="text-rose-500 text-sm font-bold">{err}</p>}
                <button type="submit" disabled={sending} className="w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-50">{sending ? 'Sending…' : 'Request a call'}</button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default ForSchools;
