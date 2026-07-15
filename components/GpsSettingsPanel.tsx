// Integrations → GPS tracking. Maps each tracker (by IMEI/deviceId) to a VAN name
// so the live map shows the van rather than the driver — names stay correct when
// drivers swap vans. Detected trackers are listed automatically; you can also
// pre-enter an IMEI before it has reported. Saves to app_config/gps via
// /api/tracking/vans.
import React, { useEffect, useState } from 'react';
import { auth } from '../lib/firebase';

interface Entry { key: string; tracker: string; online?: boolean; detected: boolean; name: string; }

export const GpsSettingsPanel: React.FC = () => {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [newImei, setNewImei] = useState('');
  const [newName, setNewName] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [testing, setTesting] = useState(false);
  const [test, setTest] = useState<{ ok: boolean; text: string } | null>(null);

  const authedFetch = async (init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch('/api/tracking/vans', { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };

  // Real authenticated round-trip to Tuqiang — proves the keys actually work
  // (the "Configured" badge only checks the env vars exist).
  const runTest = async () => {
    setTesting(true); setTest(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/tracking/health', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const d = await r.json();
      if (d?.ok) setTest({ ok: true, text: `✓ Connected — ${d.deviceCount} tracker${d.deviceCount === 1 ? '' : 's'} on the account (${d.online} online).${d.note ? ' ' + d.note : ''}` });
      else if (d?.configured === false) setTest({ ok: false, text: 'Keys not set in Vercel yet.' });
      else setTest({ ok: false, text: `✗ ${d?.error || 'Connection failed.'}${d?.hint ? ' — ' + d.hint : ''}` });
      if (d?.ok) load();
    } catch { setTest({ ok: false, text: 'Could not reach the diagnostic.' }); }
    setTesting(false);
  };

  const load = async () => {
    try {
      const r = await authedFetch();
      const d = await r.json();
      if (!d?.ok) { setConfigured(false); return; }
      setConfigured(!!d.configured);
      const vans: Record<string, string> = d.vans || {};
      const devices: any[] = Array.isArray(d.devices) ? d.devices : [];
      const list: Entry[] = [];
      const used = new Set<string>();
      devices.forEach(dev => {
        const key = (dev.imei || dev.deviceId || '').toString();
        if (!key) return;
        used.add(key);
        list.push({ key, tracker: dev.deviceName || dev.deviceId || key, online: dev.online, detected: true, name: vans[key] || vans[dev.deviceId] || '' });
      });
      // Mapped IMEIs that aren't currently detected.
      Object.keys(vans).forEach(k => { if (!used.has(k)) list.push({ key: k, tracker: '(not detected)', detected: false, name: vans[k] }); });
      setEntries(list);
    } catch { setConfigured(false); }
  };
  useEffect(() => { load(); }, []);

  const setName = (key: string, name: string) => setEntries(es => es.map(e => e.key === key ? { ...e, name } : e));

  const addManual = () => {
    const imei = newImei.trim();
    if (!imei) return;
    if (entries.some(e => e.key === imei)) { setMsg('That IMEI is already in the list.'); return; }
    setEntries(es => [...es, { key: imei, tracker: '(not detected)', detected: false, name: newName.trim() }]);
    setNewImei(''); setNewName(''); setMsg('');
  };

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const vans: Record<string, string> = {};
      entries.forEach(e => { if (e.name.trim()) vans[e.key] = e.name.trim(); });
      const r = await authedFetch({ method: 'POST', body: JSON.stringify({ vans }) });
      const d = await r.json();
      if (d?.ok) { setMsg('✓ Saved — the map shows van names within ~30s.'); }
      else setMsg(d?.error || 'Save failed.');
    } catch { setMsg('Save failed.'); }
    setBusy(false);
  };

  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-black text-stone-800 flex items-center gap-2">🛰️ Van names</h3>
          <p className="text-[13px] font-medium text-stone-500 mt-0.5">Give each GPS tracker a van name. The live map shows the <b>van</b>, so it stays right even when a driver switches vans.</p>
        </div>
        <button onClick={runTest} disabled={testing} className="shrink-0 px-4 py-2 bg-sky-50 hover:bg-sky-100 disabled:opacity-50 text-sky-700 font-black uppercase text-[11px] tracking-widest rounded-xl border border-sky-100">{testing ? 'Testing…' : 'Test connection'}</button>
      </div>
      {test && (
        <div className={`mt-3 rounded-2xl px-4 py-3 text-[12px] font-semibold ${test.ok ? 'bg-emerald-50 border border-emerald-200 text-emerald-700' : 'bg-rose-50 border border-rose-200 text-rose-700'}`}>{test.text}</div>
      )}

      {configured === false && (
        <div className="mt-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-700 text-[12px] font-semibold px-4 py-3">
          GPS keys aren't set yet, so trackers can't be auto-detected. Add <code className="font-mono">TUQIANG_ACCESS_KEY</code> &amp; <code className="font-mono">TUQIANG_ACCESS_SECRET</code> in Vercel — meanwhile you can pre-enter IMEIs + van names below and they'll apply once trackers report.
        </div>
      )}

      <div className="mt-4 rounded-2xl border border-stone-100 overflow-hidden">
        <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-stone-50 text-[10px] font-black uppercase tracking-wider text-stone-400">
          <div className="col-span-5">Tracker (IMEI / device)</div>
          <div className="col-span-7">Van name</div>
        </div>
        <div className="divide-y divide-stone-100">
          {entries.length === 0 && <p className="text-sm text-stone-400 font-medium text-center py-6">No trackers yet. Add one below.</p>}
          {entries.map(e => (
            <div key={e.key} className="grid grid-cols-12 gap-3 px-4 py-3 items-center">
              <div className="col-span-5 min-w-0">
                <p className="font-mono text-[12px] text-stone-700 truncate">{e.key}</p>
                <p className="text-[10px] text-stone-400 truncate">{e.tracker}{e.detected ? (e.online ? ' · online' : ' · offline') : ''}</p>
              </div>
              <div className="col-span-7">
                <input value={e.name} onChange={ev => setName(e.key, ev.target.value)} placeholder="e.g. Van 1" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Manual add */}
      <div className="mt-3 grid grid-cols-12 gap-3 items-end">
        <div className="col-span-5">
          <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1">Add by IMEI</label>
          <input value={newImei} onChange={e => setNewImei(e.target.value)} placeholder="IMEI / device id" className="mt-1 w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-mono text-[12px] text-stone-700 outline-none focus:ring-2 focus:ring-brand-green" />
        </div>
        <div className="col-span-5">
          <input value={newName} onChange={e => setNewName(e.target.value)} placeholder="Van name" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
        </div>
        <div className="col-span-2">
          <button onClick={addManual} className="w-full px-3 py-2 bg-stone-100 hover:bg-stone-200 text-stone-700 font-black uppercase text-[11px] tracking-widest rounded-xl">+ Add</button>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button onClick={save} disabled={busy} className="px-6 py-3 bg-brand-green hover:bg-brand-greenDark disabled:opacity-50 text-white font-black uppercase text-[11px] tracking-widest rounded-xl">{busy ? 'Saving…' : 'Save van names'}</button>
        {msg && <span className="text-[12px] font-bold text-stone-500">{msg}</span>}
      </div>
    </div>
  );
};

export default GpsSettingsPanel;
