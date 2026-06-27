// Monthly menu importer — turns a printed monthly menu into live menu items + a
// scheduled calendar in a few clicks. It dedupes repeated dishes into a unique
// catalog, auto-assigns a real photo to each (via getFoodImage), optionally fills
// nutrition facts with AI (/api/menu/nutrition), then writes the items and the
// day-by-day schedule (daily_menus) through the same handlers the planner uses.
//
// Ships with the August 2025 menus already transcribed:
//   • Boxed Lunch  — individual boxes parents order (multiple choices per day).
//   • ADV Family   — Adventures In Learning family-style bulk meal (one set meal/day,
//                    ordered by headcount), with sides + CACFP portions in the description.
import React, { useMemo, useState } from 'react';
import { MenuItem } from '../types';
import { getFoodImage, formatDateKey } from '../constants';
import { auth } from '../lib/firebase';

// ---- August 2025 source data (transcribed from the printed menus) ----
const YEAR = 2025;
const MONTH0 = 7; // August (0-indexed)

// Boxed menu: day-of-month → the box entrée choices offered that day.
const BOXED: Record<number, string[]> = {
  1: ['Chicken Nuggets', 'Pasta w/Marinara (V)', 'Beef Enchilada Casserole', 'Roast Beef Sub', 'Asian Salad (V)'],
  4: ['Meatballs, Gravy & Mashed Potatoes', 'Macaroni & Cheese (V)', 'Chicken Fajita Bowl', 'Deli Chicken Sub'],
  5: ['Korean Beef & Rice', 'Manicotti (CH) (V)', 'Mandarin Orange Chicken & Noodles', 'Cracker Stackers (Pepp/Ch)', 'Caesar Salad (V)'],
  6: ['Roasted Chicken Legs & Confetti Rice', 'Tortellini (Butter) (V)', 'Chili Mac (Beef)', 'Turkey Sub', 'Black Bean & Corn Salsa w/Chips (V)'],
  7: ['Pasta w/Marinara (V)', 'Chicken Soft Taco', 'Turkey Hot Dog & Bun', 'Deli Chicken Sliders', 'Cucumber Dill Sliders (V)'],
  8: ['Crispy Chicken Sandwich', 'Bruschetta (V)', 'Beef Soft Taco', 'Roast Beef/Prov Sub', '3-Cheese Sub (V)'],
  11: ['Sweet/Sour Chicken & Rice', 'Pasta w/Marinara (V)', 'Mini Corn Dogs', '3-Cheese Sub (V)'],
  12: ['Baked Ziti (V)', 'Chicken Nuggets', 'Beef Enchilada Casserole', 'Pepperoni Rollup', 'Asian Salad (V)'],
  13: ['Chicken Burrito', 'Bruschetta (V)', 'Spaghetti w/Beef', 'Roast Beef Sub', 'Mini Bagels w/Cream Cheese (V)'],
  14: ['Hawaiian Meatballs & Rice', 'Butter Pasta w/Parmesan (V)', 'Chicken Fried Rice', 'Turkey Cheddar Slider', 'Caesar Salad (V)'],
  15: ['Pasta Alfredo (V)', 'Baked Potato (B/CH) (V)', 'Chicken & Rice Casserole', '3-Cheese Sub (V)'],
  18: ['Turkey Hot Dog & Bun', 'Tortellini (Butter) (V)', 'Chicken Fajita Bowl', 'Deli Chicken Sliders'],
  19: ['Macaroni & Cheese (V)', 'Beef Hamburger & Bun', 'Chicken Soft Taco', 'Chicken Caesar Salad', 'Cucumber Dill Sliders (V)'],
  20: ['Spaghetti & Meatballs', 'Bean Cheese & Rice Burrito (V)', 'Mandarin Orange Chicken & Noodles', 'Cracker Stackers (Pepp/Ch)', 'Caesar Salad (V)'],
  21: ['Teriyaki Chicken & Rice', 'Manicotti (CH) (V)', 'Chicken Burrito', 'Roast Beef/Ched Sliders', '3-Cheese Sub (V)'],
  22: ['Sloppy Joe Sandwich', 'Macaroni & Cheese (V)', 'Baked Ziti (V)', 'Turkey Prov Sub', 'Black Bean & Corn Salsa w/Chips (V)'],
  25: ['Meatball Sub', 'Baked Potato (B/CH) (V)', 'Chicken Fried Rice', 'Pepperoni Rollup'],
  26: ['Butter Pasta w/Parmesan (V)', 'BBQ Chicken Sandwich', 'Chicken Nuggets', 'Roast Beef Sub', '3-Cheese Sub (V)', 'Asian Chicken Salad'],
  27: ['Beef & Bean Burrito', 'Bruschetta (V)', 'Crispy Chicken Sandwich', 'Cracker Stackers (Turk/Ch)', 'Mini Bagels w/Cream Cheese (V)', 'Chef Salad'],
  28: ['Pizza Pasta Casserole', 'Chow Mein (V)', 'Mini Corn Dogs', 'Deli Chicken Sub', 'Asian Salad (V)', 'Cucumber Dill Sliders (V)'],
  29: ['Beef Hamburger & Bun', 'Pasta Alfredo (V)', 'Chicken & Rice Casserole', 'Turkey Cheddar Slider', 'Caesar Salad (V)', 'Pepperoni Rollup'],
};

