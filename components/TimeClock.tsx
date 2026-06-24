import React, { useCallback, useEffect, useState } from 'react';
import { auth } from '../lib/firebase';

// Compact clock-in / clock-out widget for hourly staff (kitchen + drivers). Reads the
// caller's open shift from /api/time/clock and shows a live elapsed timer. Renders
// nothing for people who aren't eligible (e.g. salaried office workers).
const TimeClock: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const [state, setState] = useState<{ eligible: boolean; open: any; todayMins: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  const authedFetch = useCallback(async (init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch('/api/time/clock', { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  }, []);

  const load = useCallback(async () => {
    try { const r = await authedFetch(); const d = await r.json(); setState({ eligible: !!d.eligible, open: d.open || null, todayMins: d.todayMins || 0 }); }
    catch { setState(null); }
  }, [authedFetch]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);

  const act = async (action: 'in' | 'out') => {
    setBusy(true);
    try { const r = await authedFetch({ method: 'POST', body: JSON.stringify({ action }) }); const d = await r.json().catch(() => ({})); if (!(r.ok && d.ok)) alert(d.error || 'Could not update the clock.'); await load(); }
    catch { alert('Could not update the clock.'); } finally { setBusy(false); }
  };

  if (!state || !state.eligible) return null;
  const open = state.open;
  const elapsedMin = open ? Math.max(0, Math.floor((now - new Date(open.clockInAt).getTime()) / 60000)) : 0;
  const fmtDur = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;
  const todayTotal = state.todayMins + (open ? elapsedMin : 0);

  return (
    <div className={`flex items-center gap-3 ${compact ? '' : 'bg-white rounded-2xl border border-stone-100 shadow-sm p-4'}`}>
      <div className="flex-1 min-w-0">
        <p className="text-[10px] font-black uppercase tracking-widest text-stone-400">Time clock</p>
        {open
          ? <p className="font-black text-stone-800 text-sm">🟢 On the clock · {fmtDur(elapsedMin)}<span className="text-stone-400 font-bold"> · today {fmtDur(todayTotal)}</span></p>
          : <p className="font-bold text-stone-500 text-sm">Clocked out{state.todayMins ? ` · today ${fmtDur(state.todayMins)}` : ''}</p>}
      </div>
      {open
        ? <button onClick={() => act('out')} disabled={busy} className="px-4 py-2.5 rounded-xl bg-brand-red text-white text-[11px] font-black uppercase tracking-widest hover:bg-red-600 transition-colors disabled:opacity-40 shrink-0">Clock out</button>
        : <button onClick={() => act('in')} disabled={busy} className="px-4 py-2.5 rounded-xl bg-brand-green text-white text-[11px] font-black uppercase tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-40 shrink-0">Clock in</button>}
    </div>
  );
};

export default TimeClock;
