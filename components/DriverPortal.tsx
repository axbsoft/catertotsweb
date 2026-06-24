import React, { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';
import { User, DeliveryRun } from '../types';
import logo from '../src/assets/images/Webp.svg';

// Read a File as a base64 data URL (for the server upload endpoint).
const fileToDataUrl = (file: File): Promise<string> => new Promise((resolve, reject) => {
  const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = reject; r.readAsDataURL(file);
});

// Driver app: clock in → food loaded → deliver each school → back at HQ → clock out,
// plus a vehicle-expense logger. All milestones are timestamped server-side. Built
// mobile-first with big tap targets. No GPS hardware involved.
const localDate = () => new Date().toLocaleDateString('en-CA'); // YYYY-MM-DD, device's day

const DriverPortal: React.FC<{ user: User }> = ({ user }) => {
  const [tab, setTab] = useState<'run' | 'expenses' | 'shifts'>('run');
  const [run, setRun] = useState<DeliveryRun & { deliveredCount?: number; stopCount?: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const date = localDate();

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  }, []);

  const loadRun = useCallback(async () => {
    try { const r = await authedFetch(`/api/driver/run?date=${date}`); const d = await r.json(); setRun(d?.run || null); }
    catch { /* ignore */ } finally { setLoading(false); }
  }, [authedFetch, date]);
  useEffect(() => { loadRun(); }, [loadRun]);

  // Upload through the server (Admin SDK) so it doesn't depend on client Storage rules.
  const uploadImage = async (folder: string, file: File): Promise<string> => {
    const dataUrl = await fileToDataUrl(file);
    const r = await authedFetch('/api/upload/image', { method: 'POST', body: JSON.stringify({ folder, dataUrl }) });
    const d = await r.json().catch(() => ({}));
    if (!(r.ok && d.ok && d.url)) throw new Error(d.error || 'upload failed');
    return d.url as string;
  };

  const act = async (action: string, extra: any = {}) => {
    setBusy(true);
    try {
      const r = await authedFetch('/api/driver/run', { method: 'POST', body: JSON.stringify({ action, date, ...extra }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) setRun(d.run); else { alert(d.error || 'Could not update the run.'); return; }
      // The driver's run clock-in/out is also their company time clock (one tap, both).
      if (action === 'clock-in') await authedFetch('/api/time/clock', { method: 'POST', body: JSON.stringify({ action: 'in' }) }).catch(() => {});
      if (action === 'clock-out') await authedFetch('/api/time/clock', { method: 'POST', body: JSON.stringify({ action: 'out' }) }).catch(() => {});
    } catch { alert('Could not update the run.'); } finally { setBusy(false); }
  };

  const deliver = async (schoolId: string, withPhoto: boolean) => {
    let photoUrl = '';
    if (withPhoto) {
      const input = document.createElement('input');
      input.type = 'file'; input.accept = 'image/*'; (input as any).capture = 'environment';
      const file: File | null = await new Promise(resolve => { input.onchange = () => resolve(input.files?.[0] || null); input.click(); });
      if (file) { setBusy(true); try { photoUrl = await uploadImage('driver_pod', file); } catch { /* optional */ } setBusy(false); }
    }
    await act('deliver', { schoolId, ...(photoUrl ? { photoUrl } : {}) });
  };

  const fmtT = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
  const status = run?.status || 'not_started';
  const allDelivered = (run?.stopCount || 0) > 0 && run?.deliveredCount === run?.stopCount;

  return (
    <div className="max-w-xl mx-auto px-4 pb-24 pt-2 animate-in fade-in">
      <div className="flex items-center gap-3 mb-5">
        <img src={logo} alt="CaterTots" className="h-9 w-auto object-contain" referrerPolicy="no-referrer" />
        <div>
          <h1 className="text-xl font-black text-stone-800 font-display leading-none">Hi {user.name?.split(' ')[0] || 'Driver'} 👋</h1>
          <p className="text-xs font-bold text-stone-400">{new Date(date + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}</p>
        </div>
      </div>

      <div className="inline-flex bg-stone-100 rounded-2xl p-1 mb-5 w-full">
        {(['run', 'expenses', 'shifts'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)} className={`flex-1 px-3 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${tab === t ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400'}`}>{t === 'run' ? 'Run' : t === 'expenses' ? 'Expenses' : 'Shifts'}</button>
        ))}
      </div>

      {tab === 'run' && (loading ? <p className="text-center text-stone-400 font-bold py-16">Loading…</p> : (
        <div className="space-y-4">
          {/* Step 1: clock in */}
          {status === 'not_started' ? (
            <button onClick={() => act('clock-in')} disabled={busy} className="w-full py-5 bg-brand-green text-white rounded-3xl font-black uppercase tracking-widest text-sm shadow-lg shadow-brand-green/20 disabled:opacity-40">🕐 Clock in & start run</button>
          ) : (
            <div className="bg-white rounded-3xl border border-stone-100 shadow-sm p-5">
              <div className="grid grid-cols-2 gap-y-2 text-sm">
                <span className="font-bold text-stone-400">Clocked in</span><span className="font-black text-stone-800 text-right">{fmtT(run?.clockInAt) || '—'}</span>
                <span className="font-bold text-stone-400">Food loaded</span><span className="font-black text-stone-800 text-right">{fmtT(run?.loadedAt) || '—'}</span>
                <span className="font-bold text-stone-400">Back at HQ</span><span className="font-black text-stone-800 text-right">{fmtT(run?.returnedAt) || '—'}</span>
              </div>
            </div>
          )}

          {/* Step 2: food loaded */}
          {status === 'clocked_in' && (
            <button onClick={() => act('loaded')} disabled={busy} className="w-full py-5 bg-orange-500 text-white rounded-3xl font-black uppercase tracking-widest text-sm shadow-lg shadow-orange-500/20 disabled:opacity-40">📦 Food loaded — start deliveries</button>
          )}

          {/* Step 3: stops */}
          {(status === 'loaded' || status === 'en_route' || status === 'returned' || status === 'done') && (
            <div className="space-y-3">
              <p className="text-[11px] font-black uppercase tracking-widest text-stone-400 px-1">Stops · {run?.deliveredCount}/{run?.stopCount} delivered</p>
              {(run?.stops || []).length === 0 && <p className="bg-white rounded-2xl border border-stone-100 p-5 text-center text-stone-400 font-bold text-sm">No school deliveries scheduled today.</p>}
              {(run?.stops || []).map(s => (
                <div key={s.schoolId} className={`bg-white rounded-2xl border p-4 ${s.status === 'delivered' ? 'border-emerald-200 bg-emerald-50/40' : 'border-stone-100'}`}>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-black text-stone-800 truncate">{s.schoolName}</p>
                      <p className="text-xs font-bold text-stone-400">{s.mealCount} meal{s.mealCount === 1 ? '' : 's'}{s.status === 'delivered' ? ` · delivered ${fmtT(s.deliveredAt)}` : ''}</p>
                    </div>
                    {s.status === 'delivered'
                      ? <button onClick={() => act('undo-deliver', { schoolId: s.schoolId })} disabled={busy} className="shrink-0 text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600">Undo</button>
                      : (
                        <div className="flex gap-2 shrink-0">
                          <button onClick={() => deliver(s.schoolId, true)} disabled={busy} title="Deliver with photo" className="w-11 h-11 rounded-xl bg-stone-100 text-stone-600 flex items-center justify-center text-lg disabled:opacity-40">📷</button>
                          <button onClick={() => deliver(s.schoolId, false)} disabled={busy} className="px-4 h-11 rounded-xl bg-emerald-500 text-white text-xs font-black uppercase tracking-wide disabled:opacity-40">Delivered</button>
                        </div>
                      )}
                  </div>
                  {s.photoUrl && <img src={s.photoUrl} alt="proof" className="mt-3 rounded-xl w-full max-h-40 object-cover" />}
                </div>
              ))}
            </div>
          )}

          {/* Step 4 & 5: return / clock out */}
          {(status === 'loaded' || status === 'en_route') && (
            <button onClick={() => act('return')} disabled={busy} className={`w-full py-5 rounded-3xl font-black uppercase tracking-widest text-sm shadow-lg disabled:opacity-40 ${allDelivered ? 'bg-stone-900 text-white shadow-stone-300' : 'bg-white text-stone-600 border border-stone-200 shadow-none'}`}>🏠 Back at HQ</button>
          )}
          {status === 'returned' && (
            <button onClick={() => act('clock-out')} disabled={busy} className="w-full py-5 bg-brand-red text-white rounded-3xl font-black uppercase tracking-widest text-sm shadow-lg shadow-brand-red/20 disabled:opacity-40">✅ Clock out — end shift</button>
          )}
          {status === 'done' && (
            <div className="bg-emerald-50 border border-emerald-100 rounded-3xl p-6 text-center">
              <p className="text-3xl mb-1">🎉</p>
              <p className="font-black text-emerald-700">Shift complete — clocked out {fmtT(run?.clockOutAt)}. Nice work!</p>
            </div>
          )}
        </div>
      ))}

      {tab === 'expenses' && <Expenses authedFetch={authedFetch} uploadImage={uploadImage} />}
      {tab === 'shifts' && <Shifts authedFetch={authedFetch} />}
    </div>
  );
};

// --- Worked-shift history ---
const Shifts: React.FC<{ authedFetch: (u: string, i?: RequestInit) => Promise<Response> }> = ({ authedFetch }) => {
  const [recent, setRecent] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => { (async () => { try { const r = await authedFetch('/api/time/clock'); const d = await r.json(); setRecent(Array.isArray(d?.recent) ? d.recent : []); } catch { /* ignore */ } finally { setLoading(false); } })(); }, [authedFetch]);
  const fmtDur = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;
  const fmtDay = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  const fmtT = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—';
  const totalMin = recent.reduce((s, e) => s + (e.durationMins || 0), 0);
  return (
    <div className="space-y-4">
      <div className="bg-white rounded-3xl border border-stone-100 shadow-sm p-5 flex items-center justify-between">
        <p className="font-black text-stone-800">Recent shifts</p>
        <p className="text-sm font-bold text-stone-400">{fmtDur(totalMin)} total</p>
      </div>
      {loading ? <p className="text-center text-stone-400 font-bold py-10">Loading…</p> : recent.length === 0 ? (
        <p className="bg-white rounded-2xl border border-stone-100 p-5 text-center text-stone-400 font-bold text-sm">No shifts yet — they'll show here once you clock in and out.</p>
      ) : (
        <div className="space-y-2">
          {recent.filter(e => e.clockOutAt).map(e => (
            <div key={e.id} className="bg-white rounded-2xl border border-stone-100 p-4 flex items-center justify-between gap-3">
              <div className="min-w-0"><p className="font-black text-stone-800 text-sm">{fmtDay(e.date)}</p><p className="text-[11px] font-bold text-stone-400">{fmtT(e.clockInAt)} → {fmtT(e.clockOutAt)}</p></div>
              <span className="font-black text-stone-800 shrink-0">{fmtDur(e.durationMins)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// --- Vehicle expense logger ---
const Expenses: React.FC<{ authedFetch: (u: string, i?: RequestInit) => Promise<Response>; uploadImage: (folder: string, file: File) => Promise<string> }> = ({ authedFetch, uploadImage }) => {
  const [list, setList] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ category: 'gas', amount: '', date: localDate(), vehicle: '', note: '', receiptUrl: '' });
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try { const r = await authedFetch('/api/driver/expense'); const d = await r.json(); setList(Array.isArray(d?.expenses) ? d.expenses : []); }
    catch { /* ignore */ } finally { setLoading(false); }
  }, [authedFetch]);
  useEffect(() => { load(); }, [load]);

  const pickReceipt = async (file?: File) => {
    if (!file) return;
    setBusy(true);
    try { const url = await uploadImage('driver_receipts', file); setForm(f => ({ ...f, receiptUrl: url })); }
    catch { alert('Could not upload the receipt image.'); } finally { setBusy(false); }
  };

  const submit = async () => {
    if (!(Number(form.amount) > 0)) { alert('Enter an amount.'); return; }
    setBusy(true);
    try {
      const r = await authedFetch('/api/driver/expense', { method: 'POST', body: JSON.stringify({ action: 'add', ...form, amount: Number(form.amount) }) });
      const d = await r.json().catch(() => ({}));
      if (r.ok && d.ok) { setForm({ category: 'gas', amount: '', date: localDate(), vehicle: '', note: '', receiptUrl: '' }); await load(); }
      else alert(d.error || 'Could not save the expense.');
    } catch { alert('Could not save the expense.'); } finally { setBusy(false); }
  };

  const icon: Record<string, string> = { gas: '⛽', oil: '🛢️', maintenance: '🔧', tolls: '🛣️', other: '🧾' };
  const inputCls = 'w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-3 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-orange-200';

  return (
    <div className="space-y-5">
      <div className="bg-white rounded-3xl border border-stone-100 shadow-sm p-5 space-y-3">
        <p className="font-black text-stone-800">Log an expense</p>
        <div className="grid grid-cols-2 gap-3">
          <select value={form.category} onChange={e => setForm(f => ({ ...f, category: e.target.value }))} className={inputCls}>
            <option value="gas">⛽ Gas</option><option value="oil">🛢️ Oil change</option><option value="maintenance">🔧 Maintenance</option><option value="tolls">🛣️ Tolls</option><option value="other">🧾 Other</option>
          </select>
          <input type="number" inputMode="decimal" value={form.amount} onChange={e => setForm(f => ({ ...f, amount: e.target.value }))} placeholder="$ Amount" className={inputCls} />
          <input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} className={inputCls} />
          <input value={form.vehicle} onChange={e => setForm(f => ({ ...f, vehicle: e.target.value }))} placeholder="Van / plate (optional)" className={inputCls} />
        </div>
        <input value={form.note} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} placeholder="Note (optional)" className={inputCls} />
        <div className="flex items-center gap-3">
          <input ref={fileRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={e => pickReceipt(e.target.files?.[0] || undefined)} />
          <button onClick={() => fileRef.current?.click()} disabled={busy} className="flex-1 py-3 bg-stone-100 rounded-xl text-xs font-black uppercase tracking-wide text-stone-600 disabled:opacity-40">{form.receiptUrl ? '✅ Receipt added' : '📷 Add receipt photo'}</button>
          {form.receiptUrl && <img src={form.receiptUrl} alt="receipt" className="w-12 h-12 rounded-lg object-cover" />}
        </div>
        <button onClick={submit} disabled={busy} className="w-full py-4 bg-brand-green text-white rounded-2xl font-black uppercase tracking-widest text-xs disabled:opacity-40">{busy ? 'Saving…' : 'Save expense'}</button>
      </div>

      <div>
        <p className="text-[11px] font-black uppercase tracking-widest text-stone-400 px-1 mb-2">Recent</p>
        {loading ? <p className="text-center text-stone-400 font-bold py-6">Loading…</p> : list.length === 0 ? (
          <p className="bg-white rounded-2xl border border-stone-100 p-5 text-center text-stone-400 font-bold text-sm">No expenses logged yet.</p>
        ) : (
          <div className="space-y-2">
            {list.map(e => (
              <div key={e.id} className="bg-white rounded-2xl border border-stone-100 p-4 flex items-center gap-3">
                <span className="text-xl">{icon[e.category] || '🧾'}</span>
                <div className="flex-1 min-w-0">
                  <p className="font-black text-stone-800 capitalize">{e.category}{e.vehicle ? ` · ${e.vehicle}` : ''}</p>
                  <p className="text-xs font-bold text-stone-400">{e.date}{e.note ? ` · ${e.note}` : ''}</p>
                </div>
                {e.receiptUrl && <a href={e.receiptUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-black uppercase text-stone-400 hover:text-stone-600">Receipt</a>}
                <span className="font-black text-stone-800">${Number(e.amount).toFixed(2)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default DriverPortal;
