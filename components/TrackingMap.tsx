import React, { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';
import { loadGoogleMaps, googleMapsConfigured } from '../lib/googleMaps';

// Live van tracking map for admins. Renders with the Google Maps JS API and reads
// positions from /api/tracking/positions (Tuqiang, polled on-demand only while this
// is open). Also replays a van's route for a chosen day via /api/tracking/history.
const TrackingMap: React.FC = () => {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const infoRef = useRef<any>(null);
  const markersRef = useRef<Record<string, any>>({});
  const routeRef = useRef<any>(null);
  const fitOnceRef = useRef(false);
  const [devices, setDevices] = useState<any[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const [error, setError] = useState('');
  const [sel, setSel] = useState('');
  const [histDate, setHistDate] = useState(() => new Date().toLocaleDateString('en-CA'));
  const [updatedAt, setUpdatedAt] = useState<string>('');
  const [routeInfo, setRouteInfo] = useState<string>('');

  const authedFetch = useCallback(async (url: string) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  }, []);

  // Init the map once the Google Maps JS API is ready.
  useEffect(() => {
    let cancelled = false;
    if (!googleMapsConfigured()) { setMapsReady(false); setError('Google Maps key is not configured (set VITE_GOOGLE_MAPS_API_KEY).'); return; }
    loadGoogleMaps().then((maps) => {
      if (cancelled || !mapEl.current || mapRef.current) return;
      const map = new maps.Map(mapEl.current, {
        center: { lat: 39.5, lng: -98.35 }, // US center
        zoom: 4,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        clickableIcons: false,
      });
      mapRef.current = map;
      infoRef.current = new maps.InfoWindow();
      setMapsReady(true);
    }).catch(() => setError('Could not load the map.'));
    return () => {
      cancelled = true;
      Object.values(markersRef.current).forEach((m: any) => { try { m.setMap(null); } catch { /* noop */ } });
      markersRef.current = {};
      if (routeRef.current) { try { routeRef.current.setMap(null); } catch { /* noop */ } routeRef.current = null; }
      mapRef.current = null;
      infoRef.current = null;
      fitOnceRef.current = false;
    };
  }, []);

  // An emoji "pin" — a classic marker with a label and an invisible icon, so the
  // van shows as a 🚚/🅿️ glyph without pulling in Advanced Markers (which need a mapId).
  const vanMarkerOptions = useCallback((maps: any, dev: any) => ({
    position: { lat: dev.lat, lng: dev.lng },
    label: { text: dev.online ? '🚚' : '🅿️', fontSize: '22px' },
    icon: { path: maps.SymbolPath.CIRCLE, scale: 0, fillOpacity: 0, strokeOpacity: 0 },
    title: dev.name,
  }), []);

  // Device fields come from the external (Tuqiang) tracking API, so escape any string
  // we drop into this raw HTML set via InfoWindow.setContent.
  const escHtml = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
  const popupHtml = (dev: any) =>
    `<div style="font-family:system-ui;min-width:140px"><b>${escHtml(dev.name)}</b><br>${dev.online ? 'Online' : 'Offline'} · ${Math.round(dev.speed)} km/h${dev.battery != null ? ` · 🔋${escHtml(dev.battery)}%` : ''}<br><span style="color:#888">${escHtml(dev.lastPosTime || '')}</span></div>`;

  const refresh = useCallback(async () => {
    try {
      const r = await authedFetch('/api/tracking/positions');
      const d = await r.json();
      if (d?.configured === false) { setConfigured(false); return; }
      setConfigured(true);
      setDevices(d.devices || []);
      setUpdatedAt(d.time ? new Date(d.time).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' }) : '');
      const maps = (window as any).google?.maps; const map = mapRef.current;
      if (!maps || !map) return;
      const seen = new Set<string>();
      (d.devices || []).forEach((dev: any) => {
        seen.add(dev.deviceId);
        let m = markersRef.current[dev.deviceId];
        if (m) {
          m.setPosition({ lat: dev.lat, lng: dev.lng });
          m.setLabel({ text: dev.online ? '🚚' : '🅿️', fontSize: '22px' });
        } else {
          m = new maps.Marker({ ...vanMarkerOptions(maps, dev), map });
          m.addListener('click', () => { if (infoRef.current) { infoRef.current.setContent(popupHtml(m._dev)); infoRef.current.open(map, m); } });
          markersRef.current[dev.deviceId] = m;
        }
        m._dev = dev; // keep latest for the info window
      });
      // Drop stale markers.
      Object.keys(markersRef.current).forEach(id => { if (!seen.has(id)) { markersRef.current[id].setMap(null); delete markersRef.current[id]; } });
      // Fit to vans on first load.
      const pts = (d.devices || []);
      if (pts.length && !fitOnceRef.current) {
        const bounds = new maps.LatLngBounds();
        pts.forEach((x: any) => bounds.extend({ lat: x.lat, lng: x.lng }));
        map.fitBounds(bounds, 40);
        const l = maps.event.addListenerOnce(map, 'idle', () => { if (map.getZoom() > 13) map.setZoom(13); });
        void l;
        fitOnceRef.current = true;
      }
    } catch { setError('Could not load van positions.'); }
  }, [authedFetch, vanMarkerOptions]);

  // Poll while mounted (this component only renders when the admin opens the map).
  useEffect(() => {
    if (!mapsReady) return;
    refresh();
    const id = setInterval(refresh, 20000);
    const onVis = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [refresh, mapsReady]);

  const showRoute = async () => {
    if (!sel) return;
    try {
      const r = await authedFetch(`/api/tracking/history?deviceId=${encodeURIComponent(sel)}&date=${histDate}`);
      const d = await r.json();
      const maps = (window as any).google?.maps; const map = mapRef.current;
      if (!maps || !map) return;
      if (routeRef.current) { routeRef.current.setMap(null); routeRef.current = null; }
      const path = (d.points || []).map((p: any) => ({ lat: p.lat, lng: p.lng }));
      if (!path.length) { setRouteInfo(''); alert('No track points for that day.'); return; }
      routeRef.current = new maps.Polyline({ path, strokeColor: '#2F8F4F', strokeWeight: 4, strokeOpacity: 0.85, map });
      const bounds = new maps.LatLngBounds();
      path.forEach((p: any) => bounds.extend(p));
      map.fitBounds(bounds, 40);
      setRouteInfo(`${path.length} points · ${d.source === 'saved' ? 'saved ✓' : 'live'}`);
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
          {routeInfo && <span className="text-[11px] font-bold text-stone-400">{routeInfo}</span>}
        </div>
      </div>
      {error && <p className="text-rose-500 text-xs font-bold px-2 mb-2">{error}</p>}
      <div ref={mapEl} className="w-full rounded-2xl overflow-hidden bg-stone-100" style={{ height: 420 }} />
    </div>
  );
};

export default TrackingMap;
