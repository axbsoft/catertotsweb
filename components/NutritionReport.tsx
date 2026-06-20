import React, { useMemo, useState } from 'react';
import { MenuItem, OrderDetail, Student } from '../types';
import { NUTRIENTS, NutrientKey, itemNutrient, formatDateKey } from '../constants';

// Per-child lunch report: what this child ate over the chosen window — a recap (lunches,
// spend, favourite meal) plus the full nutrition breakdown (macros, fiber/sugar/sodium,
// per-meal averages). Reads each meal's nutrition snapshot (captured at confirm time),
// falling back to the current menu item, so it needs no extra data. Full-page layout.

type Period = 'week' | 'month' | '90';

const PERIODS: { id: Period; label: string; days: number; phrase: string }[] = [
  { id: 'week', label: 'This week', days: 7, phrase: 'this week' },
  { id: 'month', label: 'This month', days: 30, phrase: 'this month' },
  { id: '90', label: 'Last 90 days', days: 90, phrase: 'in the last 90 days' },
];

const round = (n: number, dp = 0) => {
  const f = Math.pow(10, dp);
  return Math.round(n * f) / f;
};

const NutritionReport: React.FC<{
  student: Student;
  orders: OrderDetail[];
  menuItems: MenuItem[];
  onClose: () => void;
}> = ({ student, orders, menuItems, onClose }) => {
  const [period, setPeriod] = useState<Period>('month');

  const byId = useMemo(() => {
    const m = new Map<string, MenuItem>();
    menuItems.forEach(i => m.set(i.id, i));
    return m;
  }, [menuItems]);

  const report = useMemo(() => {
    const today = formatDateKey(new Date());
    const start = new Date();
    start.setDate(start.getDate() - (PERIODS.find(p => p.id === period)?.days ?? 30));
    const startKey = formatDateKey(start);

    const meals = orders.filter(o =>
      o.studentId === student.id &&
      (o.status === 'confirmed' || o.status === 'delivered') &&
      o.date >= startKey && o.date <= today
    );

    const totals = Object.fromEntries(NUTRIENTS.map(d => [d.key, 0])) as Record<NutrientKey, number>;
    let withData = 0;
    let spent = 0;
    const entreeCount: Record<string, { count: number; name: string; image?: string }> = {};

    meals.forEach(o => {
      spent += Number(o.totalPrice) || 0;

      if (o.entreeId) {
        const mi = byId.get(o.entreeId);
        const name = o.entreeName || mi?.name || 'Lunch';
        const e = (entreeCount[o.entreeId] = entreeCount[o.entreeId] || { count: 0, name, image: mi?.image });
        e.count++;
        if (mi?.image && !e.image) e.image = mi.image;
      }

      let any = false;
      if (o.nutritionSnapshot) {
        NUTRIENTS.forEach(d => {
          const v = Number((o.nutritionSnapshot as Record<string, number>)[d.key]) || 0;
          if (v) { totals[d.key] += v; any = true; }
        });
      } else {
        const items = [o.entreeId, ...(o.sideIds || []), o.drinkId]
          .filter(Boolean)
          .map(id => byId.get(id as string))
          .filter(Boolean) as MenuItem[];
        NUTRIENTS.forEach(d => {
          items.forEach(it => {
            const v = itemNutrient(it, d.key);
            if (v) { totals[d.key] += v; any = true; }
          });
        });
      }
      if (any) withData++;
    });

    const topEntrees = Object.values(entreeCount).sort((a, b) => b.count - a.count).slice(0, 4);
    return { meals: meals.length, withData, spent, totals, topEntrees };
  }, [orders, student.id, byId, period]);

  const { meals, withData, spent, totals, topEntrees } = report;
  const fave = topEntrees[0];

  // Macro split by calories (protein 4 / carbs 4 / fat 9 kcal per gram).
  const pCal = totals.proteinG * 4;
  const cCal = totals.carbsG * 4;
  const fCal = totals.fatG * 9;
  const macroCal = pCal + cCal + fCal;
  const pct = (n: number) => (macroCal > 0 ? Math.round((n / macroCal) * 100) : 0);

  const firstName = student.name?.split(' ')[0] || 'your child';
  const phrase = PERIODS.find(p => p.id === period)?.phrase || 'this month';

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
            <h2 className="text-2xl sm:text-3xl font-black text-stone-800 uppercase tracking-tighter font-display leading-none">{firstName}'s Report 🥦</h2>
            <p className="text-[11px] font-bold text-stone-400 uppercase tracking-widest mt-1">Lunches & nutrition</p>
          </div>
        </div>
        <div className="flex gap-1 p-1.5 bg-stone-100 rounded-2xl">
          {PERIODS.map(p => (
            <button
              key={p.id}
              onClick={() => setPeriod(p.id)}
              className={`px-4 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide transition-all ${period === p.id ? 'bg-white text-brand-greenDark shadow-sm' : 'text-stone-400 hover:text-stone-600'}`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      {meals === 0 ? (
        <div className="bg-white rounded-[2.5rem] p-16 text-center shadow-xl shadow-stone-200/50 border border-stone-100">
          <div className="text-5xl mb-4">🍽️</div>
          <p className="font-black text-stone-500 text-lg font-display">No meals eaten in this window yet</p>
          <p className="text-sm text-stone-400 font-medium mt-1">Once {firstName} has lunches in this period, the report fills up here.</p>
        </div>
      ) : (
        <>
          {/* Hero band */}
          <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-greenDark via-brand-green to-brand-lime text-white p-7 mb-6">
            <div className="absolute -top-12 -right-12 w-52 h-52 bg-white/10 rounded-full" />
            <div className="absolute -bottom-16 -left-10 w-44 h-44 bg-white/10 rounded-full" />
            <div className="relative">
              <p className="text-[11px] font-black uppercase tracking-[0.2em] text-white/70">Lunch report</p>
              <p className="text-2xl sm:text-3xl font-black font-display leading-tight mt-1 max-w-2xl">
                {firstName} ate <span className="text-brand-limeLight">{meals}</span> healthy {meals === 1 ? 'lunch' : 'lunches'} {phrase} 🎉
              </p>
            </div>
          </div>

          {/* Stat tiles */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
            {tile(meals, 'Lunches eaten', 'text-emerald-600')}
            {tile(`$${spent.toFixed(0)}`, 'Spent on lunch', 'text-orange-500')}
            {tile(round(totals.calories), 'Total calories', 'text-amber-500')}
            {tile(<>{round(totals.proteinG)}<span className="text-xl">g</span></>, 'Protein fuelled', 'text-sky-600')}
          </div>

          <div className="grid lg:grid-cols-3 gap-6 items-start">
            {/* LEFT: favourite + macros */}
            <div className="lg:col-span-1 space-y-6">
              {fave && (
                <div className="bg-white rounded-3xl p-6 shadow-sm border border-stone-100">
                  <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-3">⭐ Favourite meal</p>
                  <div className="flex items-center gap-4">
                    {fave.image
                      ? <img src={fave.image} className="w-16 h-16 rounded-2xl object-cover shadow-sm bg-stone-100 shrink-0" alt={fave.name} />
                      : <div className="w-16 h-16 rounded-2xl bg-emerald-100 flex items-center justify-center text-3xl shrink-0">🍱</div>}
                    <div className="min-w-0">
                      <p className="font-black text-stone-800 leading-tight break-words">{fave.name}</p>
                      <p className="text-sm text-brand-green font-black mt-0.5">Ordered {fave.count} {fave.count === 1 ? 'time' : 'times'}</p>
                    </div>
                  </div>
                  {topEntrees.length > 1 && (
                    <div className="flex flex-wrap gap-2 mt-4">
                      {topEntrees.slice(1).map((e, i) => (
                        <span key={i} className="text-[11px] font-bold text-stone-500 bg-stone-50 border border-stone-100 rounded-full px-3 py-1">{e.name} · {e.count}×</span>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {macroCal > 0 && (
                <div className="bg-white rounded-3xl p-6 shadow-sm border border-stone-100">
                  <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-3">Where the calories came from</p>
                  <div className="flex h-4 rounded-full overflow-hidden bg-stone-100">
                    <div className="bg-sky-400" style={{ width: `${pct(pCal)}%` }} title={`Protein ${pct(pCal)}%`} />
                    <div className="bg-amber-400" style={{ width: `${pct(cCal)}%` }} title={`Carbs ${pct(cCal)}%`} />
                    <div className="bg-rose-400" style={{ width: `${pct(fCal)}%` }} title={`Fat ${pct(fCal)}%`} />
                  </div>
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5 mt-3 text-[11px] font-bold">
                    <span className="flex items-center gap-1.5 text-stone-500"><span className="w-2.5 h-2.5 rounded-full bg-sky-400" />Protein {pct(pCal)}%</span>
                    <span className="flex items-center gap-1.5 text-stone-500"><span className="w-2.5 h-2.5 rounded-full bg-amber-400" />Carbs {pct(cCal)}%</span>
                    <span className="flex items-center gap-1.5 text-stone-500"><span className="w-2.5 h-2.5 rounded-full bg-rose-400" />Fat {pct(fCal)}%</span>
                  </div>
                </div>
              )}
            </div>

            {/* RIGHT: nutrient table */}
            <div className="lg:col-span-2 bg-white rounded-3xl shadow-sm border border-stone-100 overflow-hidden">
              <div className="grid grid-cols-[1fr_auto_auto] gap-3 px-6 py-3.5 bg-stone-50 text-[10px] font-black text-stone-400 uppercase tracking-widest">
                <span>Nutrient</span>
                <span className="text-right w-20">Total</span>
                <span className="text-right w-24">Avg / meal</span>
              </div>
              {NUTRIENTS.filter(d => d.key !== 'calories').map((d, i) => {
                const total = totals[d.key];
                const avg = meals > 0 ? total / meals : 0;
                return (
                  <div key={d.key} className={`grid grid-cols-[1fr_auto_auto] gap-3 px-6 py-3.5 items-center border-t border-stone-50 ${i % 2 ? 'bg-white' : 'bg-stone-50/30'}`}>
                    <span className="text-sm font-bold text-stone-700">{d.label}</span>
                    <span className="text-right w-20 text-sm font-black text-stone-800">{round(total, 1)}{d.unit}</span>
                    <span className="text-right w-24 text-sm font-bold text-stone-500">{round(avg, 1)}{d.unit}</span>
                  </div>
                );
              })}
              <div className="grid grid-cols-[1fr_auto_auto] gap-3 px-6 py-4 items-center bg-orange-50/60 border-t border-stone-100">
                <span className="text-sm font-black text-stone-700">Calories</span>
                <span className="text-right w-20 text-base font-black text-stone-800">{round(totals.calories)}</span>
                <span className="text-right w-24 text-sm font-bold text-stone-500">{meals > 0 ? round(totals.calories / meals) : 0}</span>
              </div>
            </div>
          </div>

          <p className="text-[11px] text-stone-400 font-medium mt-5 leading-snug max-w-2xl">
            Based on {withData} of {meals} {meals === 1 ? 'meal' : 'meals'} with nutrition info on file. Figures are estimates from our menu data and don't include extras a child may not finish.
          </p>
        </>
      )}
    </div>
  );
};

export default NutritionReport;
