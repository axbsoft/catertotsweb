import React, { useMemo, useState } from 'react';
import { MenuItem, OrderDetail, Student, User } from '../types';
import { itemNutrient, formatDateKey } from '../constants';

// A fun, shareable family recap: lunches eaten, money spent, favourite meal, per-child
// counts, nutrition fuelled and points earned — over the year (or all time). Reads the
// same confirmed/delivered orders the rest of the portal uses; nothing new is stored.

const round = (n: number) => Math.round(n);

const YearInReview: React.FC<{
  students: Student[];
  orders: OrderDetail[];
  menuItems: MenuItem[];
  user: User;
  onClose: () => void;
}> = ({ students, orders, menuItems, user, onClose }) => {
  const thisYear = new Date().getFullYear();
  const [allTime, setAllTime] = useState(false);

  const byId = useMemo(() => {
    const m = new Map<string, MenuItem>();
    menuItems.forEach(i => m.set(i.id, i));
    return m;
  }, [menuItems]);

  const data = useMemo(() => {
    const today = formatDateKey(new Date());
    const startKey = allTime ? '0000-00-00' : `${thisYear}-01-01`;
    const studentIds = new Set(students.map(s => s.id));

    const meals = orders.filter(o =>
      studentIds.has(o.studentId) &&
      (o.status === 'confirmed' || o.status === 'delivered') &&
      o.date >= startKey && o.date <= today
    );

    let spent = 0;
    let proteinG = 0, fiberG = 0, calories = 0;
    const perChild: Record<string, number> = {};
    const entreeCount: Record<string, { count: number; name: string; image?: string }> = {};
    const days = new Set<string>();

    meals.forEach(o => {
      spent += Number(o.totalPrice) || 0;
      days.add(o.date);
      perChild[o.studentId] = (perChild[o.studentId] || 0) + 1;

      // Favourite entrée (by id, displayed with the snapshot name).
      if (o.entreeId) {
        const mi = byId.get(o.entreeId);
        const name = o.entreeName || mi?.name || 'Lunch';
        const e = (entreeCount[o.entreeId] = entreeCount[o.entreeId] || { count: 0, name, image: mi?.image });
        e.count++;
        if (mi?.image && !e.image) e.image = mi.image;
      }

      // Nutrition — prefer the snapshot captured at confirm time.
      if (o.nutritionSnapshot) {
        proteinG += Number(o.nutritionSnapshot.proteinG) || 0;
        fiberG += Number(o.nutritionSnapshot.fiberG) || 0;
        calories += Number(o.nutritionSnapshot.calories) || 0;
      } else {
        const items = [o.entreeId, ...(o.sideIds || []), o.drinkId].filter(Boolean).map(id => byId.get(id as string)).filter(Boolean) as MenuItem[];
        items.forEach(it => {
          proteinG += itemNutrient(it, 'proteinG');
          fiberG += itemNutrient(it, 'fiberG');
          calories += itemNutrient(it, 'calories');
        });
      }
    });

    const topEntrees = Object.values(entreeCount).sort((a, b) => b.count - a.count).slice(0, 3);
    const childRows = students
      .map(s => ({ name: s.name?.split(' ')[0] || 'Child', count: perChild[s.id] || 0 }))
      .filter(r => r.count > 0)
      .sort((a, b) => b.count - a.count);

    return { meals: meals.length, spent, proteinG, fiberG, calories, topEntrees, childRows, days: days.size };
  }, [orders, students, byId, allTime, thisYear]);

  const fave = data.topEntrees[0];
  const periodLabel = allTime ? 'all time' : thisYear;

  const share = async () => {
    const text = `Our family's CaterTots ${allTime ? 'recap' : thisYear} 🍎\n${data.meals} lunches · ${round(data.proteinG)}g protein fuelled${fave ? `\nFavourite: ${fave.name}` : ''}`;
    try {
      if (navigator.share) await navigator.share({ title: 'CaterTots Year in Review', text });
      else { await navigator.clipboard.writeText(text); }
    } catch { /* cancelled */ }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/60 backdrop-blur-sm animate-in fade-in" onClick={onClose}>
      <div className="w-full max-w-md bg-white rounded-[2rem] shadow-2xl overflow-hidden animate-in zoom-in-95 max-h-[92vh] flex flex-col" onClick={e => e.stopPropagation()}>
        {/* Hero */}
        <div className="relative bg-gradient-to-br from-brand-greenDark via-brand-green to-brand-lime text-white p-6 shrink-0 overflow-hidden">
          <div className="absolute -top-10 -right-10 w-44 h-44 bg-white/10 rounded-full" />
          <div className="absolute -bottom-12 -left-8 w-36 h-36 bg-white/10 rounded-full" />
          <button onClick={onClose} aria-label="Close" className="absolute top-4 right-4 z-10 w-8 h-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
          <div className="relative">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-white/70">✨ Year in Review</p>
            <h2 className="text-3xl font-black font-display leading-none mt-1">{allTime ? 'All-time recap' : `${thisYear} recap`}</h2>
            <p className="text-sm font-medium text-white/80 mt-1">{user.name?.split(' ')[0] ? `The ${user.name.split(' ').slice(-1)[0]} family` : 'Your family'} · CaterTots 🍎</p>
          </div>
          {/* Period toggle */}
          <div className="relative mt-4 inline-flex gap-1 p-1 bg-white/15 rounded-xl">
            {[['Year', false], ['All time', true]].map(([label, v]) => (
              <button key={String(v)} onClick={() => setAllTime(v as boolean)} className={`px-3 py-1 rounded-lg text-[11px] font-black uppercase tracking-wide transition-colors ${allTime === v ? 'bg-white text-brand-greenDark' : 'text-white/80 hover:text-white'}`}>{label}</button>
            ))}
          </div>
        </div>

        <div className="overflow-y-auto p-5 custom-scrollbar">
          {data.meals === 0 ? (
            <div className="text-center py-12">
              <div className="text-4xl mb-3">🍽️</div>
              <p className="font-black text-stone-500">No lunches {allTime ? 'yet' : `in ${thisYear} yet`}</p>
              <p className="text-sm text-stone-400 font-medium mt-1">Order a few lunches and your recap will fill up here.</p>
            </div>
          ) : (
            <>
              {/* Headline tiles */}
              <div className="grid grid-cols-2 gap-3">
                <div className="bg-emerald-50 rounded-2xl p-4 text-center">
                  <p className="text-3xl font-black text-emerald-700 font-display leading-none">{data.meals}</p>
                  <p className="text-[10px] font-black text-emerald-500 uppercase tracking-widest mt-1">Lunches served</p>
                </div>
                <div className="bg-orange-50 rounded-2xl p-4 text-center">
                  <p className="text-3xl font-black text-orange-600 font-display leading-none">${data.spent.toFixed(0)}</p>
                  <p className="text-[10px] font-black text-orange-500 uppercase tracking-widest mt-1">Spent on lunch</p>
                </div>
                <div className="bg-sky-50 rounded-2xl p-4 text-center">
                  <p className="text-3xl font-black text-sky-700 font-display leading-none">{round(data.proteinG)}<span className="text-base">g</span></p>
                  <p className="text-[10px] font-black text-sky-500 uppercase tracking-widest mt-1">Protein fuelled</p>
                </div>
                <div className="bg-amber-50 rounded-2xl p-4 text-center">
                  <p className="text-3xl font-black text-amber-600 font-display leading-none">{(user.pointsLifetime || user.points || 0).toLocaleString()}</p>
                  <p className="text-[10px] font-black text-amber-500 uppercase tracking-widest mt-1">Points earned</p>
                </div>
              </div>

              {/* Favourite meal */}
              {fave && (
                <div className="mt-4 bg-stone-50 rounded-2xl p-4 flex items-center gap-4">
                  {fave.image
                    ? <img src={fave.image} className="w-16 h-16 rounded-2xl object-cover shadow-sm bg-white shrink-0" alt={fave.name} />
                    : <div className="w-16 h-16 rounded-2xl bg-emerald-100 flex items-center justify-center text-3xl shrink-0">🍱</div>}
                  <div className="min-w-0">
                    <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">⭐ Family favourite</p>
                    <p className="font-black text-stone-800 leading-tight break-words">{fave.name}</p>
                    <p className="text-xs text-stone-500 font-bold mt-0.5">Ordered {fave.count} {fave.count === 1 ? 'time' : 'times'}</p>
                  </div>
                </div>
              )}

              {/* Runners-up */}
              {data.topEntrees.length > 1 && (
                <div className="mt-3 flex flex-wrap gap-2">
                  {data.topEntrees.slice(1).map((e, i) => (
                    <span key={i} className="text-[11px] font-bold text-stone-500 bg-white border border-stone-100 rounded-full px-3 py-1">{e.name} · {e.count}×</span>
                  ))}
                </div>
              )}

              {/* Per-child */}
              {data.childRows.length > 0 && (
                <div className="mt-4">
                  <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2">Lunches by child</p>
                  <div className="space-y-1.5">
                    {data.childRows.map(r => {
                      const pct = data.meals > 0 ? Math.round((r.count / data.meals) * 100) : 0;
                      return (
                        <div key={r.name} className="flex items-center gap-3">
                          <span className="w-20 text-sm font-black text-stone-700 truncate shrink-0">{r.name}</span>
                          <div className="flex-1 h-3 rounded-full bg-stone-100 overflow-hidden"><div className="h-full bg-brand-green rounded-full" style={{ width: `${pct}%` }} /></div>
                          <span className="w-8 text-right text-sm font-bold text-stone-500 shrink-0">{r.count}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Nutrition + fun line */}
              <div className="mt-4 bg-emerald-50 rounded-2xl p-4">
                <p className="text-sm font-black text-stone-800">🥦 {round(data.proteinG)}g protein · {round(data.fiberG)}g fiber · {round(data.calories).toLocaleString()} calories</p>
                <p className="text-xs text-stone-500 font-medium mt-1">across {data.days} healthy school {data.days === 1 ? 'day' : 'days'} — nice work fuelling {data.childRows.length === 1 ? 'your kiddo' : 'the crew'}! 🎉</p>
              </div>

              <button onClick={share} className="w-full mt-5 py-3.5 bg-stone-900 text-white rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-black transition-colors flex items-center justify-center gap-2">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8.684 13.342C8.886 12.938 9 12.482 9 12c0-.482-.114-.938-.316-1.342m0 2.684a3 3 0 110-2.684m0 2.684l6.632 3.316m-6.632-6l6.632-3.316m0 0a3 3 0 105.367-2.684 3 3 0 00-5.367 2.684zm0 9.316a3 3 0 105.368 2.684 3 3 0 00-5.368-2.684z" /></svg>
                Share our recap
              </button>
              <p className="text-[11px] text-stone-400 font-medium text-center mt-3">Made with 🍎 by CaterTots · figures cover {periodLabel}</p>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default YearInReview;
