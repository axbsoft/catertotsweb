
import React, { useState } from 'react';
import { stripeService } from '../services/stripeService';
import { Student } from '../types';
import { MEMBERSHIP_MONTHLY_PRICE, LUNCHES_PER_MONTH } from '../constants';

interface MembershipPageProps {
  activeStudentId?: string; // Links the subscription to a student
  email?: string;
  userId?: string;
  students?: Student[];
  onCancel: () => void;
}

// ─────────────────────────────────────────────────────────────────────────────
// Annual-plan availability gate
//
// The Annual plan ($1,500 / school year) is only a better deal than paying
// Monthly ($175/mo) when enough of the school year is still ahead. Annual beats
// monthly only when ≥ 9 school months remain (Sep: 9 × $175 = $1,575 > $1,500;
// Oct: 8 × $175 = $1,400 < $1,500). So we only offer Annual at the start of the
// year (Aug–Sep) or over the summer for the upcoming year. Mid-year joiners see
// Monthly only and can lock in the Annual rate next August.
//
// Tune MIN_MONTHS_FOR_ANNUAL to change how late in the year Annual stays offered.
// Tiered discount ladder — more commitment, bigger savings. Must mirror the
// server PLANS in api/stripe/create-subscription.ts.
const MONTHLY_PRICE = MEMBERSHIP_MONTHLY_PRICE;   // $175 / month       — baseline
const SEMESTER_PRICE = 787.50;                    // $787.50 / 5 months — 10% off
const ANNUAL_PRICE = 1338.75;                     // $1,338.75 / year   — 15% off
const SCHOOL_YEAR_MONTHS = 9;                     // Aug–May lunches billed per annual
// School year runs Aug → May (JS month indices, 0 = Jan). June/July are off-season.
const SCHOOL_MONTHS = [7, 8, 9, 10, 11, 0, 1, 2, 3, 4];
// Annual only makes sense when ≥ this many school months remain (it prepays the year).
const MIN_MONTHS_FOR_ANNUAL = SCHOOL_YEAR_MONTHS;  // 9

// Display ladder. effMonthly = total ÷ months it covers; perLunch = effMonthly ÷ lunches/mo.
const PLAN_LADDER = [
  { id: 'monthly' as const, name: 'Monthly', tagline: 'Flexible & easy', total: MONTHLY_PRICE, months: 1, billNote: '/ month', savePct: 0 },
  { id: 'semester' as const, name: 'Semester', tagline: 'Best balance', total: SEMESTER_PRICE, months: 5, billNote: 'every 5 months', savePct: 10 },
  { id: 'annual' as const, name: 'Annual', tagline: 'Best value', total: ANNUAL_PRICE, months: SCHOOL_YEAR_MONTHS, billNote: '/ school year', savePct: 15 },
];
const effMonthly = (p: { total: number; months: number }) => p.total / p.months;
const perLunch = (p: { total: number; months: number }) => effMonthly(p) / LUNCHES_PER_MONTH;

function schoolMonthsRemaining(date: Date = new Date()): number {
  const idx = SCHOOL_MONTHS.indexOf(date.getMonth());
  // Off-season (summer): a new annual covers the full upcoming school year.
  if (idx === -1) return SCHOOL_MONTHS.length;
  return SCHOOL_MONTHS.length - idx;
}

function isAnnualAvailable(date: Date = new Date()): boolean {
  return schoolMonthsRemaining(date) >= MIN_MONTHS_FOR_ANNUAL;
}

