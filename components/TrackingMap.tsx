import React, { useCallback, useEffect, useRef, useState } from 'react';
import { auth } from '../lib/firebase';
import { loadGoogleMaps, googleMapsConfigured } from '../lib/googleMaps';
import { BUSINESS_TZ } from '../constants';

// Haversine distance in meters between two lat/lng points.
const distM = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371000, toRad = (x: number) => (x * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

// Split a day's points into real DRIVING legs, dropping the stretches where the van
// sat parked/idle (engine off, but the tracker still pings every so often). A leg is
// a continuous run of movement; it ends once the van stays put for STOP_MS. Legs that
// barely move (< MIN_TRIP_M — GPS jitter while parked) are ignored. This is what makes
// the trip list show WHEN the van actually drove, not every idle heartbeat.
type Leg = { startIdx: number; endIdx: number; startT?: number | null; endT?: number | null; meters: number };
const buildTrips = (pts: any[]): Leg[] => {
  const MOVE_M = 30;                 // > 30 m between pings = the van actually moved
  const SPEED_KMH = 3;               // ...or a nonzero reported speed
  const STOP_MS = 4 * 60 * 1000;     // parked ≥ 4 min ends the current leg
  const MIN_TRIP_M = 150;            // ignore jitter — a real leg covers ≥ 150 m
  const moved = (i: number) => i > 0 && (((pts[i].speed || 0) > SPEED_KMH) || distM(pts[i - 1], pts[i]) > MOVE_M);
  const legs: Leg[] = [];
  let s = -1, lastMove = -1, meters = 0;
  const close = () => {
    if (s >= 0 && meters >= MIN_TRIP_M) legs.push({ startIdx: s, endIdx: lastMove, startT: pts[s].t, endT: pts[lastMove].t, meters });
    s = -1; lastMove = -1; meters = 0;
  };
  for (let i = 0; i < pts.length; i++) {
    if (moved(i)) {
      if (s < 0) { s = i - 1; meters = 0; }   // the leg starts at the spot we drove away from
      meters += distM(pts[i - 1], pts[i]);
      lastMove = i;
    } else if (s >= 0) {
      const idle = (pts[i].t && pts[lastMove].t) ? pts[i].t - pts[lastMove].t : 0;
      if (idle > STOP_MS) close();            // sat still long enough — leg over
    }
  }
  close();
  return legs;
};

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
  const [savedDates, setSavedDates] = useState<{ date: string; count: number }[]>([]);
  const [rangeFrom, setRangeFrom] = useState('');
  const [rangeTo, setRangeTo] = useState('');
  const [showSaved, setShowSaved] = useState(false);
  const [legend, setLegend] = useState<{ date: string; color: string }[]>([]);

  const ROUTE_COLORS = ['#2F8F4F', '#E23B2E', '#1A73E8', '#8E44AD', '#E67E22', '#16A085', '#C0392B', '#2C3E50', '#D35400', '#27AE60'];

  // --- Single-day route playback (▶ / ⏸ scrubber like the Tuqiang app) ---
  const playMarkerRef = useRef<any>(null);        // the moving 🚚
  const traveledRef = useRef<any>(null);          // the growing "already driven" trail
  const playPathRef = useRef<{ lat: number; lng: number; time?: any; t?: number | null }[]>([]);
  const playTimerRef = useRef<any>(null);
  const playIdxFloat = useRef(0);                 // fractional index for smooth stepping
  const playSpeedRef = useRef(4);                 // points advanced per tick (synced to state)
  const [playing, setPlaying] = useState(false);
  const [playIdx, setPlayIdx] = useState(0);
  const [playLen, setPlayLen] = useState(0);
  const SPEEDS: { label: string; v: number }[] = [{ label: 'Slow', v: 1 }, { label: 'Medium', v: 4 }, { label: 'Fast', v: 12 }, { label: 'Turbo', v: 40 }];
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
  // Move the 🚚 to point i and grow the traveled trail up to it.
  const movePlayhead = (i: number) => {
    const maps = (window as any).google?.maps; const map = mapRef.current;
    const path = playPathRef.current;
    if (!maps || !map || !path.length) return;
    const idx = Math.max(0, Math.min(path.length - 1, Math.round(i)));
    const pos = { lat: path[idx].lat, lng: path[idx].lng };
    if (!playMarkerRef.current) {
      playMarkerRef.current = new maps.Marker({ position: pos, map, label: { text: '🚚', fontSize: '26px' }, icon: { path: maps.SymbolPath.CIRCLE, scale: 0, fillOpacity: 0, strokeOpacity: 0 }, zIndex: 9999 });
    } else playMarkerRef.current.setPosition(pos);
    const trail = path.slice(0, idx + 1).map(p => ({ lat: p.lat, lng: p.lng }));
    if (!traveledRef.current) {
      // A thin translucent casing marks "driven so far" without hiding the speed colors.
      traveledRef.current = new maps.Polyline({ path: trail, strokeColor: '#1A73E8', strokeWeight: 3, strokeOpacity: 0.5, map, zIndex: 3 });
    } else traveledRef.current.setPath(trail);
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

  // Load the list of saved (archived) days whenever the selected van changes.
  useEffect(() => {
    if (!sel) { setSavedDates([]); return; }
    let cancelled = false;
    (async () => {
      try {
        const r = await authedFetch(`/api/tracking/saved?deviceId=${encodeURIComponent(sel)}`);
        const d = await r.json();
        if (!cancelled) setSavedDates(Array.isArray(d?.dates) ? d.dates : []);
      } catch { if (!cancelled) setSavedDates([]); }
    })();
    return () => { cancelled = true; };
  }, [sel, authedFetch]);

  const clearRoutes = () => {
    if (routeRef.current) { try { routeRef.current.setMap(null); } catch { /* noop */ } routeRef.current = null; }
    routeLayersRef.current.forEach(l => { try { l.setMap(null); } catch { /* noop */ } });
    routeLayersRef.current = [];
    teardownPlayback();
    setLegend([]);
  };

  // Traffic-style color by speed (km/h): red = stopped/jam … green = flowing.
  const speedColor = (kmh: number) => {
    if (kmh <= 4) return '#E23B2E';   // stopped / jam
    if (kmh <= 12) return '#F5921B';  // crawling
    if (kmh <= 24) return '#F5C518';  // slow
    if (kmh <= 45) return '#8FD14F';  // moving
    return '#2F8F4F';                 // flowing
  };
  // Speed for a leg between two points — the reported GPS speed if we have one,
  // otherwise derived from distance / time (so the colors work even when the
  // tracker doesn't report speed in its history).
  const segSpeed = (a: any, b: any) => {
    const reported = Math.max(a.speed || 0, b.speed || 0);
    if (reported > 0) return reported;
    const dt = (a.t && b.t) ? (b.t - a.t) / 1000 : 0;
    return dt > 0 ? (distM(a, b) / dt) * 3.6 : 0;
  };
  // Draw one leg as a speed-colored line (consecutive same-color points merged into
  // one polyline to keep the count down) with white direction arrows on top.
  const drawColoredLeg = (maps: any, map: any, seg: any[], bounds: any) => {
    if (!seg?.length) return;
    seg.forEach((p) => bounds.extend({ lat: p.lat, lng: p.lng }));
    if (seg.length < 2) return;
    let runStart = 0;
    let runColor = speedColor(segSpeed(seg[0], seg[1]));
    const flush = (end: number) => {
      const path = seg.slice(runStart, end + 1).map((p) => ({ lat: p.lat, lng: p.lng }));
      if (path.length >= 2) routeLayersRef.current.push(new maps.Polyline({ path, strokeColor: runColor, strokeWeight: 6, strokeOpacity: 0.95, map, zIndex: 1 }));
    };
    for (let i = 2; i < seg.length; i++) {
      const c = speedColor(segSpeed(seg[i - 1], seg[i]));
      if (c !== runColor) { flush(i - 1); runStart = i - 1; runColor = c; }
    }
    flush(seg.length - 1);
    // White chevrons pointing in the direction of travel (icons on a hidden line).
    const arrow = { path: maps.SymbolPath.FORWARD_OPEN_ARROW, scale: 2, strokeColor: '#ffffff', strokeWeight: 2, strokeOpacity: 1 };
    routeLayersRef.current.push(new maps.Polyline({
      path: seg.map((p) => ({ lat: p.lat, lng: p.lng })),
      strokeOpacity: 0, map, zIndex: 4, icons: [{ icon: arrow, offset: '0', repeat: '70px' }],
    }));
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
      for (const seg of legPts) drawColoredLeg(maps, map, seg, bounds);
      if (!bounds.isEmpty()) map.fitBounds(bounds, 40);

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
  const replaySaved = (date: string) => { setHistDate(date); drawSingle(date); };
  // Today / Yesterday / 2 days ago quick-select — clears any time window and,
  // if a van is picked, immediately replays that day.
  const quickDay = (n: number) => { const dt = dateOffset(n); setStartTime(''); setEndTime(''); setHistDate(dt); if (sel) drawSingle(dt); };

  // Overlay every saved day within the from/to range (each day a distinct color).
  const showRange = async () => {
    if (!sel) return;
    const inRange = savedDates
      .map(s => s.date)
      .filter(dt => (!rangeFrom || dt >= rangeFrom) && (!rangeTo || dt <= rangeTo))
      .slice(0, ROUTE_COLORS.length); // cap so the map stays readable
    if (!inRange.length) { alert('No saved routes in that range.'); return; }
    const maps = (window as any).google?.maps; const map = mapRef.current;
    if (!maps || !map) return;
    clearRoutes();
    setLegend([]);
    const bounds = new maps.LatLngBounds();
    const leg: { date: string; color: string }[] = [];
    let total = 0, drawn = 0;
    for (let i = 0; i < inRange.length; i++) {
      try {
        const r = await authedFetch(`/api/tracking/history?deviceId=${encodeURIComponent(sel)}&date=${inRange[i]}`);
        const d = await r.json();
        const path = (d.points || []).map((p: any) => ({ lat: p.lat, lng: p.lng }));
        if (!path.length) continue;
        const color = ROUTE_COLORS[i % ROUTE_COLORS.length];
        const pl = new maps.Polyline({ path, strokeColor: color, strokeWeight: 4, strokeOpacity: 0.8, map });
        routeLayersRef.current.push(pl);
        path.forEach((p: any) => bounds.extend(p));
        leg.push({ date: inRange[i], color });
        total += path.length; drawn++;
      } catch { /* skip a bad day */ }
    }
    if (!drawn) { setRouteInfo(''); alert('No track points in that range.'); return; }
    map.fitBounds(bounds, 40);
    setLegend(leg);
    setRouteInfo(`${drawn} day${drawn === 1 ? '' : 's'} · ${total} points`);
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
          {sel && <button onClick={() => setShowSaved(v => !v)} className="px-3 py-2 bg-stone-100 text-stone-600 rounded-xl text-[11px] font-black uppercase tracking-wide hover:bg-stone-200 transition-colors">📁 Saved{savedDates.length ? ` (${savedDates.length})` : ''}</button>}
          {routeInfo && <span className="text-[11px] font-bold text-stone-400">{routeInfo}</span>}
        </div>
      </div>

      {/* Quick day-select + time-of-day window (mirrors the Tuqiang Track screen) */}
      <div className="flex flex-wrap items-center gap-2 mb-3 px-2">
        <div className="flex items-center gap-1">
          {[{ label: 'Today', n: 0 }, { label: 'Yesterday', n: 1 }, { label: '2 days ago', n: 2 }].map(q => (
            <button key={q.n} onClick={() => quickDay(q.n)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wide border transition-colors ${histDate === dateOffset(q.n) ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-500 border-stone-200 hover:bg-stone-100'}`}>
              {q.label}
            </button>
          ))}
        </div>
        <span className="text-stone-300">·</span>
        <span className="text-[11px] font-black text-stone-500 uppercase tracking-wide">Time:</span>
        <input type="time" value={startTime} onChange={e => setStartTime(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
        <span className="text-stone-400 text-xs font-bold">→</span>
        <input type="time" value={endTime} onChange={e => setEndTime(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
        {(startTime || endTime) && <button onClick={() => { setStartTime(''); setEndTime(''); }} className="text-[10px] font-bold text-stone-400 hover:text-stone-600 underline">clear</button>}
        <span className="text-[10px] text-stone-400 font-medium">optional — narrow the replay to a time window</span>
      </div>

      {/* Saved routes browser + date-range overlay (per selected van) */}
      {sel && showSaved && (
        <div className="mx-2 mb-3 rounded-2xl border border-stone-100 bg-stone-50/60 p-3">
          <div className="flex items-center flex-wrap gap-2 mb-2">
            <span className="text-[11px] font-black text-stone-500 uppercase tracking-wide">Range:</span>
            <input type="date" value={rangeFrom} onChange={e => setRangeFrom(e.target.value)} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
            <span className="text-stone-400 text-xs font-bold">→</span>
            <input type="date" value={rangeTo} onChange={e => setRangeTo(e.target.value)} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
            <button onClick={showRange} className="px-3 py-1.5 bg-emerald-600 text-white rounded-lg text-[11px] font-black uppercase tracking-wide hover:bg-emerald-700 transition-colors">Overlay range</button>
            <button onClick={() => { clearRoutes(); setRouteInfo(''); }} className="px-3 py-1.5 bg-white border border-stone-200 text-stone-500 rounded-lg text-[11px] font-black uppercase tracking-wide hover:bg-stone-100 transition-colors">Clear</button>
            <span className="text-[10px] text-stone-400 font-medium">overlays up to {ROUTE_COLORS.length} days, each a different color</span>
          </div>
          {savedDates.length === 0 ? (
            <p className="text-[12px] text-stone-400 font-medium py-1">No saved routes yet for this van. They're archived nightly once GPS is connected (and any past day you replay gets saved).</p>
          ) : (
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {savedDates.map(s => (
                <button key={s.date} onClick={() => replaySaved(s.date)} title={`${s.count} points`}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-colors ${histDate === s.date ? 'bg-stone-900 text-white border-stone-900' : 'bg-white text-stone-600 border-stone-200 hover:border-stone-300'}`}>
                  {s.date}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {error && <p className="text-rose-500 text-xs font-bold px-2 mb-2">{error}</p>}
      {legend.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 mb-2">
          {legend.map(l => (
            <span key={l.date} className="inline-flex items-center gap-1.5 text-[11px] font-bold text-stone-600">
              <span className="w-3.5 h-1.5 rounded-full" style={{ backgroundColor: l.color }} />{l.date}
            </span>
          ))}
        </div>
      )}
      {/* Route playback scrubber — appears once a single day's route is loaded */}
      {playLen > 1 && (
        <div className="mx-2 mb-3 rounded-2xl border border-stone-100 bg-stone-50/70 p-3 flex flex-wrap items-center gap-3">
          <button onClick={() => (playing ? pausePlay() : playRoute())} className="w-10 h-10 rounded-full bg-brand-green hover:bg-brand-greenDark text-white flex items-center justify-center shrink-0 shadow-sm" title={playing ? 'Pause' : 'Play'}>
            {playing
              ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              : <svg className="w-4 h-4 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>}
          </button>
          <input type="range" min={0} max={playLen - 1} value={playIdx} onChange={e => seekTo(Number(e.target.value))} className="flex-1 min-w-[160px] accent-brand-green" />
          <span className="text-[12px] font-black text-stone-600 tabular-nums shrink-0 w-20 text-center">{ptTimeLabel(playIdx) || `${playIdx + 1}/${playLen}`}</span>
          <div className="flex items-center gap-1 shrink-0">
            {SPEEDS.map(s => (
              <button key={s.label} onClick={() => setSpeed(s.label, s.v)} className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide transition-colors ${speedLabel === s.label ? 'bg-stone-900 text-white' : 'bg-white text-stone-500 border border-stone-200 hover:bg-stone-100'}`}>{s.label}</button>
            ))}
          </div>
          {/* Trips within the day — click a time window to jump the playhead there */}
          {trips.length > 0 && (
            <div className="w-full flex flex-wrap items-center gap-2 pt-1 border-t border-stone-200/70">
              <span className="text-[11px] font-black text-stone-500 uppercase tracking-wide">{trips.length === 1 ? 'Trip' : `${trips.length} trips`}:</span>
              {trips.map((tp, i) => (
                <button key={i} onClick={() => seekTo(tp.startIdx)} className="px-2.5 py-1 rounded-lg text-[11px] font-bold border bg-white text-stone-600 border-stone-200 hover:border-brand-green hover:text-brand-green transition-colors" title="Jump the playhead to this trip">
                  {trips.length > 1 ? `#${i + 1} · ` : ''}{fmtClock(tp.startT)}–{fmtClock(tp.endT)}{tp.meters ? ` · ${fmtMiles(tp.meters)}` : ''}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div ref={mapEl} className="w-full rounded-2xl overflow-hidden bg-stone-100" style={{ height: 420 }} />
    </div>
  );
};

export default TrackingMap;
