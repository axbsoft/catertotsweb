
import React, { useState } from 'react';
import { stripeService } from '../services/stripeService';

interface MembershipPageProps {
  activeStudentId?: string; // Links the subscription to a student
  email?: string;
  onCancel: () => void;
}

const MembershipPage: React.FC<MembershipPageProps> = ({ activeStudentId, email, onCancel }) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState('');

  const handleSubscribe = async (plan: 'monthly' | 'annual') => {
    if (!activeStudentId) {
        setError("Please select a student first.");
        return;
    }

    setIsProcessing(true);
    setError('');

    const successUrl = `${window.location.origin}/?subscription=success&plan=${plan}&student=${activeStudentId}`;
    const cancelUrl = `${window.location.origin}/?subscription=cancelled`;

    const result = await stripeService.createSubscription({
        planId: plan,
        studentId: activeStudentId,
        email,
        successUrl,
        cancelUrl,
    });

    if (result.url) {
        // Redirect to Stripe's hosted subscription checkout.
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

  return (
    <div className="w-full min-h-[80vh] flex flex-col items-center justify-center animate-in fade-in zoom-in-95 duration-500 py-12 relative">
      {isProcessing && (
          <div className="absolute inset-0 z-50 bg-white/50 backdrop-blur-sm flex items-center justify-center rounded-[3rem]">
              <div className="bg-white p-8 rounded-3xl shadow-2xl flex flex-col items-center gap-4">
                  <svg className="animate-spin h-10 w-10 text-orange-500" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>
                  <p className="font-black text-stone-800 uppercase tracking-widest text-xs">Setting up Plan...</p>
              </div>
          </div>
      )}

      <div className="bg-orange-500 text-white text-[10px] font-black px-4 py-1.5 rounded-full uppercase tracking-widest mb-8 shadow-lg shadow-orange-500/20">
        Cater Tots Club
      </div>
      
      <h1 className="text-5xl md:text-7xl font-black text-stone-800 uppercase tracking-tighter mb-4 text-center font-display leading-[0.9]">
        Lunch On Autopilot.
      </h1>
      
      <p className="text-stone-500 text-lg font-medium max-w-2xl text-center mb-16 leading-relaxed">
        Save money and never worry about packing lunch again. Includes <br className="hidden md:block"/>
        daily meals, drinks, and unlimited switches.
      </p>

      {error && (
        <div className="mb-8 p-4 bg-rose-50 border border-rose-200 text-rose-600 rounded-xl font-bold text-sm">
            {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-8 max-w-5xl w-full px-4 items-center">
        {/* Monthly Plan */}
        <div className="bg-white rounded-[3rem] p-8 md:p-12 flex flex-col border border-stone-200 relative group hover:border-orange-200 hover:shadow-xl transition-all h-full">
          <h3 className="text-2xl font-black text-stone-800 uppercase tracking-tighter mb-4 font-display">Monthly</h3>
          <div className="flex items-baseline mb-2">
            <span className="text-6xl font-black text-stone-800 tracking-tighter font-display">$175</span>
            <span className="text-stone-400 font-bold ml-2 text-sm">/ month</span>
          </div>
          <p className="text-stone-400 text-xs font-bold mb-8 uppercase tracking-wide">Flexible & Easy</p>
          
          <ul className="space-y-5 mb-12 flex-1">
            {[
              'Daily Entree + 2 Sides + Drink',
              'Save ~$25/mo vs Daily',
              'Cancel Anytime',
              'Priority Support'
            ].map((feature, i) => (
              <li key={i} className="flex items-center gap-4">
                <div className="w-6 h-6 rounded-full bg-stone-100 flex items-center justify-center shrink-0">
                  <svg className="w-3.5 h-3.5 text-stone-500" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4">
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
            className="w-full py-5 rounded-2xl bg-stone-100 text-stone-600 font-black uppercase tracking-widest text-xs hover:bg-stone-200 transition-colors disabled:opacity-50"
          >
            Select Monthly
          </button>
        </div>

        {/* Annual Plan */}
        <div className="bg-stone-900 rounded-[3rem] p-8 md:p-12 flex flex-col relative transform md:scale-105 shadow-2xl h-full z-10 border-4 border-stone-900 overflow-hidden text-white">
          <div className="absolute top-0 right-0 bg-yellow-400 text-yellow-900 text-[10px] font-black px-6 py-2.5 rounded-bl-2xl rounded-tr-[2rem] uppercase tracking-widest shadow-md">
            Best Value
          </div>
          
          <h3 className="text-2xl font-black text-white uppercase tracking-tighter mb-4 font-display">Annual</h3>
          <div className="flex items-baseline mb-2">
            <span className="text-6xl font-black text-white tracking-tighter font-display">$150</span>
            <span className="text-stone-500 font-bold ml-2 text-sm">/ month</span>
          </div>
          <p className="text-orange-400 text-xs font-black uppercase tracking-widest mb-8">Billed $1,500 / School Year</p>
          
          <ul className="space-y-5 mb-12 flex-1">
            {[
              'Covers August - May',
              'Save $250/year',
              'Free Birthday Treat',
              'Dedicated Account Manager'
            ].map((feature, i) => (
              <li key={i} className="flex items-center gap-4">
                 <div className="w-6 h-6 rounded-full bg-emerald-500/20 flex items-center justify-center shrink-0">
                  <svg className="w-3.5 h-3.5 text-emerald-400" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="4">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                  </svg>
                </div>
                <span className="font-bold text-stone-300 text-sm">{feature}</span>
              </li>
            ))}
          </ul>

          <button 
            onClick={() => handleSubscribe('annual')}
            disabled={isProcessing}
            className="w-full py-5 rounded-2xl bg-orange-500 text-white font-black uppercase tracking-widest text-xs hover:bg-orange-600 transition-all shadow-lg shadow-orange-500/30 hover:scale-[1.02] active:scale-95 disabled:opacity-50"
          >
            Select Annual
          </button>
        </div>
      </div>

      <button
        onClick={handleManageSubscription}
        disabled={isProcessing}
        className="mt-16 text-orange-500 font-black text-xs uppercase tracking-widest hover:text-orange-600 transition-colors border-b-2 border-transparent hover:border-orange-300 pb-1 disabled:opacity-50"
      >
        Already a member? Manage or cancel your subscription
      </button>

      <button onClick={onCancel} className="mt-6 text-stone-400 font-bold text-xs uppercase tracking-widest hover:text-stone-600 transition-colors border-b-2 border-transparent hover:border-stone-300 pb-1">
        No thanks, I'll pay per meal
      </button>
    </div>
  );
};

export default MembershipPage;