// ADV (Adventures In Learning) family-style: day → the day's single set meal.
type AdvMeal = { entree: string; sides: string[] };
const ADV: Record<number, AdvMeal | 'NO_SERVICE'> = {
  1: { entree: 'Chicken Nuggets', sides: ['Mixed Vegetables (1/4c)', 'Peaches (1/4c)', 'Ketchup'] },
  4: { entree: 'Meatballs in Gravy', sides: ['Mashed Potatoes (1/4c)', 'Apple Slices (1ea)'] },
  5: { entree: 'Korean Beef', sides: ['Cucumber Slices (1/4c)', 'Pineapple (1/4c)', 'Multi-Grain Rice (1/4c)', 'Ranch Dressing'] },
  6: { entree: 'Roasted Chicken Bites', sides: ['Tossed Salad (1/4c)', 'Orange Slices (2ea)', 'Confetti Rice (1/4c)', 'Ranch Dressing'] },
  7: { entree: 'Pasta w/Marinara', sides: ['Mixed Vegetables (1/4c)', 'Pears (1/4c)', 'String Cheese (1ea)'] },
  8: { entree: 'Crispy Chicken Sandwich', sides: ['Sweet Peas (1/4c)', 'Tropical Fruit (1/4c)', 'Hamburger Bun (1ea)', 'Ketchup'] },
  11: { entree: 'Sweet & Sour Chicken', sides: ['Cucumber Slices (1/4c)', 'Mandarin Oranges (1/4c)', 'Multi-Grain Rice (1/4c)', 'Ranch Dressing'] },
  12: { entree: 'Baked Ziti (V)', sides: ['Green Beans (1/4c)', 'Tropical Fruit (1/4c)'] },
  13: { entree: 'Chicken Burrito', sides: ['Golden Corn & Carrots (1/4c)', 'Orange Slices (2ea)'] },
  14: { entree: 'Hawaiian Meatballs', sides: ['Tossed Salad (1/4c)', 'Peaches (1/4c)', 'Multi-Grain Rice (1/4c)', 'Ranch Dressing'] },
  15: 'NO_SERVICE',
  18: { entree: 'Turkey Hot Dog', sides: ['Carrots (1/4c)', 'Pears (1/4c)', 'Hot Dog Bun (1ea)', 'Ketchup'] },
  19: { entree: 'Macaroni & Cheese (V)', sides: ['Sweet Peas (1/4c)', 'Apple Slices (1ea)'] },
  20: { entree: 'Spaghetti w/Beef', sides: ['Corn (1/4c)', 'Peaches (1/4c)'] },
  21: { entree: 'Teriyaki Chicken', sides: ['Tossed Salad (1/4c)', 'Tropical Fruit (1/4c)', 'Multi-Grain Rice (1/4c)', 'Ranch Dressing'] },
  22: { entree: 'Sloppy Joe Sandwich', sides: ['Mixed Vegetables (1/4c)', 'Orange Slices (2ea)', 'Hamburger Bun (1ea)', 'Ketchup'] },
  25: { entree: 'Meatballs in Marinara', sides: ['Sweet Peas (1/4c)', 'Pineapple (1/4c)', 'Wheat Bread (1/2sl)'] },
  26: { entree: 'Butter Pasta w/Parmesan (V)', sides: ['Green Beans (1/4c)', 'Peaches (1/4c)'] },
  27: { entree: 'Beef & Bean Burrito', sides: ['Carrots (1/4c)', 'Pears (1/4c)'] },
  28: { entree: 'Pizza Pasta Casserole', sides: ['Golden Corn & Carrots (1/4c)', 'Mandarin Oranges (1/4c)'] },
  29: { entree: 'Beef Hamburger', sides: ['Carrots (1/4c)', 'Pears (1/4c)', 'Hamburger Bun (1ea)', 'Ketchup'] },
};

