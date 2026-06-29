// Admin editor for the loyalty rewards catalog (Marketing → Rewards). Staff/admin can
// add, edit, reorder-by-list, and delete rewards. Saves to app_config/loyalty via the
// secure endpoint; the parent rewards card and server redemption read the same catalog.
import React, { useEffect, useState } from 'react';
import { fetchLoyaltyCatalog, saveLoyaltyCatalog } from '../services/loyaltyService';
import type { LoyaltyReward } from '../shared/loyaltyCatalog';

const blank = (): LoyaltyReward => ({ id: '', emoji: '🎁', label: '', blurb: '', cost: 200, credit: 2 });

const RewardsCatalogEditor: React.FC = () => {
  const [rows, setRows] = useState<LoyaltyReward[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  useEffect(() => { fetchLoyaltyCatalog().then(r => { setRows(r); setLoading(false); }).catch(() => setLoading(false)); }, []);

  const update = (i: number, patch: Partial<LoyaltyReward>) => setRows(rs => rs.map((r, idx) => idx === i ? { ...r, ...patch } : r));
  const remove = (i: number) => setRows(rs => rs.filter((_, idx) => idx !== i));
  const add = () => setRows(rs => [...rs, blank()]);
  // Reorder by dragging the grip handle — the catalog is an ordered array, so this is the
  // order parents see, and it persists on Save.
  const moveRow = (from: number, to: number) => setRows(rs => {
    if (from === to || from < 0 || to < 0 || from >= rs.length || to >= rs.length) return rs;
    const next = [...rs]; const [m] = next.splice(from, 1); next.splice(to, 0, m); return next;
  });

  const save = async () => {
    setSaving(true); setMsg(null);
    const cleaned = rows.map(r => ({ ...r, label: r.label.trim() })).filter(r => r.label && Number(r.cost) > 0);
    const res = await saveLoyaltyCatalog(cleaned);
    setSaving(false);
    if (res.ok) { setRows(res.rewards as LoyaltyReward[] || cleaned); setMsg({ kind: 'ok', text: `Saved ${(res.rewards || cleaned).length} rewards. Parents see them instantly.` }); }
    else setMsg({ kind: 'err', text: res.error || 'Could not save.' });
  };

  if (loading) return <p className="text-sm font-bold text-stone-400 py-10 text-center">Loading rewards…</p>;

  return (
    <div className="space-y-4 max-w-3xl">
      <div className="bg-amber-50 border border-amber-100 rounded-2xl px-4 py-3">
        <p className="text-[12px] font-bold text-amber-800 leading-snug">Parents earn <b>10 points per lunch</b>. Here you set what they can spend points on. <b>Cost</b> = points to redeem; <b>Credit</b> = dollars added to their wallet (applies at checkout). Changes go live for everyone immediately.</p>
      </div>

      <div className="space-y-2">
        {rows.map((r, i) => (
          <div
            key={i}
            onDragOver={e => { e.preventDefault(); }}
            onDrop={() => { if (dragIdx !== null) moveRow(dragIdx, i); setDragIdx(null); }}
            className={`flex flex-wrap items-end gap-2 bg-white border rounded-2xl p-3 transition-colors ${dragIdx === i ? 'opacity-50 border-brand-green' : 'border-stone-200'}`}
          >
            <span
              draggable
              onDragStart={() => setDragIdx(i)}
              onDragEnd={() => setDragIdx(null)}
              title="Drag to reorder"
              className="self-stretch flex items-center px-1 text-lg text-stone-300 hover:text-stone-500 cursor-grab active:cursor-grabbing select-none"
              aria-hidden
            >⠿</span>
            <label className="flex flex-col">
              <span className="text-[9px] font-black uppercase tracking-widest text-stone-400 mb-1">Icon</span>
              <input value={r.emoji} onChange={e => update(i, { emoji: e.target.value })} className="w-14 text-center bg-stone-50 border border-stone-200 rounded-lg py-2 text-lg outline-none focus:ring-2 focus:ring-brand-green" />
            </label>
            <label className="flex flex-col flex-1 min-w-[140px]">
              <span className="text-[9px] font-black uppercase tracking-widest text-stone-400 mb-1">Reward</span>
              <input value={r.label} onChange={e => update(i, { label: e.target.value })} placeholder="Free drink" className="bg-stone-50 border border-stone-200 rounded-lg py-2 px-2.5 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
            </label>
            <label className="flex flex-col flex-1 min-w-[160px]">
              <span className="text-[9px] font-black uppercase tracking-widest text-stone-400 mb-1">Description</span>
              <input value={r.blurb} onChange={e => update(i, { blurb: e.target.value })} placeholder="Milk, juice or water on us" className="bg-stone-50 border border-stone-200 rounded-lg py-2 px-2.5 font-medium text-stone-600 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
            </label>
            <label className="flex flex-col">
              <span className="text-[9px] font-black uppercase tracking-widest text-stone-400 mb-1">Cost (pts)</span>
              <input type="number" min={1} value={r.cost} onChange={e => update(i, { cost: Number(e.target.value) })} className="w-24 bg-stone-50 border border-stone-200 rounded-lg py-2 px-2.5 font-black text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
            </label>
            <label className="flex flex-col">
              <span className="text-[9px] font-black uppercase tracking-widest text-stone-400 mb-1">Credit ($)</span>
              <input type="number" min={0} step="0.5" value={r.credit} onChange={e => update(i, { credit: Number(e.target.value) })} className="w-24 bg-stone-50 border border-stone-200 rounded-lg py-2 px-2.5 font-black text-brand-green text-sm outline-none focus:ring-2 focus:ring-brand-green" />
            </label>
            <button onClick={() => remove(i)} title="Delete reward" className="w-9 h-9 rounded-lg bg-stone-100 hover:bg-rose-100 hover:text-rose-600 text-stone-400 flex items-center justify-center transition-colors shrink-0">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg>
            </button>
          </div>
        ))}
        {rows.length === 0 && <p className="text-sm font-bold text-stone-400 py-6 text-center">No rewards yet — add one below.</p>}
      </div>

      <button onClick={add} className="w-full py-3 border-2 border-dashed border-stone-200 rounded-2xl text-stone-500 font-black uppercase text-xs tracking-widest hover:border-brand-green hover:text-brand-green transition-colors">+ Add reward</button>

      <div className="flex items-center gap-3 pt-1">
        <button onClick={save} disabled={saving} className="px-6 py-3 bg-brand-green hover:bg-brand-greenDark disabled:opacity-50 text-white font-black rounded-xl uppercase text-xs tracking-widest shadow-lg shadow-brand-green/20">{saving ? 'Saving…' : 'Save catalog'}</button>
        {msg && <p className={`text-sm font-bold ${msg.kind === 'ok' ? 'text-emerald-600' : 'text-rose-600'}`}>{msg.text}</p>}
      </div>
    </div>
  );
};

export default RewardsCatalogEditor;
