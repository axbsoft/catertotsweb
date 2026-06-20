import React, { useMemo, useState } from 'react';
import { MenuItem, OrderDetail, Student } from '../types';
import { NUTRIENTS, NutrientKey, itemNutrient, formatDateKey } from '../constants';

// Per-child nutrition report: "here's what your child actually ate." Sums the nutrition
// of every confirmed/delivered meal (entrée + sides + drink) the child has eaten in the
// chosen window, then shows totals, per-meal averages, and a macro breakdown. Reads the
// numeric nutrition fields admins enter on each menu item (falling back to the legacy
// "24g" strings), so it needs no new data on the order itself. Full-page layout.

type Period = 'week' | 'month' | '90';

const PERIODS: { id: Period; label: string; days: number }[] = [
  { id: 'week', label: 'This week', days: 7 },
  { id: 'month', label: 'This month', days: 30 },
  { id: '90', label: 'Last 90 days', days: 90 },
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

    meals.forEach(o => {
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

    return { meals: meals.length, withData, totals };
  }, [orders, student.id, byId, period]);

  const { meals, withData, totals } = report;

  // Macro split by calories (protein 4 / carbs 4 / fat 9 kcal per gram).
  const pCal = totals.proteinG * 4;
  const cCal = totals.carbsG * 4;
  const fCal = totals.fatG * 9;
  const macroCal = pCal + cCal + fCal;
  const pct = (n: number) => (macroCal > 0 ? Math.round((n / macroCal) * 100) : 0);

  const firstName = student.name?.split(' ')[0] || 'your child';

  return (
    <div className="max-w-6xl mx-auto w-full animate-in fade-in slide-in-from-bottom-4 pt-4 pb-24 px-1">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 mb-8 flex-wrap">
        <div className="flex items-center gap-3">
          <button onClick={onClose} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-greenDark hover:border-emerald-100 transition-colors shrink-0" title="Back">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
          <div>
            <h2 className="text-2xl sm:text-3xl font-black text-stone-800 uppercase tracking-tighter font-display leading-none">{firstName}'s Nutrition 🥦</h2>
            <p className="text-[11px] font-bold text-stone-400 uppercase tracking-widest mt-1">What {firstName} has eaten lately</p>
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
          <p className="text-sm text-stone-400 font-medium mt-1">Once {firstName} has lunches in this period, the breakdown shows up here.</p>
        </div>
      ) : (
        <>
          <div className="grid lg:grid-cols-3 gap-6 items-start">
            {/* LEFT: headline + macros */}
            <div className="lg:col-span-1 space-y-6">
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-white rounded-3xl p-6 text-center shadow-sm border border-stone-100">
                  <p className="text-4xl font-black text-emerald-600 font-display leading-none">{meals}</p>
                  <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mt-1.5">Lunches eaten</p>
                </div>
                <div className="bg-white rounded-3xl p-6 text-center shadow-sm border border-stone-100">
                  <p className="text-4xl font-black text-orange-500 font-display leading-none">{round(totals.calories)}</p>
                  <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mt-1.5">Total calories</p>
                </div>
              </div>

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
