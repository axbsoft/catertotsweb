import React, { useEffect, useMemo, useState } from 'react';
import { HelpArticle } from '../types';
import { STARTER_HELP_ARTICLES } from '../constants';
import { auth } from '../lib/firebase';

interface HelpCenterProps {
  audience?: 'parent' | 'school' | 'staff'; // 'staff' = internal team guide (authenticated)
  team?: 'staff' | 'kitchen' | 'driver' | 'all'; // default team tab for the staff guide
  onBack?: () => void;
  onContactSupport?: () => void;
}

// In-app Help Center. Loads published articles from /api/help/articles (served via
// the Admin SDK, so no client Firestore rules needed); when that's empty it falls
// back to the built-in STARTER_HELP_ARTICLES so the page is never blank. Search +
// category grouping + one-tap expand. Kept deliberately lightweight — parents skim
// this on a phone.
const HelpCenter: React.FC<HelpCenterProps> = ({ audience = 'parent', team, onBack, onContactSupport }) => {
  const [remote, setRemote] = useState<HelpArticle[] | null>(null);
  const [search, setSearch] = useState('');
  const [teamTab, setTeamTab] = useState<string>(team && team !== 'all' ? team : 'all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [voted, setVoted] = useState<Record<string, 'up' | 'down'>>(() => {
    try { return JSON.parse(localStorage.getItem('ct_help_votes') || '{}'); } catch { return {}; }
  });

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // The internal staff guide is fetched authenticated (internal roles only); the
        // customer help center stays public.
        const isStaff = audience === 'staff';
        const url = isStaff ? '/api/help/articles?audience=staff' : '/api/help/articles';
        const token = isStaff ? await auth.currentUser?.getIdToken() : null;
        const r = await fetch(url, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined);
        const d = await r.json();
        if (!cancelled) setRemote(Array.isArray(d?.articles) ? d.articles : []);
      } catch { if (!cancelled) setRemote([]); }
    })();
    return () => { cancelled = true; };
  }, [audience]);

  // Real (server) articles back the feedback widget; starter fallbacks aren't in the DB.
  const usingFallback = !(remote && remote.filter(a => a.published).length > 0);
  const viewedRef = React.useRef<Set<string>>(new Set());
  const openArticle = (id: string) => {
    setOpenId(prev => (prev === id ? null : id));
    if (id && !usingFallback && !viewedRef.current.has(id)) {
      viewedRef.current.add(id); // count one view per article per visit
      fetch('/api/help/articles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'view', id }) }).catch(() => { /* best effort */ });
    }
  };
  const vote = (id: string, helpful: boolean) => {
    setVoted(prev => { const next = { ...prev, [id]: (helpful ? 'up' : 'down') as 'up' | 'down' }; try { localStorage.setItem('ct_help_votes', JSON.stringify(next)); } catch { /* ignore */ } return next; });
    if (usingFallback) return; // no real doc to record against yet
    fetch('/api/help/articles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'feedback', id, helpful }) }).catch(() => { /* best effort */ });
  };

  // Use published Firestore articles when any exist; otherwise the starter set.
  const articles = useMemo(() => {
    const source = (remote && remote.filter(a => a.published).length > 0)
      ? remote.filter(a => a.published)
      : STARTER_HELP_ARTICLES;
    const q = search.trim().toLowerCase();
    return source
      // Staff sees ONLY internal guides; customers see their audience + 'all' (never 'staff').
      .filter(a => audience === 'staff' ? a.audience === 'staff' : (!a.audience || a.audience === 'all' || a.audience === audience))
      // Staff guide: filter to the selected team ('all' tab shows everything; a team tab
      // shows that team's guides plus any marked for all teams).
      .filter(a => audience !== 'staff' || teamTab === 'all' || (a.team || 'all') === 'all' || a.team === teamTab)
      .filter(a => !q || a.title.toLowerCase().includes(q) || a.body.toLowerCase().includes(q) || a.category.toLowerCase().includes(q))
      .sort((a, b) => (a.order ?? 99) - (b.order ?? 99));
  }, [remote, search, audience, teamTab]);

  // Turn a normal YouTube/Loom share link into an embeddable URL (a raw watch?v=
  // or youtu.be link won't load in an iframe).
  const toEmbed = (url: string): string => {
    try {
      const u = new URL(url);
      if (u.hostname.includes('youtube.com') && u.searchParams.get('v')) return `https://www.youtube.com/embed/${u.searchParams.get('v')}`;
      if (u.hostname === 'youtu.be') return `https://www.youtube.com/embed/${u.pathname.slice(1)}`;
      if (u.hostname.includes('loom.com') && u.pathname.includes('/share/')) return url.replace('/share/', '/embed/');
      return url;
    } catch { return url; }
  };

  // Group by category, preserving first-seen order.
  const groups = useMemo(() => {
    const map = new Map<string, HelpArticle[]>();
    articles.forEach(a => { const k = a.category || 'Help'; if (!map.has(k)) map.set(k, []); map.get(k)!.push(a); });
    return Array.from(map.entries());
  }, [articles]);

  return (
    <div className="max-w-3xl mx-auto animate-in fade-in pb-16">
      <div className="flex items-center gap-3 mb-6">
        {onBack && (
          <button onClick={onBack} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-brand-red hover:border-red-100 transition-colors shrink-0" title="Back">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
          </button>
        )}
        <div>
          <h1 className="text-2xl font-black text-stone-800 font-display">{audience === 'staff' ? 'Staff guide' : 'Help & tutorials'}</h1>
          <p className="text-stone-500 font-medium text-sm">{audience === 'staff' ? 'How-tos for kitchen, delivery & day-to-day operations.' : 'Quick answers for ordering, payments, and your account.'}</p>
        </div>
      </div>

      {/* Team tabs — staff guide is split by team (Staff / Kitchen / Drivers). */}
      {audience === 'staff' && (
        <div className="flex p-1 bg-stone-100 rounded-2xl mb-4 w-fit max-w-full overflow-x-auto">
          {([['all', 'All'], ['staff', 'Staff'], ['kitchen', 'Kitchen'], ['driver', 'Drivers']] as const).map(([id, label]) => (
            <button key={id} onClick={() => setTeamTab(id)} className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all whitespace-nowrap ${teamTab === id ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>{label}</button>
          ))}
        </div>
      )}

      <div className="relative mb-6">
        <svg className="w-5 h-5 text-stone-300 absolute left-4 top-1/2 -translate-y-1/2" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-4.35-4.35M11 18a7 7 0 100-14 7 7 0 000 14z" /></svg>
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search help…"
          className="w-full bg-white border border-stone-200 rounded-2xl py-3.5 pl-12 pr-4 font-bold text-stone-800 shadow-sm focus:ring-2 focus:ring-orange-200 outline-none"
        />
      </div>

      {articles.length === 0 ? (
        <p className="text-center text-stone-400 font-bold py-16">No articles match “{search}”.</p>
      ) : (
        <div className="space-y-7">
          {groups.map(([category, items]) => (
            <div key={category}>
              <h2 className="text-[11px] font-black uppercase tracking-widest text-stone-400 mb-2 px-1">{category}</h2>
              <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm divide-y divide-stone-50 overflow-hidden">
                {items.map(a => {
                  const open = openId === a.id;
                  return (
                    <div key={a.id}>
                      <button onClick={() => openArticle(a.id)} className="w-full flex items-center gap-3 px-5 py-4 text-left hover:bg-stone-50 transition-colors">
                        <span className="text-xl shrink-0 w-7 text-center">{a.emoji || '📄'}</span>
                        <span className="flex-1 font-bold text-stone-800 text-sm">{a.title}</span>
                        <svg className={`w-4 h-4 text-stone-300 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" /></svg>
                      </button>
                      {open && (
                        <div className="px-5 pb-5 pt-0 animate-in fade-in slide-in-from-top-1">
                          {a.videoUrl && (
                            <div className="relative w-full rounded-2xl overflow-hidden mb-4 bg-stone-100" style={{ paddingTop: '56.25%' }}>
                              <iframe src={toEmbed(a.videoUrl)} title={a.title} className="absolute inset-0 w-full h-full" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
                            </div>
                          )}
                          <div className="text-sm text-stone-600 font-medium leading-relaxed space-y-2 pl-10">
                            {a.body.split('\n').map((line, i) => {
                              const t = line.trim();
                              if (!t) return null;
                              if (/^[-•]\s/.test(t)) return <div key={i} className="flex gap-2"><span className="text-orange-400">•</span><span>{t.replace(/^[-•]\s/, '')}</span></div>;
                              return <p key={i}>{t}</p>;
                            })}
                          </div>
                          {/* Did this answer your question? */}
                          <div className="mt-5 pt-4 border-t border-stone-100 ml-10">
                            {voted[a.id] ? (
                              <div className="flex flex-wrap items-center gap-2">
                                <p className="text-xs font-bold text-stone-400">Thanks for your feedback! 🙏</p>
                                {voted[a.id] === 'down' && onContactSupport && (
                                  <button onClick={onContactSupport} className="text-xs font-black text-stone-600 hover:text-stone-900 underline underline-offset-2">Chat with us →</button>
                                )}
                              </div>
                            ) : (
                              <div className="flex items-center gap-3">
                                <span className="text-xs font-bold text-stone-400">Did this answer your question?</span>
                                <button onClick={() => vote(a.id, true)} aria-label="Yes, this helped" title="Yes" className="w-9 h-9 rounded-full bg-stone-100 hover:bg-emerald-100 text-lg flex items-center justify-center transition-colors">🙂</button>
                                <button onClick={() => vote(a.id, false)} aria-label="No, this didn't help" title="No" className="w-9 h-9 rounded-full bg-stone-100 hover:bg-rose-100 text-lg flex items-center justify-center transition-colors">🙁</button>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="mt-8 bg-gradient-to-r from-orange-50 to-amber-50 border border-orange-100 rounded-[2rem] p-6 flex flex-col sm:flex-row sm:items-center gap-4">
        <div className="flex-1">
          <p className="font-black text-stone-800">{audience === 'staff' ? "Can't find what you need?" : 'Still stuck?'}</p>
          <p className="text-sm text-stone-500 font-medium">{audience === 'staff' ? 'Ask your shift manager — and tell us so we can add it to the guide.' : 'Message our team — we usually reply the same day.'}</p>
        </div>
        {onContactSupport && (
          <button onClick={onContactSupport} className="shrink-0 px-5 py-3 rounded-xl bg-stone-900 hover:bg-black text-white text-[11px] font-black uppercase tracking-widest transition-colors">💬 Contact support</button>
        )}
      </div>
    </div>
  );
};

export default HelpCenter;