const MembershipPage: React.FC<MembershipPageProps> = ({ activeStudentId, email, userId, students = [], onCancel }) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');
  const [showPlans, setShowPlans] = useState(false);

  const activeStudent = students.find(s => s.id === activeStudentId);
  const isSubscribed = activeStudent?.subscription?.status === 'active';
  const isPaused = activeStudent?.subscription?.status === 'paused';
  const subscribedKids = students.filter(s => s.subscription?.status === 'active');
  const annualAvailable = isAnnualAvailable();

  const handleSubscribe = async (plan: 'monthly' | 'semester' | 'annual') => {
    if (!activeStudentId) {
        setError("Please select a student first.");
        return;
    }

    // Annual is only offered near the start of the school year — guard against
    // a stale/forged click selecting it once it's no longer a good deal.
    if (plan === 'annual' && !annualAvailable) {
        setError("The Annual plan opens at the start of the school year. Please choose Monthly for now.");
        return;
    }

    setIsProcessing(true);
    setError('');

    const successUrl = `${window.location.origin}/?subscription=success&plan=${plan}&student=${activeStudentId}`;
    const cancelUrl = `${window.location.origin}/?subscription=cancelled`;

    const result = await stripeService.createSubscription({
        planId: plan,
        studentId: activeStudentId,
        userId,
        email,
        successUrl,
        cancelUrl,
    });

    if (result.url) {
        window.location.href = result.url;
    } else {
        setError(result.error || "Could not start subscription checkout. Please try again.");
        setIsProcessing(false);
    }
  };

  const handleManageSubscription = async () => {
    setIsProcessing(true);
    setError('');
    const result = await stripeService.createPortalSession({
        email: email || '',
        returnUrl: `${window.location.origin}/`,
    });
    if (result.url) {
        window.location.href = result.url;
    } else {
        setError(result.error || "Could not open the subscription portal.");
        setIsProcessing(false);
    }
  };

  const Spinner = () => (
    isProcessing ? (
        <div className="fixed inset-0 z-50 bg-white/60 backdrop-blur-sm flex items-center justify-center">
            <div className="bg-white p-8 rounded-3xl shadow-2xl flex flex-col items-center gap-4">
                <svg className="animate-spin h-10 w-10 text-orange-500" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                <p className="font-black text-stone-800 uppercase tracking-widest text-xs">One moment…</p>
            </div>
        </div>
    ) : null
  );

  // ── MANAGE VIEW (active or paused subscriber) ────────────────────────────────
  if ((isSubscribed || isPaused) && !showPlans) {
    const sub = activeStudent!.subscription!;
    const renews = sub.renewsAt ? new Date(sub.renewsAt) : null;
    const pausedUntil = (sub as any).pausedUntil ? new Date((sub as any).pausedUntil) : null;
    const planLabel = sub.plan === 'annual' ? 'Annual Plan' : sub.plan === 'semester' ? 'Semester Plan' : 'Monthly Plan';

    return (
      <div className="w-full max-w-2xl mx-auto flex flex-col animate-in fade-in slide-in-from-bottom-4 duration-500 py-8 sm:py-12 px-4">
        <Spinner />

        {/* Header card */}
        <div className="bg-gradient-to-br from-brand-greenDark to-brand-green rounded-[2.5rem] p-8 text-white shadow-2xl shadow-green-900/20 relative overflow-hidden mb-6">
          <div className="absolute -top-10 -right-10 w-48 h-48 bg-white/10 rounded-full"></div>
          <div className="relative z-10">
            <div className="bg-white/20 backdrop-blur-sm text-white text-[10px] font-black px-3 py-1.5 rounded-full uppercase tracking-widest mb-4 inline-flex items-center gap-1.5">★ Tots Club Member</div>
            <h1 className="text-3xl sm:text-4xl font-black font-display tracking-tighter leading-none">You're all set, {activeStudent!.name?.split(' ')[0]}!</h1>
            <p className="text-white/80 font-medium mt-2 text-sm">{planLabel}{renews ? ` · renews ${renews.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}</p>
          </div>
        </div>

        {error && <div className="mb-6 p-4 bg-rose-50 border border-rose-200 text-rose-600 rounded-xl font-bold text-sm text-center">{error}</div>}

        {/* Paused (vacation hold) notice */}
        {isPaused && (
          <div className="mb-6 p-5 bg-amber-50 border-2 border-amber-300 rounded-[2rem] flex items-start gap-4">
            <div className="text-3xl shrink-0">⏸️</div>
            <div>
              <p className="font-black text-amber-800 text-sm uppercase tracking-wide">Membership paused</p>
              <p className="text-xs text-amber-700 font-bold mt-1">You won't be charged{pausedUntil ? `, and it resumes on ${pausedUntil.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}` : ' until you resume it'}. While paused, lunches are pay‑per‑meal (not covered). Tap below to resume anytime.</p>
            </div>
          </div>
        )}

        {/* How it works */}
        <div className="bg-white rounded-[2rem] p-6 border border-stone-100 shadow-sm mb-6">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-100 flex items-center justify-center text-2xl shrink-0">✅</div>
            <div>
              <p className="font-black text-stone-800 text-sm">Every lunch is covered</p>
              <p className="text-xs text-stone-500 font-bold leading-snug max-w-xs">
                Just pick {activeStudent!.name?.split(' ')[0]}'s meal each day in the planner — your membership covers it, with no per-meal charge.
              </p>
            </div>
          </div>
        </div>

        {/* Perks */}
        <div className="bg-white rounded-[2rem] p-6 border border-stone-100 shadow-sm mb-6">
          <h3 className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-4">Your Member Perks</h3>
          <ul className="space-y-3">
            {[
              'Every lunch covered — entrée + 2 sides + drink',
              'Unlimited meal switches, no per-meal cost',
              'Pick & choose every lunch — all covered',
              'Priority support',
              ...(sub.plan === 'annual' ? ['Free birthday treat 🎂', 'Dedicated account manager'] : []),
            ].map((perk, i) => (
              <li key={i} className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-emerald-100 flex items-center justify-center shrink-0">
                  <svg className="w-3.5 h-3.5 text-emerald-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                </div>
                <span className="font-bold text-stone-600 text-sm">{perk}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Kids on the plan */}
        {students.length > 1 && (
          <div className="bg-white rounded-[2rem] p-6 border border-stone-100 shadow-sm mb-6">
            <h3 className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-4">Your Kids</h3>
            <div className="space-y-2">
              {students.map(s => {
                const on = s.subscription?.status === 'active';
                return (
                  <div key={s.id} className="flex items-center justify-between py-1.5">
                    <span className="font-bold text-stone-700 text-sm flex items-center gap-1.5">{on && <span className="text-amber-500">★</span>}{s.name}</span>
                    {on
                      ? <span className="text-[10px] font-black uppercase tracking-wide text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full">Member</span>
                      : <span className="text-[10px] font-black uppercase tracking-wide text-stone-400 bg-stone-50 px-2.5 py-1 rounded-full">Pay per meal</span>}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Actions */}
        <button
          onClick={handleManageSubscription}
          disabled={isProcessing}
          className="w-full py-4 rounded-2xl bg-stone-900 text-white font-black uppercase tracking-widest text-xs hover:bg-black transition-colors disabled:opacity-50"
        >
          {isPaused ? 'Resume or manage membership (Stripe)' : 'Manage billing, pause, or cancel (Stripe)'}
        </button>
        {!isPaused && (
          <p className="mt-3 text-center text-[11px] text-stone-400 font-bold">🏖️ Going away? Open billing to <b className="text-stone-500">pause your membership</b> — you won't be charged while it's on hold, and meals go pay‑per‑meal until you resume.</p>
        )}
        {students.some(s => s.subscription?.status !== 'active') && (
          <p className="mt-4 text-center text-[11px] text-stone-400 font-bold">
            Each child has their own plan — switch to another child in the planner to manage theirs.
          </p>
        )}
        <button onClick={onCancel} className="mt-3 text-stone-400 font-bold text-xs uppercase tracking-widest hover:text-stone-600 transition-colors">
          Back to ordering
        </button>
      </div>
    );
  }

  // ── PLANS VIEW (not subscribed, or adding another kid) ───────────────────────
  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col items-center animate-in fade-in zoom-in-95 duration-500 py-8 sm:py-12 px-4 relative">
      <Spinner />

      {/* Hero */}
      <div className="bg-brand-red text-white text-[10px] font-black px-4 py-1.5 rounded-full uppercase tracking-widest mb-6 shadow-lg shadow-red-500/20 flex items-center gap-1.5">
        🍎 Tots Club Membership
      </div>

      <h1 className="text-4xl sm:text-6xl md:text-7xl font-black text-stone-800 uppercase tracking-tighter mb-4 text-center font-display leading-[0.9]">
        Every Lunch, Covered.
      </h1>

      <p className="text-stone-500 text-base sm:text-lg font-medium max-w-2xl text-center mb-6 leading-relaxed">
        Save money and never worry about packing lunch again — daily meals, drinks, and unlimited switches. Pick each day's lunch yourself; your membership covers it.
      </p>

      {/* Quick value chips */}
      <div className="flex flex-wrap justify-center gap-2 mb-10">
        {['🥗 Fresh daily meals', '🔄 Unlimited switches', '✋ Pick & choose', '✖️ Cancel anytime'].map(chip => (
          <span key={chip} className="bg-white border border-stone-100 shadow-sm text-stone-600 text-[11px] font-bold px-3 py-1.5 rounded-full">{chip}</span>
        ))}
      </div>

      {activeStudent && (
        <p className="text-stone-500 text-sm font-bold mb-6 -mt-4">Subscribing for <span className="text-brand-green">{activeStudent.name}</span></p>
      )}

      {error && (
        <div className="mb-8 p-4 bg-rose-50 border border-rose-200 text-rose-600 rounded-xl font-bold text-sm text-center max-w-md w-full">
            {error}
        </div>
      )}

      {(() => {
        // Annual prepays the school year, so it only appears near the start of the year.
        const tiers = PLAN_LADDER.filter(p => p.id !== 'annual' || annualAvailable);
        return (
        <div className={`grid grid-cols-1 ${tiers.length === 3 ? 'md:grid-cols-3' : 'md:grid-cols-2 max-w-2xl'} mx-auto gap-5 md:gap-6 w-full items-stretch`}>
          {tiers.map(p => {
            const featured = p.id === 'annual';
            return (
              <div key={p.id} className={`rounded-[2.5rem] p-6 sm:p-8 flex flex-col relative overflow-hidden transition-all ${featured ? 'bg-gradient-to-br from-brand-greenDark to-brand-green text-white shadow-2xl shadow-green-900/20 md:scale-[1.04] z-10' : 'bg-white border-2 border-stone-100 hover:border-orange-200 hover:shadow-xl'}`}>
                {p.savePct > 0 && (
                  <div className={`absolute top-0 right-0 text-[10px] font-black px-4 py-2 rounded-bl-2xl rounded-tr-[2.5rem] uppercase tracking-widest shadow-md ${featured ? 'bg-brand-red text-white' : 'bg-amber-400 text-stone-900'}`}>
                    {featured ? 'Best value' : `Save ${p.savePct}%`}
                  </div>
                )}
                <h3 className={`text-xl font-black uppercase tracking-tighter mb-1 font-display ${featured ? 'text-white' : 'text-stone-800'}`}>{p.name}</h3>
                <p className={`text-xs font-black uppercase tracking-widest mb-4 ${featured ? 'text-brand-limeLight' : 'text-stone-400'}`}>{p.tagline}</p>

                <div className="flex items-baseline">
                  <span className={`text-4xl sm:text-5xl font-black tracking-tighter font-display ${featured ? 'text-white' : 'text-stone-800'}`}>${effMonthly(p) % 1 === 0 ? effMonthly(p).toFixed(0) : effMonthly(p).toFixed(2)}</span>
                  <span className={`font-bold ml-2 text-sm ${featured ? 'text-white/60' : 'text-stone-400'}`}>/ mo</span>
                </div>
                <p className={`text-xs font-bold mt-1 ${featured ? 'text-white/70' : 'text-stone-400'}`}>
                  ${p.total % 1 === 0 ? p.total.toFixed(0) : p.total.toFixed(2)} {p.billNote} · ≈ ${perLunch(p).toFixed(2)}/lunch
                </p>
                {p.savePct > 0 && <p className={`text-[11px] font-black uppercase tracking-wide mt-1 ${featured ? 'text-brand-limeLight' : 'text-emerald-600'}`}>Save {p.savePct}% vs monthly</p>}

                <ul className="space-y-3 my-7 flex-1">
                  {[
                    'Daily entrée + sides + drink',
                    'Unlimited switches · cancel anytime',
                    ...(p.id === 'monthly' ? ['Priority support'] : p.id === 'semester' ? ['Locks your rate for 5 months', 'Priority support'] : ['Covers the full school year', 'Free birthday treat 🎂', 'Dedicated account manager']),
                  ].map((feature, i) => (
                    <li key={i} className="flex items-center gap-3">
                      <div className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${featured ? 'bg-white/20' : 'bg-orange-100'}`}>
                        <svg className={`w-3 h-3 ${featured ? 'text-brand-limeLight' : 'text-orange-600'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                      </div>
                      <span className={`font-bold text-sm ${featured ? 'text-white/90' : 'text-stone-600'}`}>{feature}</span>
                    </li>
                  ))}
                </ul>

                <button
                  onClick={() => handleSubscribe(p.id)}
                  disabled={isProcessing}
                  className={`w-full py-4 rounded-2xl font-black uppercase tracking-widest text-xs transition-all disabled:opacity-50 ${featured ? 'bg-white text-brand-greenDark hover:bg-brand-cream shadow-lg hover:scale-[1.02] active:scale-95' : 'bg-stone-100 text-stone-700 hover:bg-stone-200'}`}
                >
                  Select {p.name}
                </button>
              </div>
            );
          })}
        </div>
        );
      })()}

      {!annualAvailable && (
        <p className="mt-6 text-center text-xs text-stone-500 font-bold max-w-md leading-relaxed">
          💡 Our <span className="text-brand-green">Annual plan</span> (${ANNUAL_PRICE.toFixed(2)} for the full school year — save 15%) opens at the start of each year (Aug–Sep). Start Monthly or Semester now — cancel anytime — and lock in the annual rate next August.
        </p>
      )}

      {/* Secure note */}
      <p className="text-[10px] text-stone-400 font-bold text-center mt-8 flex items-center justify-center gap-1.5">
        <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" /></svg>
        Secure recurring billing powered by Stripe — cancel anytime
      </p>

      {isSubscribed ? (
        <button onClick={() => setShowPlans(false)} className="mt-10 text-brand-green font-black text-xs uppercase tracking-widest hover:text-brand-greenDark transition-colors border-b-2 border-transparent hover:border-brand-lime pb-1">
          ← Back to my membership
        </button>
      ) : (
        <button
          onClick={handleManageSubscription}
          disabled={isProcessing}
          className="mt-10 text-brand-green font-black text-xs uppercase tracking-widest hover:text-brand-greenDark transition-colors border-b-2 border-transparent hover:border-brand-lime pb-1 disabled:opacity-50"
        >
          Already a member? Manage or cancel your subscription
        </button>
      )}

      <button onClick={onCancel} className="mt-5 text-stone-400 font-bold text-xs uppercase tracking-widest hover:text-stone-600 transition-colors border-b-2 border-transparent hover:border-stone-300 pb-1">
        No thanks, I'll pay per meal
      </button>
    </div>
  );
};

export default MembershipPage;
