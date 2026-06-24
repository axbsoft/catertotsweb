import React, { useState } from 'react';

interface GettingStartedProps {
  userId: string;
  hasChild: boolean;
  hasOrdered: boolean;
  onAddChild: () => void;
  onStartOrder: () => void;
  onOpenHelp: () => void;
}

// First-run activation checklist on the parent home. Turns a blank planner into a
// guided path: add a child → place a first lunch → learn the basics. Each step
// checks itself off from real account state; the card disappears once everything's
// done (or the parent dismisses it). Dismissal is remembered per-user.
const GettingStarted: React.FC<GettingStartedProps> = ({ userId, hasChild, hasOrdered, onAddChild, onStartOrder, onOpenHelp }) => {
  const dismissKey = `ct_getting_started_dismissed_${userId}`;
  const helpKey = `ct_help_seen_${userId}`;
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try { return localStorage.getItem(dismissKey) === '1'; } catch { return false; }
  });
  const seenHelp = (() => { try { return localStorage.getItem(helpKey) === '1'; } catch { return false; } })();

  const steps = [
    { key: 'child', label: 'Add your child', hint: 'Name, grade, school & any allergies', done: hasChild, cta: 'Add child', onClick: onAddChild },
    { key: 'order', label: 'Place your first lunch', hint: 'Pick a day, build a lunch, check out', done: hasOrdered, cta: 'Start ordering', onClick: onStartOrder, locked: !hasChild },
    { key: 'learn', label: 'Learn the basics', hint: 'Deadlines, payments & wallet credit', done: seenHelp, cta: 'Open help', onClick: onOpenHelp },
  ];

  const completed = steps.filter(s => s.done).length;
  if (dismissed || completed === steps.length) return null;

  const dismiss = () => { try { localStorage.setItem(dismissKey, '1'); } catch { /* ignore */ } setDismissed(true); };

  return (
    <div className="mb-6 bg-white rounded-[2rem] border border-stone-100 shadow-sm overflow-hidden animate-in fade-in slide-in-from-top-1">
      <div className="flex items-center justify-between gap-3 px-5 sm:px-6 pt-5 pb-3">
        <div className="min-w-0">
          <h3 className="font-black text-stone-800 font-display text-lg">Get set up 👋</h3>
          <p className="text-xs font-bold text-stone-400">{completed} of {steps.length} done — you're almost there.</p>
        </div>
        <button onClick={dismiss} className="shrink-0 text-[11px] font-black uppercase tracking-widest text-stone-300 hover:text-stone-500 transition-colors">Dismiss</button>
      </div>
      {/* progress bar */}
      <div className="h-1.5 bg-stone-100 mx-5 sm:mx-6 rounded-full overflow-hidden mb-3">
        <div className="h-full bg-gradient-to-r from-orange-400 to-amber-400 rounded-full transition-all duration-500" style={{ width: `${(completed / steps.length) * 100}%` }} />
      </div>
      <div className="divide-y divide-stone-50">
        {steps.map((s, i) => (
          <div key={s.key} className="flex items-center gap-3 px-5 sm:px-6 py-3.5">
            <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 text-sm font-black ${s.done ? 'bg-brand-green text-white' : 'bg-stone-100 text-stone-400'}`}>
              {s.done ? '✓' : i + 1}
            </span>
            <div className="flex-1 min-w-0">
              <p className={`font-bold text-sm ${s.done ? 'text-stone-400 line-through' : 'text-stone-800'}`}>{s.label}</p>
              {!s.done && <p className="text-[11px] font-medium text-stone-400 truncate">{s.hint}</p>}
            </div>
            {!s.done && (
              <button
                onClick={s.onClick}
                disabled={s.locked}
                title={s.locked ? 'Add a child first' : undefined}
                className="shrink-0 px-3.5 py-2 rounded-xl bg-stone-900 text-white text-[10px] font-black uppercase tracking-widest hover:bg-black transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
              >
                {s.cta}
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
};

export default GettingStarted;
