// Integrations → GPS → Delivery zones. For each school, set a drop-off location and an
// arrival radius so the delivery-geofence cron auto-confirms a delivery (and notifies the
// school + parents) when a van arrives. Coordinates can be geocoded from the school's
// address with one click (uses the loaded Google Maps JS) or entered by hand. Saves to
// app_config/delivery via /api/tracking/zones.
import React, { useEffect, useState } from 'react';
import { auth } from '../lib/firebase';
import { loadGoogleMaps, googleMapsConfigured } from '../lib/googleMaps';

interface SchoolRow { id: string; name: string; address: string; lat?: number; lng?: number; }
interface ZoneState { lat: string; lng: string; radiusM: string; }

const DEFAULT_RADIUS = 150;

export const DeliveryZonesPanel: React.FC = () => {
  const [enabled, setEnabled] = useState(true);
  const [defaultRadiusM, setDefaultRadiusM] = useState(DEFAULT_RADIUS);
  const [schools, setSchools] = useState<SchoolRow[]>([]);
  const [zones, setZones] = useState<Record<string, ZoneState>>({});
  const [busy, setBusy] = useState(false);
  const [geocoding, setGeocoding] = useState<string | null>(null);
  const [msg, setMsg] = useState('');

  const authedFetch = async (init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch('/api/tracking/zones', { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };

  const load = async () => {
    try {
      const r = await authedFetch();
      const d = await r.json();
      if (!d?.ok) return;
      setEnabled(d.enabled !== false);
      setDefaultRadiusM(Number(d.defaultRadiusM) || DEFAULT_RADIUS);
      const schoolList: SchoolRow[] = Array.isArray(d.schools) ? d.schools : [];
      setSchools(schoolList);
      const z: Record<string, ZoneState> = {};
      for (const [k, v] of Object.entries<any>(d.zones || {})) {
        z[k] = { lat: String(v.lat ?? ''), lng: String(v.lng ?? ''), radiusM: String(v.radiusM ?? '') };
      }
      // Auto-fill from the school's saved coordinates (captured from the Places pick on the
      // school address) for any school that doesn't already have a manually-set zone.
      for (const s of schoolList) {
        if (!z[s.id] && s.lat != null && s.lng != null) {
          z[s.id] = { lat: String(s.lat), lng: String(s.lng), radiusM: '' };
        }
      }
      setZones(z);
    } catch { /* ignore */ }
  };
  useEffect(() => { load(); }, []);

  const setZone = (id: string, patch: Partial<ZoneState>) => setZones(z => ({ ...z, [id]: { lat: '', lng: '', radiusM: '', ...z[id], ...patch } }));

  const geocode = async (s: SchoolRow) => {
    if (!s.address.trim()) { setMsg(`${s.name} has no address on file — enter coordinates by hand.`); return; }
    if (!googleMapsConfigured()) { setMsg('Google Maps key not configured — enter coordinates by hand.'); return; }
    setGeocoding(s.id); setMsg('');
    try {
      const maps = await loadGoogleMaps();
      const geocoder = new maps.Geocoder();
      const { results } = await geocoder.geocode({ address: s.address });
      const loc = results?.[0]?.geometry?.location;
      if (!loc) throw new Error('No match for that address.');
      setZone(s.id, { lat: String(loc.lat().toFixed(6)), lng: String(loc.lng().toFixed(6)) });
      setMsg(`✓ Located ${s.name}.`);
    } catch (e: any) { setMsg(`Geocode failed for ${s.name}: ${e?.message || 'try entering coordinates by hand.'}`); }
    setGeocoding(null);
  };

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const out: Record<string, any> = {};
      for (const [id, z] of Object.entries(zones) as [string, ZoneState][]) {
        const lat = parseFloat(z.lat), lng = parseFloat(z.lng);
        if (!Number.isFinite(lat) || !Number.isFinite(lng)) continue;
        out[id] = { lat, lng, radiusM: Math.max(30, parseInt(z.radiusM || '', 10) || defaultRadiusM) };
      }
      const r = await authedFetch({ method: 'POST', body: JSON.stringify({ enabled, defaultRadiusM, zones: out }) });
      const d = await r.json();
      if (d?.ok) setMsg(`✓ Saved — ${Object.keys(out).length} zone${Object.keys(out).length === 1 ? '' : 's'} active.`);
      else setMsg(d?.error || 'Save failed.');
    } catch { setMsg('Save failed.'); }
    setBusy(false);
  };

  const configuredCount = (Object.values(zones) as ZoneState[]).filter(z => parseFloat(z.lat) && parseFloat(z.lng)).length;

  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-black text-stone-800 flex items-center gap-2">📍 Delivery zones</h3>
          <p className="text-[13px] font-medium text-stone-500 mt-0.5">When a van arrives at a school, the delivery is auto-confirmed and the school + parents are notified. Set each school's drop-off location and arrival radius.</p>
        </div>
        <label className="flex items-center gap-2 text-[12px] font-bold text-stone-600 cursor-pointer shrink-0">
          <input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} className="w-4 h-4 accent-brand-green" />
          Auto-confirm on
        </label>
      </div>

      <div className="mt-4 flex items-center gap-3 flex-wrap">
        <label className="text-[12px] font-bold text-stone-600">Default radius (m)</label>
        <input type="number" min={30} value={defaultRadiusM} onChange={e => setDefaultRadiusM(Math.max(30, Number(e.target.value) || DEFAULT_RADIUS))} className="w-28 bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
        <span className="text-[11px] text-stone-400 font-medium">{configuredCount} of {schools.length} schools located</span>
      </div>

      <div className="mt-4 rounded-2xl border border-stone-100 overflow-hidden">
        <div className="hidden sm:grid grid-cols-12 gap-3 px-4 py-2.5 bg-stone-50 text-[10px] font-black uppercase tracking-wider text-stone-400">
          <div className="col-span-4">School</div>
          <div className="col-span-3">Latitude</div>
          <div className="col-span-3">Longitude</div>
          <div className="col-span-2">Radius (m)</div>
        </div>
        <div className="divide-y divide-stone-100">
          {schools.length === 0 && <p className="text-sm text-stone-400 font-medium text-center py-6">No schools yet.</p>}
          {schools.map(s => {
            const z = zones[s.id] || { lat: '', lng: '', radiusM: '' };
            return (
              <div key={s.id} className="grid grid-cols-12 gap-3 px-4 py-3 items-center">
                <div className="col-span-12 sm:col-span-4 min-w-0">
                  <p className="font-bold text-[13px] text-stone-800 truncate">{s.name}</p>
                  <p className="text-[10px] text-stone-400 truncate">{s.address || 'No address on file'}</p>
                  <button onClick={() => geocode(s)} disabled={geocoding === s.id} className="mt-1 text-[10px] font-black uppercase tracking-wide text-brand-green hover:text-brand-greenDark disabled:opacity-50">
                    {geocoding === s.id ? 'Locating…' : '📍 Geocode address'}
                  </button>
                </div>
                <div className="col-span-4 sm:col-span-3">
                  <input value={z.lat} onChange={e => setZone(s.id, { lat: e.target.value })} placeholder="lat" inputMode="decimal" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-mono text-[12px] text-stone-700 outline-none focus:ring-2 focus:ring-brand-green" />
                </div>
                <div className="col-span-4 sm:col-span-3">
                  <input value={z.lng} onChange={e => setZone(s.id, { lng: e.target.value })} placeholder="lng" inputMode="decimal" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-mono text-[12px] text-stone-700 outline-none focus:ring-2 focus:ring-brand-green" />
                </div>
                <div className="col-span-4 sm:col-span-2">
                  <input value={z.radiusM} onChange={e => setZone(s.id, { radiusM: e.target.value })} placeholder={String(defaultRadiusM)} inputMode="numeric" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button onClick={save} disabled={busy} className="px-6 py-3 bg-brand-green hover:bg-brand-greenDark disabled:opacity-50 text-white font-black uppercase text-[11px] tracking-widest rounded-xl">{busy ? 'Saving…' : 'Save delivery zones'}</button>
        {msg && <span className="text-[12px] font-bold text-stone-500">{msg}</span>}
      </div>
    </div>
  );
};

export default DeliveryZonesPanel;
