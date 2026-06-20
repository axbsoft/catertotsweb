import React, { useMemo, useState } from 'react';
import { MenuItem, OrderDetail, Student, User } from '../types';
import { itemNutrient, formatDateKey } from '../constants';

// A fun family recap: lunches eaten, money spent, favourite meal, per-child counts,
// nutrition fuelled and points earned — over the year (or all time). Reads the same
// confirmed/delivered orders the rest of the portal uses; nothing new is stored.
// Full-page layout (a menu tab).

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

      if (o.entreeId) {
        const mi = byId.get(o.entreeId);
        const name = o.entreeName || mi?.name || 'Lunch';
        const e = (entreeCount[o.entreeId] = entreeCount[o.entreeId] || { count: 0, name, image: mi?.image });
        e.count++;
        if (mi?.image && !e.image) e.image = mi.image;
      }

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

    const topEntrees = Object.values(entreeCount).sort((a, b) => b.count - a.count).slice(0, 4);
    const childRows = students
      .map(s => ({ name: s.name?.split(' ')[0] || 'Child', count: perChild[s.id] || 0 }))
      .filter(r => r.count > 0)
      .sort((a, b) => b.count - a.count);

    return { meals: meals.length, spent, proteinG, fiberG, calories, topEntrees, childRows, days: days.size };
  }, [orders, students, byId, allTime, thisYear]);

  const fave = data.topEntrees[0];
  const periodLabel = allTime ? 'all time' : thisYear;
  const familyName = user.name?.trim() ? `The ${user.name.trim().split(' ').slice(-1)[0]} family` : 'Your family';

  const tile = (value: React.ReactNode, label: string, color: string) => (
    <div className="bg-white rounded-3xl p-6 text-center shadow-sm border border-stone-100">
      <p className={`text-4xl font-black font-display leading-none ${color}`}>{value}</p>
      <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mt-1.5">{label}</p>
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto w-full animate-in fade-in slide-in-from-bottom-4 pt-4 pb-24 px-1">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-8 flex-wrap">
        <div className="flex items-center gap-3">
          <button onClick={onClose} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-greenDark hover:border-emerald-100 transition-colors shrink-0" title="Back">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <div>
            <h2 className="text-2xl sm:text-3xl font-black text-stone-800 uppercase tracking-tighter font-display leading-none">Year in Review ✨</h2>
            <p className="text-[11px] font-bold text-stone-400 uppercase tracking-widest mt-1">{familyName} · CaterTots</p>
          </div>
        </div>
        <div className="flex gap-1 p-1.5 bg-stone-100 rounded-2xl">
          {([['Year', false], ['All time', true]] as [string, boolean][]).map(([label, v]) => (
            <button key={String(v)} onClick={() => setAllTime(v)} className={`px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide transition-all ${allTime === v ? 'bg-white text-brand-greenDark shadow-sm' : 'text-stone-400 hover:text-stone-600'}`}>{label}</button>
          ))}
        </div>
      </div>

      {data.meals === 0 ? (
        <div className="bg-white rounded-[2.5rem] p-16 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
          <div className="text-5xl mb-4">🍽️</div>
          <p className="font-black text-stone-500 text-lg font-display">No lunches {allTime ? 'yet' : `in ${thisYear} yet`}</p>
          <p className="text-sm text-stone-400 font-medium mt-1">Order a few lunches and your recap will fill up here.</p>
        </div>
      ) : (
        <>
          {/* Hero band */}
          <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-greenDark via-brand-green to-brand-lime text-white p-7 mb-6">
            <div className="absolute -top-12 -right-12 w-52 h-52 bg-white/10 rounded-full" />
            <div className="absolute -bottom-16 -left-10 w-44 h-44 bg-white/10 rounded-full" />
            <div className="relative">
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-white/70">{allTime ? 'All-time recap' : `${thisYear} recap`}</p>
              <p className="text-2xl sm:text-3xl font-black font-display leading-tight mt-1 max-w-2xl">
                {data.childRows.length === 1 ? 'Your kiddo' : 'The crew'} crushed <span className="text-brand-limeLight">{data.meals}</span> healthy {data.meals === 1 ? 'lunch' : 'lunches'} 🎉
              </p>
            </div>
          </div>

          {/* Stat tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            {tile(data.meals, 'Lunches served', 'text-emerald-600')}
            {tile(`$${data.spent.toFixed(0)}`, 'Spent on lunch', 'text-orange-500')}
            {tile(<>{round(data.proteinG)}<span className="text-xl">g</span></>, 'Protein fuelled', 'text-sky-600')}
            {tile((user.pointsLifetime || user.points || 0).toLocaleString(), 'Points earned', 'text-amber-500')}
          </div>

          <div className="grid lg:grid-cols-2 gap-6 items-start">
            {/* Favourite meal */}
            {fave && (
              <div className="bg-white rounded-3xl p-6 shadow-sm border border-stone-100">
                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-3">⭐ Family favourite</p>
                <div className="flex items-center gap-4">
                  {fave.image
                    ? <img src={fave.image} className="w-20 h-20 rounded-2xl object-cover shadow-sm bg-stone-100 shrink-0" alt={fave.name} />
                    : <div className="w-20 h-20 rounded-2xl bg-emerald-100 flex items-center justify-center text-4xl shrink-0">🍱</div>}
                  <div className="min-w-0">
                    <p className="font-black text-stone-800 text-lg leading-tight break-words">{fave.name}</p>
                    <p className="text-sm text-brand-green font-black mt-0.5">Ordered {fave.count} {fave.count === 1 ? 'time' : 'times'}</p>
                  </div>
                </div>
                {data.topEntrees.length > 1 && (
                  <div className="flex flex-wrap gap-2 mt-4">
                    {data.topEntrees.slice(1).map((e, i) => (
                      <span key={i} className="text-[11px] font-bold text-stone-500 bg-stone-50 border border-stone-100 rounded-full px-3 py-1">{e.name} · {e.count}×</span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Per-child */}
            {data.childRows.length > 0 && (
              <div className="bg-white rounded-3xl p-6 shadow-sm border border-stone-100">
                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-3">Lunches by child</p>
                <div className="space-y-3">
                  {data.childRows.map(r => {
                    const pct = data.meals > 0 ? Math.round((r.count / data.meals) * 100) : 0;
                    return (
                      <div key={r.name} className="flex items-center gap-3">
                        <span className="w-24 text-sm font-black text-stone-700 truncate shrink-0">{r.name}</span>
                        <div className="flex-1 h-3.5 rounded-full bg-stone-100 overflow-hidden"><div className="h-full bg-brand-green rounded-full" style={{ width: `${pct}%` }} /></div>
                        <span className="w-8 text-right text-sm font-bold text-stone-500 shrink-0">{r.count}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Nutrition + fun line */}
          <div className="mt-6 bg-emerald-50 rounded-3xl p-6 border border-emerald-100">
            <p className="text-base font-black text-stone-800">🥦 {round(data.proteinG)}g protein · {round(data.fiberG)}g fiber · {round(data.calories).toLocaleString()} calories</p>
            <p className="text-sm text-stone-500 font-medium mt-1">across {data.days} healthy school {data.days === 1 ? 'day' : 'days'} — nice work fuelling {data.childRows.length === 1 ? 'your kiddo' : 'the crew'}! 🎉</p>
          </div>

          <p className="text-[11px] text-stone-400 font-medium text-center mt-6">Made with 🍎 by CaterTots · figures cover {periodLabel}</p>
        </>
      )}
    </div>
  );
};

export default YearInReview;
