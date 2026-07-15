import React, { useCallback, useEffect, useState } from 'react';
import { BUSINESS_TZ } from '../constants';
import { buildTrips } from '../shared/trackTrips';
import RouteReplayMap from './RouteReplayMap';

// Full-page overlay listing past DRIVING trips across all vans, newest first, with a
// date-range filter and "load more". Each row is one trip (date · time · van · distance)
// with a Play button that opens a map modal replaying that trip's trajectory.
interface TripRow { deviceId: string; van: string; date: string; startT: number | null; endT: number | null; meters: number; legIndex: number; legCount: number; path?: number[][]; }

const PAGE = 30;

// A tiny SVG route-shape preview for a row — no map tiles, so it's instant and free.
// Doubles as the Play button (▶ overlay). Green dot = start, red dot = end.
const RouteThumb: React.FC<{ path?: number[][]; onClick: () => void; loading: boolean }> = ({ path, onClick, loading }) => {
  const W = 76, H = 58, pad = 7;
  let d = '', start: { x: number; y: number } | null = null, end: { x: number; y: number } | null = null;
  if (path && path.length > 1) {
    const lats = path.map((p) => p[0]), lngs = path.map((p) => p[1]);
    const minLat = Math.min(...lats), maxLat = Math.max(...lats), minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
    const latSpan = Math.max(maxLat - minLat, 1e-5), lngSpan = Math.max(maxLng - minLng, 1e-5);
    const s = Math.min((W - 2 * pad) / lngSpan, (H - 2 * pad) / latSpan);
    const offX = (W - lngSpan * s) / 2, offY = (H - latSpan * s) / 2;
    const xy = (lat: number, lng: number) => ({ x: offX + (lng - minLng) * s, y: H - (offY + (lat - minLat) * s) });
    const pts = path.map((p) => xy(p[0], p[1]));
    d = pts.map((pt, i) => `${i ? 'L' : 'M'}${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`).join(' ');
    start = pts[0]; end = pts[pts.length - 1];
  }
  return (
    <button onClick={onClick} disabled={loading} className="group relative shrink-0 rounded-xl overflow-hidden border border-stone-200 bg-stone-50" style={{ width: W, height: H }} title="Play this trip">
      {d && (
        <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`}>
          <path d={d} fill="none" stroke="#2F8F4F" strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
          {start && <circle cx={start.x} cy={start.y} r={3.2} fill="#16A34A" stroke="#fff" strokeWidth={1} />}
          {end && <circle cx={end.x} cy={end.y} r={3.2} fill="#E23B2E" stroke="#fff" strokeWidth={1} />}
        </svg>
      )}
      <span className="absolute inset-0 flex items-center justify-center bg-stone-900/0 group-hover:bg-stone-900/25 transition-colors">
        {loading
          ? <svg className="w-5 h-5 animate-spin text-white" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" strokeOpacity="0.3" /><path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
          : <span className="w-7 h-7 rounded-full bg-white/90 flex items-center justify-center shadow opacity-90 group-hover:opacity-100"><svg className="w-3.5 h-3.5 ml-0.5 text-stone-800" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z" /></svg></span>}
      </span>
    </button>
  );
};

const SavedTripsPage: React.FC<{ onClose: () => void; authedFetch: (url: string) => Promise<Response> }> = ({ onClose, authedFetch }) => {
  const [trips, setTrips] = useState<TripRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [playPts, setPlayPts] = useState<any[] | null>(null);
  const [playMeta, setPlayMeta] = useState<TripRow | null>(null);
  const [loadingRow, setLoadingRow] = useState('');

  const fmtDay = (date: string) => new Date(date + 'T12:00:00Z').toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const fmtClock = (t?: number | null) => (t ? new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', timeZone: BUSINESS_TZ }) : '');
  const fmtMiles = (m: number) => `${(m / 1609.34).toFixed(1)} mi`;

  const load = useCallback(async (offset: number, replace: boolean) => {
    setLoading(true); setError('');
    try {
      const qs = new URLSearchParams({ limit: String(PAGE), offset: String(offset) });
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      const r = await authedFetch(`/api/tracking/trips?${qs.toString()}`);
      const d = await r.json();
      if (d?.configured === false) { setError('GPS tracking isn\'t connected yet.'); setTrips([]); return; }
      const rows: TripRow[] = Array.isArray(d?.trips) ? d.trips : [];
      setTrips((prev) => (replace ? rows : [...prev, ...rows]));
      setHasMore(!!d?.hasMore);
      setTotal(d?.total || 0);
    } catch { setError('Could not load saved trips.'); }
    finally { setLoading(false); }
  }, [authedFetch, from, to]);

  useEffect(() => { load(0, true); }, [load]);

  const playRow = async (row: TripRow) => {
    setLoadingRow(`${row.deviceId}_${row.date}_${row.legIndex}`);
    try {
      const r = await authedFetch(`/api/tracking/history?deviceId=${encodeURIComponent(row.deviceId)}&date=${row.date}`);
      const d = await r.json();
      const pts = (d.points || []);
      const legs = buildTrips(pts);
      const leg = legs[row.legIndex];
      const seg = leg ? pts.slice(leg.startIdx, leg.endIdx + 1) : pts;
      if (!seg.length) { setError('That trip\'s points are no longer available.'); return; }
      setPlayMeta(row); setPlayPts(seg);
    } catch { setError('Could not load that trip.'); }
    finally { setLoadingRow(''); }
  };

  return (
    <div className="fixed inset-0 z-[60] bg-stone-900/40 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-3 sm:p-6" onClick={onClose}>
      <div className="bg-white rounded-[2rem] border border-stone-100 shadow-xl w-full max-w-3xl my-2" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between gap-3 p-5 border-b border-stone-100">
          <div>
            <h2 className="text-lg font-black text-stone-800">Saved trips</h2>
            <p className="text-xs font-bold text-stone-400">{total ? `${total} trip${total === 1 ? '' : 's'} archived` : 'Past van routes, newest first'}</p>
          </div>
          <button onClick={onClose} className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-500 flex items-center justify-center text-lg font-black" title="Close">✕</button>
        </div>

        {/* Date-range filter */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-3 border-b border-stone-100 bg-stone-50/50">
          <span className="text-[11px] font-black text-stone-500 uppercase tracking-wide">Dates:</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
          <span className="text-stone-400 text-xs font-bold">→</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-700 text-xs outline-none focus:ring-2 focus:ring-emerald-200" />
          {(from || to) && <button onClick={() => { setFrom(''); setTo(''); }} className="text-[11px] font-bold text-stone-400 hover:text-stone-600 underline">clear</button>}
        </div>

        {/* Trip rows */}
        <div className="p-3 sm:p-4 space-y-2 min-h-[200px]">
          {error && <p className="text-rose-500 text-sm font-bold text-center py-4">{error}</p>}
          {!error && !trips.length && !loading && (
            <p className="text-stone-400 text-sm font-medium text-center py-10">No saved trips{from || to ? ' in that date range' : ' yet'}. Routes are archived nightly once GPS is connected (and any past day you replay gets saved).</p>
          )}
          {trips.map((row, i) => {
            const rowId = `${row.deviceId}_${row.date}_${row.legIndex}`;
            return (
              <div key={`${rowId}_${i}`} className="flex items-center gap-3 rounded-2xl border border-stone-100 bg-white hover:border-stone-200 hover:shadow-sm transition-all p-3">
                <RouteThumb path={row.path} loading={loadingRow === rowId} onClick={() => playRow(row)} />
                <div className="min-w-0 flex-1">
                  <p className="font-black text-stone-800 text-sm truncate">{row.van}{row.legCount > 1 ? <span className="text-stone-400 font-bold"> · trip {row.legIndex + 1}/{row.legCount}</span> : null}</p>
                  <p className="text-xs font-bold text-stone-500">{fmtDay(row.date)}{row.startT ? ` · ${fmtClock(row.startT)}–${fmtClock(row.endT)}` : ''}</p>
                </div>
                <span className="shrink-0 text-[11px] font-black text-stone-600 bg-stone-100 rounded-lg px-2.5 py-1">{fmtMiles(row.meters)}</span>
              </div>
            );
          })}
          {loading && <p className="text-stone-400 text-sm font-bold text-center py-4">Loading…</p>}
          {hasMore && !loading && (
            <button onClick={() => load(trips.length, false)} className="w-full py-2.5 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 text-xs font-black uppercase tracking-wide transition-colors">Load more</button>
          )}
        </div>
      </div>

      {/* Play modal — replays the chosen trip's trajectory */}
      {playPts && playMeta && (
        <div className="fixed inset-0 z-[70] bg-stone-900/60 backdrop-blur-sm flex items-start justify-center overflow-y-auto p-3 sm:p-6" onClick={() => { setPlayPts(null); setPlayMeta(null); }}>
          <div className="bg-white rounded-[2rem] border border-stone-100 shadow-2xl w-full max-w-4xl my-2 p-4" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 mb-3 px-1">
              <div className="min-w-0">
                <h3 className="text-base font-black text-stone-800 truncate">{playMeta.van}{playMeta.legCount > 1 ? ` · trip ${playMeta.legIndex + 1}/${playMeta.legCount}` : ''}</h3>
                <p className="text-xs font-bold text-stone-400">{fmtDay(playMeta.date)}{playMeta.startT ? ` · ${fmtClock(playMeta.startT)}–${fmtClock(playMeta.endT)}` : ''} · {fmtMiles(playMeta.meters)}</p>
              </div>
              <button onClick={() => { setPlayPts(null); setPlayMeta(null); }} className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-500 flex items-center justify-center text-lg font-black shrink-0" title="Close">✕</button>
            </div>
            <RouteReplayMap points={playPts} />
          </div>
        </div>
      )}
    </div>
  );
};

export default SavedTripsPage;