// ---- helpers ----
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const cleanName = (raw: string) => raw.replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
const tagsFor = (raw: string) => (/\(v\)/i.test(raw) ? ['Vegetarian'] : []);
const dateKeyFor = (day: number) => formatDateKey(new Date(YEAR, MONTH0, day));

type Nutrition = NonNullable<MenuItem['nutrition']>;
const blankNutrition = (): Nutrition => ({ calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] });

// A catalog row before it's written (id is its proposed/reused id).
interface CatalogItem {
  id: string;
  name: string;
  nameKey: string; // for AI result matching
  category: MenuItem['category'];
  price: number;
  juniorPrice: number;
  description: string;
  tags: string[];
  image: string;
  hint: string;        // portion/side context sent to the AI estimator
  reusedExistingId?: string; // set if an item with this name already exists
}

interface Props {
  menuItems: MenuItem[];
  schools: { id: string; name: string }[];
  onAddMenuItem: (item: MenuItem) => void;
  onUpdateSchedule: (date: string, items: string[]) => void;
  onClose: () => void;
}

export const MonthlyMenuImporter: React.FC<Props> = ({ menuItems, schools, onAddMenuItem, onUpdateSchedule, onClose }) => {
  const [includeBoxed, setIncludeBoxed] = useState(true);
  const [includeAdv, setIncludeAdv] = useState(true);
  const [targetBoxed, setTargetBoxed] = useState<string>('GLOBAL'); // GLOBAL | schoolId
  const [targetAdv, setTargetAdv] = useState<string>(schools[0]?.id || 'GLOBAL'); // school | GLOBAL | NONE
  const [nutrition, setNutrition] = useState<Record<string, Nutrition>>({});
  const [aiBusy, setAiBusy] = useState(false);
  const [aiMsg, setAiMsg] = useState('');
  const [importing, setImporting] = useState(false);
  const [done, setDone] = useState<{ created: number; reused: number; days: number } | null>(null);

  // Build the deduped catalog + the day → display-names schedule from the source data.
  const { boxedCatalog, advCatalog, boxedDays, advDays } = useMemo(() => {
    const existingByName = new Map<string, MenuItem>();
    menuItems.forEach(m => existingByName.set(`${m.category}:${cleanName(m.name).toLowerCase()}`, m));

    const boxedCat = new Map<string, CatalogItem>();
    const bDays: { date: string; names: string[] }[] = [];
    Object.keys(BOXED).map(Number).sort((a, b) => a - b).forEach(day => {
      const names = BOXED[day];
      bDays.push({ date: dateKeyFor(day), names: names.map(cleanName) });
      names.forEach(raw => {
        const name = cleanName(raw);
        const key = name.toLowerCase();
        if (boxedCat.has(key)) return;
        const existing = existingByName.get(`entree:${key}`);
        boxedCat.set(key, {
          id: existing?.id || `aug-${slug(name)}`,
          name, nameKey: key, category: 'entree',
          price: 6.5, juniorPrice: 5.0, description: '',
          tags: tagsFor(raw), image: getFoodImage(name, 'entree'), hint: 'boxed school lunch entrée',
          reusedExistingId: existing?.id,
        });
      });
    });

    const advCat = new Map<string, CatalogItem>();
    const aDays: { date: string; names: string[] }[] = [];
    Object.keys(ADV).map(Number).sort((a, b) => a - b).forEach(day => {
      const meal = ADV[day];
      if (meal === 'NO_SERVICE') { aDays.push({ date: dateKeyFor(day), names: [] }); return; }
      const name = cleanName(meal.entree);
      const key = name.toLowerCase();
      aDays.push({ date: dateKeyFor(day), names: [name] });
      if (advCat.has(key)) return;
      const existing = existingByName.get(`family_tray:${key}`);
      const sides = meal.sides.join(', ');
      advCat.set(key, {
        id: existing?.id || `adv-${slug(name)}`,
        name, nameKey: key, category: 'family_tray',
        price: 4.5, juniorPrice: 4.5,
        description: `Family-style meal (CACFP / CA Title 22, ages 2–6). Served with: ${sides}. Pairs with 6oz 1% milk.`,
        tags: ['Family Style', 'Bulk', ...tagsFor(meal.entree)],
        image: getFoodImage(name, 'entree'), hint: `family-style bulk meal served with ${sides}`,
        reusedExistingId: existing?.id,
      });
    });

    return {
      boxedCatalog: Array.from(boxedCat.values()),
      advCatalog: Array.from(advCat.values()),
      boxedDays: bDays, advDays: aDays,
    };
  }, [menuItems]);

  const activeCatalog = useMemo(
    () => [...(includeBoxed ? boxedCatalog : []), ...(includeAdv ? advCatalog : [])],
    [includeBoxed, includeAdv, boxedCatalog, advCatalog],
  );

  const generateNutrition = async () => {
    setAiBusy(true); setAiMsg('Estimating nutrition…');
    try {
      const token = await auth.currentUser?.getIdToken();
      const out: Record<string, Nutrition> = {};
      const items = activeCatalog.map(c => ({ name: c.name, hint: c.hint, key: c.nameKey }));
      const CHUNK = 40;
      for (let i = 0; i < items.length; i += CHUNK) {
        const batch = items.slice(i, i + CHUNK);
        const r = await fetch('/api/menu/nutrition', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          body: JSON.stringify({ items: batch.map(b => ({ name: b.name, hint: b.hint })) }),
        });
        if (!r.ok) {
          const d = await r.json().catch(() => ({}));
          throw new Error(d?.error || `Request failed (${r.status})`);
        }
        const d = await r.json();
        if (d?.configured === false) throw new Error('OpenAI key not configured on the server.');
        const results: any[] = Array.isArray(d?.results) ? d.results : [];
        // Match results back to items by name (case-insensitive), falling back to order.
        results.forEach((row, idx) => {
          const rk = String(row?.name || '').toLowerCase().trim();
          const target = batch.find(b => b.name.toLowerCase() === rk) || batch[idx];
          if (!target) return;
          out[target.key] = {
            calories: row.calories || 0,
            protein: `${row.proteinG || 0}g`, carbs: `${row.carbsG || 0}g`, fat: `${row.fatG || 0}g`,
            allergens: Array.isArray(row.allergens) ? row.allergens : [],
            proteinG: row.proteinG, carbsG: row.carbsG, fatG: row.fatG,
            fiberG: row.fiberG, sugarG: row.sugarG, sodiumMg: row.sodiumMg,
          };
        });
        setAiMsg(`Estimated ${Math.min(i + CHUNK, items.length)} / ${items.length}…`);
      }
      setNutrition(prev => ({ ...prev, ...out }));
      setAiMsg(`✓ Nutrition estimated for ${Object.keys(out).length} items. These are estimates — spot-check before relying on them.`);
    } catch (e: any) {
      setAiMsg(`Couldn't estimate nutrition: ${e?.message || 'unknown error'}. You can still import without it.`);
    }
    setAiBusy(false);
  };

  const runImport = async () => {
    if (!includeBoxed && !includeAdv) return;
    setImporting(true);
    let created = 0, reused = 0;
    const idByKey: Record<string, string> = {};

    // 1) Create (or resolve) each unique item.
    activeCatalog.forEach(c => {
      idByKey[`${c.category}:${c.nameKey}`] = c.id;
      if (c.reusedExistingId) { reused++; return; }
      const item: MenuItem = {
        id: c.id, name: c.name, category: c.category, price: c.price, juniorPrice: c.juniorPrice,
        description: c.description, tags: c.tags, image: c.image,
        nutrition: nutrition[c.nameKey] || blankNutrition(),
      };
      onAddMenuItem(item);
      created++;
    });

    // 2) Write the day-by-day schedule.
    const keyize = (target: string, date: string) => (target === 'GLOBAL' ? date : `${date}::${target}`);
    let days = 0;
    if (includeBoxed) {
      boxedDays.forEach(d => {
        const ids = d.names.map(n => idByKey[`entree:${n.toLowerCase()}`]).filter(Boolean);
        if (ids.length) { onUpdateSchedule(keyize(targetBoxed, d.date), ids); days++; }
      });
    }
    if (includeAdv && targetAdv !== 'NONE') {
      advDays.forEach(d => {
        const ids = d.names.map(n => idByKey[`family_tray:${n.toLowerCase()}`]).filter(Boolean);
        if (ids.length) { onUpdateSchedule(keyize(targetAdv, d.date), ids); days++; }
      });
    }

    // Give Firestore writes a beat to flush before we report done.
    await new Promise(res => setTimeout(res, 600));
    setImporting(false);
    setDone({ created, reused, days });
  };

  const schoolName = (id: string) => schools.find(s => s.id === id)?.name || id;

  return (
    <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-3xl max-h-[90vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        {/* header */}
        <div className="px-6 py-5 border-b border-stone-200 flex items-center justify-between bg-gradient-to-r from-brand-greenDark to-brand-green text-white">
          <div>
            <h2 className="text-xl font-display font-black">📅 Import August 2025 menu</h2>
            <p className="text-sm text-white/80 mt-0.5">Auto-creates items with photos &amp; nutrition, then fills the calendar.</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center text-lg">✕</button>
        </div>

        {done ? (
          <div className="p-8 text-center overflow-y-auto">
            <div className="text-5xl mb-3">🎉</div>
            <h3 className="text-2xl font-display font-black text-stone-800">Menu imported!</h3>
            <p className="text-stone-600 mt-2">
              {done.created} new item{done.created === 1 ? '' : 's'} created
              {done.reused > 0 ? `, ${done.reused} matched to existing items` : ''} ·
              {' '}{done.days} day{done.days === 1 ? '' : 's'} scheduled.
            </p>
            <p className="text-sm text-stone-500 mt-3">Open the <b>Menu planner</b> for August to review. Nutrition values are AI estimates — spot-check them.</p>
            <button onClick={onClose} className="mt-6 px-6 py-3 bg-brand-green hover:bg-brand-greenDark text-white font-bold rounded-2xl">Done</button>
          </div>
        ) : (
          <>
            <div className="p-6 overflow-y-auto space-y-5">
              {/* what to import */}
              <div className="grid sm:grid-cols-2 gap-3">
                <label className={`rounded-2xl border-2 p-4 cursor-pointer transition-colors ${includeBoxed ? 'border-brand-green bg-emerald-50' : 'border-stone-200'}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-800">🍱 Boxed Lunch</span>
                    <input type="checkbox" checked={includeBoxed} onChange={e => setIncludeBoxed(e.target.checked)} className="w-5 h-5 accent-emerald-600" />
                  </div>
                  <p className="text-xs text-stone-500 mt-1">{boxedCatalog.length} unique entrées · parents order · {boxedDays.length} service days</p>
                  {includeBoxed && (
                    <select value={targetBoxed} onChange={e => setTargetBoxed(e.target.value)} onClick={e => e.stopPropagation()}
                      className="mt-3 w-full bg-white border border-stone-200 rounded-lg py-2 px-2.5 text-sm font-semibold text-stone-700 outline-none focus:ring-2 focus:ring-brand-green">
                      <option value="GLOBAL">Schedule for all schools (global)</option>
                      {schools.map(s => <option key={s.id} value={s.id}>Only: {s.name}</option>)}
                    </select>
                  )}
                </label>

                <label className={`rounded-2xl border-2 p-4 cursor-pointer transition-colors ${includeAdv ? 'border-brand-green bg-emerald-50' : 'border-stone-200'}`}>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-stone-800">👨‍👩‍👧 ADV Family-style</span>
                    <input type="checkbox" checked={includeAdv} onChange={e => setIncludeAdv(e.target.checked)} className="w-5 h-5 accent-emerald-600" />
                  </div>
                  <p className="text-xs text-stone-500 mt-1">{advCatalog.length} daily meals · bulk by headcount · sides in description</p>
                  {includeAdv && (
                    <select value={targetAdv} onChange={e => setTargetAdv(e.target.value)} onClick={e => e.stopPropagation()}
                      className="mt-3 w-full bg-white border border-stone-200 rounded-lg py-2 px-2.5 text-sm font-semibold text-stone-700 outline-none focus:ring-2 focus:ring-brand-green">
                      {schools.map(s => <option key={s.id} value={s.id}>Only: {s.name}</option>)}
                      <option value="GLOBAL">All schools (global)</option>
                      <option value="NONE">Create items only (schedule later)</option>
                    </select>
                  )}
                </label>
              </div>

              {/* nutrition */}
              <div className="rounded-2xl border border-stone-200 p-4 bg-stone-50">
                <div className="flex items-center justify-between gap-3 flex-wrap">
                  <div>
                    <div className="font-bold text-stone-800">✨ Nutrition facts</div>
                    <p className="text-xs text-stone-500 mt-0.5">The printed menus have no nutrition data. Estimate it with AI for all {activeCatalog.length} items.</p>
                  </div>
                  <button onClick={generateNutrition} disabled={aiBusy || activeCatalog.length === 0}
                    className="px-4 py-2.5 bg-brand-green hover:bg-brand-greenDark disabled:opacity-50 text-white font-bold rounded-xl text-sm whitespace-nowrap">
                    {aiBusy ? 'Estimating…' : '✨ Estimate nutrition'}
                  </button>
                </div>
                {aiMsg && <p className="text-xs text-stone-600 mt-2">{aiMsg}</p>}
              </div>

              {/* preview */}
              <div>
                <div className="text-xs font-bold text-stone-500 uppercase tracking-wide mb-2">Preview · {activeCatalog.length} unique items</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
                  {activeCatalog.map(c => {
                    const n = nutrition[c.nameKey];
                    return (
                      <div key={`${c.category}:${c.id}`} className="rounded-xl border border-stone-200 overflow-hidden bg-white">
                        <div className="h-20 bg-stone-100 bg-cover bg-center" style={{ backgroundImage: `url(${c.image})` }} />
                        <div className="p-2">
                          <div className="text-[13px] font-bold text-stone-800 leading-tight line-clamp-2">{c.name}</div>
                          <div className="text-[11px] text-stone-400 mt-0.5">{c.category === 'family_tray' ? 'Family meal' : 'Boxed'}{c.reusedExistingId ? ' · exists' : ''}</div>
                          {n && <div className="text-[11px] text-emerald-700 font-semibold mt-1">{n.calories} cal{n.allergens.length ? ` · ${n.allergens.join(', ')}` : ''}</div>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* footer */}
            <div className="px-6 py-4 border-t border-stone-200 flex items-center justify-between gap-3 bg-white">
              <p className="text-xs text-stone-500">
                {includeBoxed && `Boxed → ${targetBoxed === 'GLOBAL' ? 'all schools' : schoolName(targetBoxed)}`}
                {includeBoxed && includeAdv && ' · '}
                {includeAdv && `Family → ${targetAdv === 'GLOBAL' ? 'all schools' : targetAdv === 'NONE' ? 'not scheduled' : schoolName(targetAdv)}`}
              </p>
              <div className="flex items-center gap-2">
                <button onClick={onClose} className="px-4 py-2.5 text-stone-600 font-semibold rounded-xl hover:bg-stone-100">Cancel</button>
                <button onClick={runImport} disabled={importing || activeCatalog.length === 0}
                  className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-xl">
                  {importing ? 'Importing…' : `🚀 Import ${activeCatalog.length} items`}
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default MonthlyMenuImporter;
