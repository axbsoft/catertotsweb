
import React, { useState } from 'react';
import { stripeService } from '../services/stripeService';
import { Student } from '../types';
import { MEMBERSHIP_MONTHLY_PRICE } from '../constants';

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
const MONTHLY_PRICE = MEMBERSHIP_MONTHLY_PRICE;
const ANNUAL_PRICE = 1500;
// School year runs Aug → May (JS month indices, 0 = Jan). June/July are off-season.
const SCHOOL_MONTHS = [7, 8, 9, 10, 11, 0, 1, 2, 3, 4];
const MIN_MONTHS_FOR_ANNUAL = Math.floor(ANNUAL_PRICE / MONTHLY_PRICE) + 1; // 9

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

  const handleSubscribe = async (plan: 'monthly' | 'annual') => {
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
    const planLabel = sub.plan === 'annual' ? 'Annual Plan' : 'Monthly Plan';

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

      <div className={`grid grid-cols-1 ${annualAvailable ? 'md:grid-cols-2' : 'max-w-md mx-auto'} gap-6 md:gap-8 w-full items-stretch`}>
        {/* Monthly Plan */}
        <div className="bg-white rounded-[2.5rem] p-7 sm:p-10 flex flex-col border-2 border-stone-100 relative hover:border-orange-200 hover:shadow-xl transition-all">
          <h3 className="text-xl font-black text-stone-800 uppercase tracking-tighter mb-1 font-display">Monthly</h3>
          <p className="text-stone-400 text-xs font-bold mb-5 uppercase tracking-wide">Flexible &amp; easy</p>
          <div className="flex items-baseline mb-8">
            <span className="text-5xl sm:text-6xl font-black text-stone-800 tracking-tighter font-display">${MONTHLY_PRICE}</span>
            <span className="text-stone-400 font-bold ml-2 text-sm">/ month</span>
          </div>

          <ul className="space-y-4 mb-10 flex-1">
            {[
              'Daily Entrée + 2 Sides + Drink',
              'Save ~$25/mo vs daily',
              'Cancel anytime',
              'Priority support'
            ].map((feature, i) => (
              <li key={i} className="flex items-center gap-3">
                <div className="w-6 h-6 rounded-full bg-orange-100 flex items-center justify-center shrink-0">
                  <svg className="w-3.5 h-3.5 text-orange-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <span className="font-bold text-stone-600 text-sm">{feature}</span>
              </li>
            ))}
          </ul>

          <button
            onClick={() => handleSubscribe('monthly')}
            disabled={isProcessing}
            className="w-full py-4 rounded-2xl bg-stone-100 text-stone-700 font-black uppercase tracking-widest text-xs hover:bg-stone-200 transition-colors disabled:opacity-50"
          >
            Select Monthly
          </button>
        </div>

        {/* Annual Plan (featured) — only shown near the start of the school year */}
        {annualAvailable && (
        <div className="bg-gradient-to-br from-brand-greenDark to-brand-green rounded-[2.5rem] p-7 sm:p-10 flex flex-col relative md:scale-[1.04] shadow-2xl shadow-green-900/20 z-10 overflow-hidden text-white">
          <div className="absolute top-0 right-0 bg-brand-red text-white text-[10px] font-black px-5 py-2.5 rounded-bl-2xl rounded-tr-[2.5rem] uppercase tracking-widest shadow-md">
            Best Value
          </div>

          <h3 className="text-xl font-black text-white uppercase tracking-tighter mb-1 font-display">Annual</h3>
          <p className="text-brand-limeLight text-xs font-black uppercase tracking-widest mb-5">Billed $1,500 / school year</p>
          <div className="flex items-baseline mb-8">
            <span className="text-5xl sm:text-6xl font-black text-white tracking-tighter font-display">$150</span>
            <span className="text-white/60 font-bold ml-2 text-sm">/ month</span>
          </div>

          <ul className="space-y-4 mb-10 flex-1">
            {[
              'Covers August – May',
              'Save $250 / year',
              'Free birthday treat 🎂',
              'Dedicated account manager'
            ].map((feature, i) => (
              <li key={i} className="flex items-center gap-3">
                 <div className="w-6 h-6 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                  <svg className="w-3.5 h-3.5 text-brand-limeLight" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <span className="font-bold text-white/90 text-sm">{feature}</span>
              </li>
            ))}
          </ul>

          <button
            onClick={() => handleSubscribe('annual')}
            disabled={isProcessing}
            className="w-full py-4 rounded-2xl bg-white text-brand-greenDark font-black uppercase tracking-widest text-xs hover:bg-brand-cream transition-all shadow-lg hover:scale-[1.02] active:scale-95 disabled:opacity-50"
          >
            Select Annual
          </button>
        </div>
        )}
      </div>

      {!annualAvailable && (
        <p className="mt-6 text-center text-xs text-stone-500 font-bold max-w-md leading-relaxed">
          💡 Our <span className="text-brand-green">Annual plan</span> ($1,500 for the full school year) opens at the start of each year (Aug–Sep). Start Monthly now — cancel anytime — and lock in the annual rate next August.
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
