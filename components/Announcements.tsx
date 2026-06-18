// Renders marketing announcements (banners + popups) inside the parent and
// school portals. Banners stack at the top of the content; popups show once per
// announcement per device (dismissal remembered in localStorage).
import React, { useEffect, useState } from 'react';
import { Announcement, MarketingAudience } from '../types';
import { isAnnouncementLive } from '../services/marketingService';

const STORAGE_KEY = 'ct_dismissed_announcements';

const loadDismissed = (): Record<string, boolean> => {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}'); }
  catch { return {}; }
};
const saveDismissed = (map: Record<string, boolean>) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(map)); } catch { /* ignore */ }
};

// Color treatment per style.
const STYLES: Record<Announcement['style'], { bar: string; popupAccent: string; icon: string }> = {
  sale:  { bar: 'bg-gradient-to-r from-brand-red to-rose-500 text-white', popupAccent: 'bg-brand-red', icon: '🎉' },
  info:  { bar: 'bg-gradient-to-r from-brand-green to-emerald-500 text-white', popupAccent: 'bg-brand-green', icon: '📣' },
  alert: { bar: 'bg-amber-400 text-amber-950', popupAccent: 'bg-amber-500', icon: '⚠️' },
};

interface Props {
  announcements: Announcement[];
  audience: MarketingAudience;
  // The viewer's school id(s) — a parent's children's schools, or a school's own id —
  // used to honor per-school announcement targeting.
  viewerSchoolIds?: string[];
}

const Announcements: React.FC<Props> = ({ announcements, audience, viewerSchoolIds }) => {
  const [dismissed, setDismissed] = useState<Record<string, boolean>>(loadDismissed);

  const live = (announcements || []).filter(a => isAnnouncementLive(a, audience, new Date(), viewerSchoolIds));
  const banners = live.filter(a => a.display === 'banner' && !dismissed[a.id]);
  const popups = live.filter(a => a.display === 'popup' && !dismissed[a.id]);
  const activePopup = popups[0];

  const dismiss = (id: string) => {
    const next = { ...dismissed, [id]: true };
    setDismissed(next);
    saveDismissed(next);
  };

  // Lock body scroll while a popup is up.
  useEffect(() => {
    if (activePopup) {
      const prev = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => { document.body.style.overflow = prev; };
    }
  }, [activePopup]);

  return (
    <>
      {/* Banners */}
      {banners.length > 0 && (
        <div className="space-y-2 mb-4">
          {banners.map(a => {
            const s = STYLES[a.style] || STYLES.info;
            return (
              <div key={a.id} className={`${s.bar} rounded-2xl px-4 py-3 flex items-center gap-3 shadow-lg`}>
                <span className="text-lg shrink-0">{s.icon}</span>
                <div className="min-w-0 flex-1">
                  {a.title && <p className="font-black text-sm leading-tight truncate">{a.title}</p>}
                  <p className="text-xs font-bold opacity-95 leading-snug">{a.message}</p>
                </div>
                {a.ctaLabel && a.ctaUrl && (
                  <a
                    href={a.ctaUrl}
                    target={/^https?:\/\//.test(a.ctaUrl) ? '_blank' : undefined}
                    rel="noreferrer"
                    className="shrink-0 bg-white/25 hover:bg-white/40 px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wide transition-colors"
                  >
                    {a.ctaLabel}
                  </a>
                )}
                {a.dismissible && (
                  <button onClick={() => dismiss(a.id)} className="shrink-0 opacity-70 hover:opacity-100 transition-opacity" title="Dismiss">
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Popup (one at a time) */}
      {activePopup && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-[2rem] max-w-sm w-full overflow-hidden shadow-2xl animate-in zoom-in-95 duration-200">
            <div className={`${(STYLES[activePopup.style] || STYLES.info).popupAccent} h-2`} />
            <div className="p-7 text-center">
              <div className="text-5xl mb-4">{(STYLES[activePopup.style] || STYLES.info).icon}</div>
              {activePopup.title && <h3 className="text-xl font-black text-stone-800 font-display mb-2 leading-tight">{activePopup.title}</h3>}
              <p className="text-stone-500 font-medium text-sm leading-relaxed mb-6">{activePopup.message}</p>
              <div className="flex flex-col gap-2">
                {activePopup.ctaLabel && activePopup.ctaUrl && (
                  <a
                    href={activePopup.ctaUrl}
                    target={/^https?:\/\//.test(activePopup.ctaUrl) ? '_blank' : undefined}
                    rel="noreferrer"
                    onClick={() => dismiss(activePopup.id)}
                    className="w-full px-6 py-3.5 bg-brand-red text-white rounded-xl font-black uppercase text-xs tracking-widest hover:bg-red-600 shadow-lg shadow-red-500/20 transition-colors"
                  >
                    {activePopup.ctaLabel}
                  </a>
                )}
                <button
                  onClick={() => dismiss(activePopup.id)}
                  className="w-full px-6 py-3 text-stone-400 hover:text-stone-600 font-black uppercase text-xs tracking-widest transition-colors"
                >
                  {activePopup.dismissible || !activePopup.ctaLabel ? 'Got it' : 'No thanks'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Announcements;
