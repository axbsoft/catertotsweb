import React, { useEffect, useRef, useState } from 'react';
import { loadGoogleMaps, googleMapsConfigured } from '../lib/googleMaps';
import { drawColoredLeg, SPEED_LEGEND, speedAtKmh, kmhToMph } from '../lib/routeRender';
import { BUSINESS_TZ } from '../constants';

// Small color legend shown over the map (speed by default, or a passed-in scheme
// such as the congestion legend).
export const SpeedLegend: React.FC<{ items?: { color: string; label: string }[] }> = ({ items = SPEED_LEGEND }) => (
  <div className="absolute bottom-2 right-2 bg-white/90 backdrop-blur rounded-lg shadow px-2.5 py-1.5 flex items-center gap-3 pointer-events-none">
    {items.map((s) => (
      <span key={s.label} className="inline-flex items-center gap-1 text-[10px] font-black text-stone-600">
        <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: s.color }} />{s.label}
      </span>
    ))}
  </div>
);

// A self-contained map that replays one trip: the speed-colored route with white
// direction arrows plus a ▶ / ⏸ scrubber. Used by the Saved Trips page's play modal.
// Takes a plain array of points ({lat,lng,speed?,t?}) so it needs no map/auth of its own.
const SPEEDS: { label: string; v: number }[] = [{ label: 'Slow', v: 0.5 }, { label: 'Medium', v: 2 }, { label: 'Fast', v: 6 }, { label: 'Turbo', v: 20 }];

const RouteReplayMap: React.FC<{ points: any[] }> = ({ points }) => {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<any>(null);
  const layersRef = useRef<any[]>([]);
  const markerRef = useRef<any>(null);
  const trailRef = useRef<any>(null);
  const timerRef = useRef<any>(null);
  const idxFloat = useRef(0);
  const speedRef = useRef(2);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [playing, setPlaying] = useState(false);
  const [idx, setIdx] = useState(0);
  const [speedLabel, setSpeedLabel] = useState('Medium');

  const fmtClock = (t?: number | null) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit', timeZone: BUSINESS_TZ }) : '');
  const stopTimer = () => { if (timerRef.current) { clearInterval(timerRef.current); timerRef.current = null; } };

  const movePlayhead = (i: number) => {
    const maps = (window as any).google?.maps; const map = mapRef.current;
    if (!maps || !map || !points.length) return;
    const j = Math.max(0, Math.min(points.length - 1, Math.round(i)));
    const pos = { lat: points[j].lat, lng: points[j].lng };
    if (!markerRef.current) {
      markerRef.current = new maps.Marker({ position: pos, map, label: { text: '🚚', fontSize: '26px' }, icon: { path: maps.SymbolPath.CIRCLE, scale: 0, fillOpacity: 0, strokeOpacity: 0 }, zIndex: 9999 });
    } else markerRef.current.setPosition(pos);
  };

  const pause = () => { stopTimer(); setPlaying(false); };
  const play = () => {
    if (points.length < 2) return;
    if (idxFloat.current >= points.length - 1) idxFloat.current = 0;
    setPlaying(true); stopTimer();
    timerRef.current = setInterval(() => {
      idxFloat.current += speedRef.current;
      const last = points.length - 1;
      if (idxFloat.current >= last) { idxFloat.current = last; movePlayhead(last); setIdx(last); pause(); return; }
      movePlayhead(idxFloat.current); setIdx(Math.round(idxFloat.current));
    }, 50);
  };
  const seekTo = (i: number) => { pause(); idxFloat.current = i; setIdx(Math.round(i)); movePlayhead(i); };
  const setSpeed = (label: string, v: number) => { speedRef.current = v; setSpeedLabel(label); };

  // Init the map + draw the route whenever the points change.
  useEffect(() => {
    let cancelled = false;
    if (!googleMapsConfigured()) { setError('Google Maps key is not configured.'); return; }
    loadGoogleMaps().then((maps) => {
      if (cancelled || !mapEl.current) return;
      if (!mapRef.current) {
        mapRef.current = new maps.Map(mapEl.current, { center: { lat: 39.5, lng: -98.35 }, zoom: 4, mapTypeControl: false, streetViewControl: false, fullscreenControl: true, clickableIcons: false });
      }
      const map = mapRef.current;
      layersRef.current.forEach((l) => { try { l.setMap(null); } catch { /* noop */ } });
      layersRef.current = [];
      if (markerRef.current) { try { markerRef.current.setMap(null); } catch { /* noop */ } markerRef.current = null; }
      if (trailRef.current) { try { trailRef.current.setMap(null); } catch { /* noop */ } trailRef.current = null; }
      const bounds = new maps.LatLngBounds();
      drawColoredLeg(maps, map, points, layersRef.current, bounds);
      if (!bounds.isEmpty()) map.fitBounds(bounds, 40);
      idxFloat.current = 0; setIdx(0); setPlaying(false);
      movePlayhead(0);
      setReady(true);
    }).catch(() => setError('Could not load the map.'));
    return () => { cancelled = true; stopTimer(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points]);

  useEffect(() => () => stopTimer(), []);

  if (error) return <div className="p-6 text-center text-sm font-bold text-rose-500">{error}</div>;

  return (
    <div>
      <div className="relative">
        <div ref={mapEl} className="w-full rounded-2xl overflow-hidden bg-stone-100" style={{ height: 380 }} />
        <SpeedLegend />
      </div>
      {points.length > 1 && (
        <div className="mt-3 rounded-2xl border border-stone-100 bg-stone-50/70 p-3 flex flex-wrap items-center gap-3">
          <button onClick={() => (playing ? pause() : play())} disabled={!ready} className="w-10 h-10 rounded-full bg-brand-green hover:bg-brand-greenDark text-white flex items-center justify-center shrink-0 shadow-sm disabled:opacity-40" title={playing ? 'Pause' : 'Play'}>
            {playing
              ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
              : <svg className="w-4 h-4 ml-0.5" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>}
          </button>
          <input type="range" min={0} max={points.length - 1} value={idx} onChange={(e) => seekTo(Number(e.target.value))} className="flex-1 min-w-[160px] accent-brand-green" />
          <span className="text-[12px] font-black text-stone-600 tabular-nums shrink-0 text-center">{fmtClock(points[idx]?.t) || `${idx + 1}/${points.length}`}<span className="text-stone-400"> · {kmhToMph(speedAtKmh(points, idx))} mph</span></span>
          <div className="flex items-center gap-1 shrink-0">
            {SPEEDS.map((s) => (
              <button key={s.label} onClick={() => setSpeed(s.label, s.v)} className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide transition-colors ${speedLabel === s.label ? 'bg-stone-900 text-white' : 'bg-white text-stone-500 border border-stone-200 hover:bg-stone-100'}`}>{s.label}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default RouteReplayMap;
