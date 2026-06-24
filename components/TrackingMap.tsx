import React, { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';

// Live van tracking map for admins. Renders with Leaflet (loaded from CDN — no API
// key, free OpenStreetMap tiles) and reads positions from /api/tracking/positions
// (Tuqiang, polled on-demand only while this is open). Also replays a van's route
// for a chosen day via /api/tracking/history.
let leafletPromise: Promise<any> | null = null;
function loadLeaflet(): Promise<any> {
  if ((window as any).L) return Promise.resolve((window as any).L);
  if (leafletPromise) return leafletPromise;
  leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    s.onload = () => resolve((window as any).L);
    s.onerror = reject;
    document.head.appendChild(s);
  });
  return leafletPromise;
}

const TrackingMap: React.FC = () => {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<Record<string, any>>({});
  const routeRef = useRef<any>(null);
  const [devices, setDevices] = useState<any[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [sel, setSel] = useState('');
  const [histDate, setHistDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [updatedAt, setUpdatedAt] = useState<string>('');

  const authedFetch = useCallback(async (url: string) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  }, []);

  // Init the map once Leaflet is ready.
  useEffect(() => {
    let cancelled = false;
    loadLeaflet().then((L) => {
      if (cancelled || !mapEl.current || mapRef.current) return;
      const map = L.map(mapEl.current).setView([39.5, -98.35], 4); // US center
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap', maxZoom: 19 }).addTo(map);
      mapRef.current = map;
    }).catch(() => setError('Could not load the map.'));
    return () => { cancelled = true; if (mapRef.current) { mapRef.current.remove(); mapRef.current = null; } markersRef.current = {}; };
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await authedFetch('/api/tracking/positions');
      const d = await r.json();
      if (d?.configured === false) { setConfigured(false); return; }
      setConfigured(true);
      setDevices(d.devices || []);
      setUpdatedAt(d.time ? new Date(d.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '');
      const L = (window as any).L; const map = mapRef.current;
      if (!L || !map) return;
      const seen = new Set<string>();
      (d.devices || []).forEach((dev: any) => {
        seen.add(dev.deviceId);
        const icon = L.divIcon({ html: `<div style="font-size:24px;line-height:1">${dev.online ? '🚚' : '🅿️'}</div>`, className: '', iconSize: [24, 24], iconAnchor: [12, 12] });
        const popup = `<b>${dev.name}</b><br>${dev.online ? 'Online' : 'Offline'} · ${Math.round(dev.speed)} km/h${dev.battery != null ? ` · 🔋${dev.battery}%` : ''}<br><span style="color:#888">${dev.lastPosTime || ''}</span>`;
        if (markersRef.current[dev.deviceId]) {
          markersRef.current[dev.deviceId].setLatLng([dev.lat, dev.lng]).setIcon(icon).bindPopup(popup);
        } else {
          markersRef.current[dev.deviceId] = L.marker([dev.lat, dev.lng], { icon }).bindPopup(popup).addTo(map);
        }
      });
      // Drop stale markers.
      Object.keys(markersRef.current).forEach(id => { if (!seen.has(id)) { map.removeLayer(markersRef.current[id]); delete markersRef.current[id]; } });
      // Fit to vans on first load.
      const pts = (d.devices || []).map((x: any) => [x.lat, x.lng]);
      if (pts.length && !(map as any)._fitOnce) { map.fitBounds(pts, { padding: [40, 40], maxZoom: 13 }); (map as any)._fitOnce = true; }
    } catch { setError('Could not load van positions.'); }
  }, [authedFetch]);

  // Poll while mounted (this component only renders when the admin opens the map).
  useEffect(() => {
    refresh();
    const id = setInterval(refresh, 20000);
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [refresh]);

  const showRoute = async () => {
    if (!sel) return;
    try {
      const r = await authedFetch(`/api/tracking/history?deviceId=${encodeURIComponent(sel)}&date=${histDate}`);
      const d = await r.json();
      const L = (window as any).L; const map = mapRef.current;
      if (!L || !map) return;
      if (routeRef.current) { map.removeLayer(routeRef.current); routeRef.current = null; }
      const latlngs = (d.points || []).map((p: any) => [p.lat, p.lng]);
      if (!latlngs.length) { alert('No track points for that day.'); return; }
      routeRef.current = L.polyline(latlngs, { color: '#2F8F4F', weight: 4, opacity: 0.8 }).addTo(map);
      map.fitBounds(latlngs, { padding: [40, 40] });
    } catch { alert('Could not load the route.'); }
  };

  if (configured === false) {
    return (
      <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm text-center">
        <p className="text-4xl mb-2">🛰️</p>
        <p className="font-black text-stone-800">GPS tracking isn't connected yet</p>
        <p className="text-sm text-stone-500 font-medium mt-1">Add your Tuqiang API keys (TUQIANG_ACCESS_KEY / TUQIANG_ACCESS_SECRET) on the server, then refresh.</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 px-2">
        <p className="text-sm font-black text-stone-800 uppercase tracking-wide">Live map <span className="text-stone-400 normal-case font-bold tracking-normal">· {devices.length} van{devices.length === 1 ? '' : 's'}{updatedAt ? ` · ${updatedAt}` : ''}</span></p>
        <div className="flex items-center gap-2">
          <select value={sel} onChange={e => setSel(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200">
            <option value="">Route replay — pick a van</option>
            {devices.map(d => <option key={d.deviceId} value={d.deviceId}>{d.name}</option>)}
          </select>
          <input type="date" value={histDate} onChange={e => setHistDate(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
          <button onClick={showRoute} disabled={!sel} className="px-3 py-2 bg-stone-900 text-white rounded-xl text-[11px] font-black uppercase tracking-wide hover:bg-black transition-colors disabled:opacity-40">Show route</button>
        </div>
      </div>
      {error && <p className="text-rose-500 text-xs font-bold px-2 mb-2">{error}</p>}
      <div ref={mapEl} className="w-full rounded-2xl overflow-hidden" style={{ height: 420 }} />
    </div>
  );
};

export default TrackingMap;
