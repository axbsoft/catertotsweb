import React, { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';
import { loadGoogleMaps, googleMapsConfigured } from '../lib/googleMaps';
import { BUSINESS_TZ } from '../constants';
import { buildTrips } from '../shared/trackTrips';
import { drawColoredLeg, speedAtKmh, kmhToMph, segSpeed, congestionColor, nearestFreeKmh, CONGESTION_LEGEND, SPEED_LEGEND } from '../lib/routeRender';
import SavedTripsPage from './SavedTripsPage';
import { SpeedLegend } from './RouteReplayMap';

// Live van tracking map for admins. Renders with the Google Maps JS API and reads
// positions from /api/tracking/positions (Tuqiang, polled on-demand only while this
// is open). Also replays a van's route for a chosen day via /api/tracking/history.
const TrackingMap: React.FC = () => {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const infoRef = useRef<any>(null);
  const markersRef = useRef<Record<string, any>>({});
  const routeRef = useRef<any>(null);
  const routeLayersRef = useRef<any[]>([]); // multiple polylines for range overlay
  const fitOnceRef = useRef(false);
  const [devices, setDevices] = useState<any[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [mapsReady, setMapsReady] = useState(false);
  const [error, setError] = useState('');
  const [sel, setSel] = useState('');
  // "Today" means the kitchen's day (Pacific), not the admin's browser day — an
  // admin viewing from another timezone must still see the business calendar.
  const bizToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: BUSINESS_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const dateOffset = (n: number) => { const d = new Date(bizToday() + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() - n); return d.toISOString().slice(0, 10); };
  const [histDate, setHistDate] = useState(() => bizToday());
  const [startTime, setStartTime] = useState(''); // "HH:MM" — optional time-of-day window
  const [endTime, setEndTime] = useState('');
  const toMin = (hhmm: string) => { if (!hhmm) return null; const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
  const [updatedAt, setUpdatedAt] = useState<string>('');
  const [routeInfo, setRouteInfo] = useState<string>('');
  const [showSaved, setShowSaved] = useState(false); // the Saved Trips page overlay
  // Traffic (congestion) analysis for the loaded route.
  const lastLegPtsRef = useRef<any[][]>([]);   // per-leg points of the drawn route (to recolor)
  const lastDateRef = useRef('');              // date of the drawn route
  const [trafficMode, setTrafficMode] = useState(false);
  const [trafficLoading, setTrafficLoading] = useState(false);
  const [trafficMsg, setTrafficMsg] = useState('');

  // --- Single-day route playback (▶ / ⏸ scrubber like the Tuqiang app) ---
  const playMarkerRef = useRef<any>(null);        // the moving 🚚
  const traveledRef = useRef<any>(null);          // the growing "already driven" trail
  const playPathRef = useRef<{ lat: number; lng: number; time?: any; t?: number | null }[]>([]);
  const playTimerRef = useRef<any>(null);
  const playIdxFloat = useRef(0);                 // fractional index for smooth stepping
  const playSpeedRef = useRef(2);                 // points advanced per tick (synced to state)
  const [playing, setPlaying] = useState(false);
  const [playIdx, setPlayIdx] = useState(0);
  const [playLen, setPlayLen] = useState(0);
  const SPEEDS: { label: string; v: number }[] = [{ label: 'Slow', v: 0.5 }, { label: 'Medium', v: 2 }, { label: 'Fast', v: 6 }, { label: 'Turbo', v: 20 }];
  const [speedLabel, setSpeedLabel] = useState('Medium');
  // Distinct trips within the day (split where the van sat still > 15 min), each
  // with its start→end clock time — so you can see WHEN the van was out.
  const [trips, setTrips] = useState<{ startIdx: number; endIdx: number; startT?: number | null; endT?: number | null; meters?: number }[]>([]);
  // Route/trip times are always shown in the kitchen's timezone (Pacific), so a
  // drive reads the same clock the driver saw regardless of the admin's browser.
  const fmtClock = (t?: number | null) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: BUSINESS_TZ }) : '');
  const fmtMiles = (m?: number) => (m ? `${(m / 1609.34).toFixed(1)} mi` : '');

  const stopTimer = () => { if (playTimerRef.current) { clearInterval(playTimerRef.current); playTimerRef.current = null; } };
  const teardownPlayback = () => {
    stopTimer();
    if (playMarkerRef.current) { try { playMarkerRef.current.setMap(null); } catch { /* noop */ } playMarkerRef.current = null; }
    if (traveledRef.current) { try { traveledRef.current.setMap(null); } catch { /* noop */ } traveledRef.current = null; }
    playPathRef.current = [];
    playIdxFloat.current = 0;
    setPlaying(false); setPlayIdx(0); setPlayLen(0); setTrips([]);
  };
  const ptTimeLabel = (i: number) => {
    const p = playPathRef.current[i]; if (!p) return '';
    if (p.t) return new Date(p.t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: BUSINESS_TZ });
    return String(p.time ?? '');
  };
  // Move the 🚚 to point i (the route itself stays fully speed-colored, like Tuqiang).
  const movePlayhead = (i: number) => {
    const maps = (window as any).google?.maps; const map = mapRef.current;
    const path = playPathRef.current;
    if (!maps || !map || !path.length) return;
    const idx = Math.max(0, Math.min(path.length - 1, Math.round(i)));
    const pos = { lat: path[idx].lat, lng: path[idx].lng };
    if (!playMarkerRef.current) {
      playMarkerRef.current = new maps.Marker({ position: pos, map, label: { text: '🚚', fontSize: '26px' }, icon: { path: maps.SymbolPath.CIRCLE, scale: 0, fillOpacity: 0, strokeOpacity: 0 }, zIndex: 9999 });
    } else playMarkerRef.current.setPosition(pos);
  };
  const pausePlay = () => { stopTimer(); setPlaying(false); };
  const playRoute = () => {
    const path = playPathRef.current;
    if (path.length < 2) return;
    if (playIdxFloat.current >= path.length - 1) playIdxFloat.current = 0; // restart if at end
    setPlaying(true); stopTimer();
    playTimerRef.current = setInterval(() => {
      playIdxFloat.current += playSpeedRef.current;
      const last = path.length - 1;
      if (playIdxFloat.current >= last) {
        playIdxFloat.current = last; movePlayhead(last); setPlayIdx(last); pausePlay(); return;
      }
      movePlayhead(playIdxFloat.current);
      setPlayIdx(Math.round(playIdxFloat.current));
    }, 50);
  };
  const seekTo = (i: number) => { pausePlay(); playIdxFloat.current = i; setPlayIdx(Math.round(i)); movePlayhead(i); };
  const setSpeed = (label: string, v: number) => { playSpeedRef.current = v; setSpeedLabel(label); };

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
      stopTimer();
      if (playMarkerRef.current) { try { playMarkerRef.current.setMap(null); } catch { /* noop */ } playMarkerRef.current = null; }
      if (traveledRef.current) { try { traveledRef.current.setMap(null); } catch { /* noop */ } traveledRef.current = null; }
      Object.values(markersRef.current).forEach((m: any) => { try { m.setMap(null); } catch { /* noop */ } });
      markersRef.current = {};
      if (routeRef.current) { try { routeRef.current.setMap(null); } catch { /* noop */ } routeRef.current = null; }
      routeLayersRef.current.forEach((l: any) => { try { l.setMap(null); } catch { /* noop */ } });
      routeLayersRef.current = [];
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

  const clearRoutes = () => {
    if (routeRef.current) { try { routeRef.current.setMap(null); } catch { /* noop */ } routeRef.current = null; }
    routeLayersRef.current.forEach(l => { try { l.setMap(null); } catch { /* noop */ } });
    routeLayersRef.current = [];
    teardownPlayback();
  };

  // Replay a single day's route.
  const drawSingle = async (date: string) => {
    if (!sel || !date) return;
    try {
      const r = await authedFetch(`/api/tracking/history?deviceId=${encodeURIComponent(sel)}&date=${date}`);
      const d = await r.json();
      const maps = (window as any).google?.maps; const map = mapRef.current;
      if (!maps || !map) return;
      clearRoutes();
      let pts = (d.points || []);
      if (!pts.length) { setRouteInfo(''); alert('No track points for that day.'); return; }
      // Optional time-of-day window (Start–End, like the Tuqiang Track screen). Keep
      // only points whose local clock time falls inside [start, end]. Each point's
      // absolute epoch `t` is rendered to the viewer's local time — same clock the
      // Start/End inputs use — so the window matches what the user typed.
      const startMin = toMin(startTime), endMin = toMin(endTime);
      if (startMin != null || endMin != null) {
        const inWindow = (p: any) => {
          if (p.t == null) return true; // keep unparseable points rather than drop the route
          const dt = new Date(p.t); const mins = dt.getHours() * 60 + dt.getMinutes();
          if (startMin != null && mins < startMin) return false;
          if (endMin != null && mins > endMin) return false;
          return true;
        };
        const filtered = pts.filter(inWindow);
        if (!filtered.length) { setRouteInfo(''); alert('No track points in that time window.'); return; }
        pts = filtered;
      }
      // Reduce the day to actual DRIVING legs — drop the time the van sat parked so
      // the replay and the trip list are about when it MOVED, A→B→C, not idle pings.
      const rawTrips = buildTrips(pts);
      const drivePts: any[] = [];
      const legPts: any[][] = [];   // raw points (lat,lng,t,speed) per leg — for coloring
      const legs: { startIdx: number; endIdx: number; startT?: number | null; endT?: number | null; meters?: number }[] = [];
      if (rawTrips.length) {
        for (const tp of rawTrips) {
          const seg = pts.slice(tp.startIdx, tp.endIdx + 1);
          const seekIdx = drivePts.length;
          for (const p of seg) drivePts.push(p);
          legPts.push(seg);
          legs.push({ startIdx: seekIdx, endIdx: seekIdx + seg.length - 1, startT: tp.startT, endT: tp.endT, meters: tp.meters });
        }
      } else {
        // No movement detected — show the raw points so the map is never blank.
        for (const p of pts) drivePts.push(p);
        legPts.push(pts);
      }

      // Draw each leg speed-colored (traffic style) with white direction arrows.
      const bounds = new maps.LatLngBounds();
      for (const seg of legPts) drawColoredLeg(maps, map, seg, routeLayersRef.current, bounds);
      if (!bounds.isEmpty()) map.fitBounds(bounds, 40);
      // Remember what we drew (to recolor for traffic) and reset any prior analysis.
      lastLegPtsRef.current = legPts;
      lastDateRef.current = date;
      setTrafficMode(false); setTrafficMsg('');

      // Arm playback over the driving points; park the 🚚 at the start.
      playPathRef.current = drivePts;
      playIdxFloat.current = 0;
      setPlayLen(drivePts.length); setPlayIdx(0); setPlaying(false);
      movePlayhead(0);
      setTrips(legs);

      const first = drivePts[0]?.t, last = drivePts[drivePts.length - 1]?.t;
      const range = first && last ? ` · ${fmtClock(first)}–${fmtClock(last)}` : '';
      const src = d.source === 'saved' ? 'saved ✓' : 'live';
      setRouteInfo(rawTrips.length
        ? `${date} · ${legs.length} trip${legs.length === 1 ? '' : 's'}${range} · ${src}`
        : `${date} · parked all day — no driving detected · ${src}`);
    } catch { alert('Could not load the route.'); }
  };

  const showRoute = () => drawSingle(histDate);
  // Today / Yesterday / 2 days ago quick-select — clears any time window and,
  // if a van is picked, immediately replays that day.
  const quickDay = (n: number) => { const dt = dateOffset(n); setStartTime(''); setEndTime(''); setHistDate(dt); if (sel) drawSingle(dt); };

  // Recolor the already-drawn route (keeps the playhead/view) with a color function.
  const redrawRoute = (colorOf?: (a: any, b: any) => string) => {
    const maps = (window as any).google?.maps; const map = mapRef.current;
    if (!maps || !map) return;
    routeLayersRef.current.forEach(l => { try { l.setMap(null); } catch { /* noop */ } });
    routeLayersRef.current = [];
    const bounds = new maps.LatLngBounds();
    for (const seg of lastLegPtsRef.current) drawColoredLeg(maps, map, seg, routeLayersRef.current, bounds, colorOf);
  };

  // Ask Google how fast each road normally moves, then recolor by congestion
  // (green = free-flowing … red = well below normal) and summarize time lost.
  const checkTraffic = async () => {
    if (!sel || !lastDateRef.current) return;
    setTrafficLoading(true); setTrafficMsg('');
    try {
      const r = await authedFetch(`/api/tracking/traffic?deviceId=${encodeURIComponent(sel)}&date=${lastDateRef.current}`);
      const d = await r.json();
      if (d?.configured === false || d?.error) { setTrafficMsg(d.error || 'Traffic analysis is not configured.'); return; }
      const legs = (d.legs || []).filter((l: any) => !l.error);
      if (!legs.length) { setTrafficMsg('Could not analyze this route for traffic.'); return; }
      const steps = legs.flatMap((l: any) => l.steps || []);
      redrawRoute((a, b) => congestionColor(segSpeed(a, b), nearestFreeKmh(steps, (a.lat + b.lat) / 2, (a.lng + b.lng) / 2)));
      setTrafficMode(true);
      const totalDelay = legs.reduce((s: number, l: any) => s + (l.delaySec || 0), 0);
      const hit = legs.filter((l: any) => l.verdict === 'congested' || l.verdict === 'some').length;
      const mins = Math.round(totalDelay / 60);
      setTrafficMsg(mins >= 1
        ? `🚦 ~${mins} min lost to traffic${legs.length > 1 ? ` (on ${hit} of ${legs.length} trips)` : ''}`
        : '✅ Clear run — no real traffic detected');
    } catch { setTrafficMsg('Could not check traffic.'); }
    finally { setTrafficLoading(false); }
  };
  const showSpeedColors = () => { redrawRoute(); setTrafficMode(false); setTrafficMsg(''); };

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
      <div className="flex flex-col lg:flex-row gap-4">
        {/* LEFT CONTROL PANEL (mirrors the Tuqiang Track panel) */}
        <div className="lg:w-72 shrink-0 space-y-3">
          <p className="text-sm font-black text-stone-800 uppercase tracking-wide">Live map <span className="text-stone-400 normal-case font-bold tracking-normal">· {devices.length} van{devices.length === 1 ? '' : 's'}{updatedAt ? ` · ${updatedAt}` : ''}</span></p>

          <select value={sel} onChange={e => setSel(e.target.value)} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-700 text-sm outline-none focus:ring-2 focus:ring-emerald-200">
            <option value="">Route replay — pick a van</option>
            {devices.map(d => <option key={d.deviceId} value={d.deviceId}>{d.name}</option>)}
          </select>

          {/* Select time */}
          <div>
            <p className="text-[11px] font-black text-stone-500 uppercase tracking-wide mb-1.5">Select time</p>
            <div className="grid grid-cols-3 gap-1">
              {[{ label: 'Today', n: 0 }, { label: 'Yesterday', n: 1 }, { label: '2 days ago', n: 2 }].map(q => (
                <button key={q.n} onClick={() => quickDay(q.n)}
                  className={`px-2 py-1.5 rounded-lg text-[11px] font-black tracking-wide border transition-colors ${histDate === dateOffset(q.n) ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-500 border-stone-200 hover:bg-stone-100'}`}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>

          <input type="date" value={histDate} onChange={e => setHistDate(e.target.value)} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-sm outline-none focus:ring-2 focus:ring-emerald-200" />

          {/* Start / End time window (optional) */}
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="text-[10px] font-black text-stone-400 uppercase tracking-wide">Start time</span>
              <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} className="w-full mt-0.5 bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
            </label>
            <label className="block">
              <span className="text-[10px] font-black text-stone-400 uppercase tracking-wide">End time</span>
              <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} className="w-full mt-0.5 bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
            </label>
          </div>
          {(startTime || endTime) && <button onClick={() => { setStartTime(''); setEndTime(''); }} className="text-[10px] font-bold text-stone-400 hover:text-stone-600 underline">clear time window</button>}

          <button onClick={showRoute} disabled={!sel} className="w-full py-2.5 bg-brand-green text-white rounded-xl text-sm font-black uppercase tracking-wide hover:bg-brand-greenDark transition-colors disabled:opacity-40">Show route</button>
          <button onClick={() => setShowSaved(true)} className="w-full py-2 bg-stone-100 text-stone-600 rounded-xl text-[11px] font-black uppercase tracking-wide hover:bg-stone-200 transition-colors">📁 Saved trips</button>

          {routeInfo && <p className="text-[11px] font-bold text-stone-400">{routeInfo}</p>}
          {error && <p className="text-rose-500 text-xs font-bold">{error}</p>}

          {/* Traffic (congestion) analysis — recolors the route red where the van was
              well below the road's normal speed */}
          {playLen > 1 && (
            <div className="space-y-1.5">
              <button onClick={trafficMode ? showSpeedColors : checkTraffic} disabled={trafficLoading}
                className={`w-full py-2 rounded-xl text-[11px] font-black uppercase tracking-wide transition-colors disabled:opacity-50 ${trafficMode ? 'bg-stone-100 text-stone-600 hover:bg-stone-200' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'}`}>
                {trafficLoading ? 'Checking traffic…' : trafficMode ? 'Show speed colors' : '🚦 Check traffic'}
              </button>
              {trafficMsg && <p className="text-[12px] font-black text-stone-700">{trafficMsg}</p>}
            </div>
          )}

          {/* Route playback scrubber — appears once a route is loaded */}
          {playLen > 1 && (
            <div className="rounded-2xl border border-stone-100 bg-stone-50/70 p-3 space-y-2">
              <div className="flex items-center gap-2">
                <button onClick={() => (playing ? pausePlay() : playRoute())} className="w-9 h-9 rounded-full bg-brand-green hover:bg-brand-greenDark text-white flex items-center justify-center shrink-0 shadow-sm" title={playing ? 'Pause' : 'Play'}>
                  {playing
                    ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
                    : <svg className="w-4 h-4 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>}
                </button>
                <input type="range" min={0} max={playLen - 1} value={playIdx} onChange={e => seekTo(Number(e.target.value))} className="flex-1 accent-brand-green" />
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12px] font-black text-stone-600 tabular-nums">{ptTimeLabel(playIdx) || `${playIdx + 1}/${playLen}`}<span className="text-stone-400"> · {kmhToMph(speedAtKmh(playPathRef.current, playIdx))} mph</span></span>
                <div className="flex items-center gap-1">
                  {SPEEDS.map(s => (
                    <button key={s.label} onClick={() => setSpeed(s.label, s.v)} className={`px-1.5 py-1 rounded-md text-[9px] font-black uppercase tracking-wide transition-colors ${speedLabel === s.label ? 'bg-stone-900 text-white' : 'bg-white text-stone-500 border border-stone-200 hover:bg-stone-100'}`}>{s.label}</button>
                  ))}
                </div>
              </div>
              {/* Trips — click one to jump the playhead there */}
              {trips.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-stone-200/70">
                  <span className="w-full text-[11px] font-black text-stone-500 uppercase tracking-wide">{trips.length === 1 ? 'Trip' : `${trips.length} trips`}</span>
                  {trips.map((tp, i) => (
                    <button key={i} onClick={() => seekTo(tp.startIdx)} className="px-2 py-1 rounded-lg text-[11px] font-bold border bg-white text-stone-600 border-stone-200 hover:border-brand-green hover:text-brand-green transition-colors" title="Jump the playhead to this trip">
                      {trips.length > 1 ? `#${i + 1} · ` : ''}{fmtClock(tp.startT)}–{fmtClock(tp.endT)}{tp.meters ? ` · ${fmtMiles(tp.meters)}` : ''}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT MAP with the speed legend overlaid */}
        <div className="flex-1 relative min-h-[420px]">
          <div ref={mapEl} className="w-full h-full rounded-2xl overflow-hidden bg-stone-100" style={{ minHeight: 420 }} />
          {playLen > 1 && <SpeedLegend items={trafficMode ? CONGESTION_LEGEND : SPEED_LEGEND} />}
        </div>
      </div>
      {showSaved && <SavedTripsPage onClose={() => setShowSaved(false)} authedFetch={authedFetch} />}
    </div>
  );
};

export default TrackingMap;
