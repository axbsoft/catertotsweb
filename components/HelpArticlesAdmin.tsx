import React, { useCallback, useEffect, useState } from 'react';
import { auth } from '../lib/firebase';
import { HelpArticle } from '../types';
import { STARTER_HELP_ARTICLES } from '../constants';

// Admin editor for the in-app Help Center. Reads/writes through /api/help/articles
// (Admin SDK) so it works without deploying client Firestore rules. A one-click
// "import starters" seeds the built-in set so there's content to edit from day one.
const blank = (audience: 'parent' | 'school' | 'staff' | 'all' = 'parent'): Partial<HelpArticle> => ({ title: '', category: 'Getting started', emoji: '📄', body: '', audience, order: 1, published: true, videoUrl: '' });

const HelpArticlesAdmin: React.FC = () => {
  const [articles, setArticles] = useState<HelpArticle[]>([]);
  const [editing, setEditing] = useState<Partial<HelpArticle> | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'parent' | 'school' | 'staff' | 'all'>('parent');

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await authedFetch('/api/help/articles?scope=all');
      const d = await r.json();
      setArticles(Array.isArray(d?.articles) ? d.articles : []);
    } catch { setArticles([]); }
    finally { setLoading(false); }
  }, [authedFetch]);

  useEffect(() => { load(); }, [load]);

  const post = async (payload: any): Promise<boolean> => {
    const r = await authedFetch('/api/help/articles', { method: 'POST', body: JSON.stringify(payload) });
    const d = await r.json().catch(() => ({}));
    if (d?.configured === false) { alert('The server isn’t configured yet.'); return false; }
    if (!(r.ok && d?.ok)) { alert(d?.error || 'Request failed.'); return false; }
    return true;
  };

  const save = async () => {
    if (!editing || !editing.title?.trim()) { alert('Give the article a title.'); return; }
    setBusy(true);
    try {
      const { id, ...data } = editing;
      const ok = await post(id ? { action: 'update', id, data } : { action: 'create', data });
      if (ok) { setEditing(null); await load(); }
    } catch (e) { console.error('save help article failed', e); alert('Could not save the article.'); }
    finally { setBusy(false); }
  };

  const remove = async (a: HelpArticle) => {
    if (!confirm(`Delete “${a.title}”?`)) return;
    if (await post({ action: 'delete', id: a.id })) await load();
  };

  const importStarters = async () => {
    const existing = new Set(articles.map(a => a.title.trim().toLowerCase()));
    const toAdd = STARTER_HELP_ARTICLES.filter(s => !existing.has(s.title.trim().toLowerCase()));
    if (toAdd.length === 0) { alert('All starter articles are already imported.'); return; }
    if (!confirm(`Import ${toAdd.length} starter article${toAdd.length === 1 ? '' : 's'} so you can edit them?`)) return;
    setBusy(true);
    try {
      for (const s of toAdd) {
        const { id, ...data } = s;
        await post({ action: 'create', data });
      }
      await load();
    } catch (e) { console.error('import starters failed', e); alert('Could not import starters.'); }
    finally { setBusy(false); }
  };

  const count = (aud: 'parent' | 'school' | 'staff' | 'all') => articles.filter(a => (a.audience || 'parent') === aud).length;
  const visible = articles.filter(a => (a.audience || 'parent') === tab);
  const sorted = [...visible].sort((a, b) => (a.category || '').localeCompare(b.category || '') || (a.order ?? 99) - (b.order ?? 99));

  // Drag to reorder. Dropping onto an item reorders within that item's category
  // (and moves the dragged article into that category if it came from another).
  const [dragId, setDragId] = useState<string | null>(null);
  const [overId, setOverId] = useState<string | null>(null);
  const reorder = async (sourceId: string, targetId: string) => {
    setDragId(null); setOverId(null);
    if (!sourceId || sourceId === targetId) return;
    const drag = articles.find(a => a.id === sourceId);
    const target = articles.find(a => a.id === targetId);
    if (!drag || !target) return;
    const cat = target.category || 'Help';
    const catItems = sorted.filter(a => a.category === cat && a.id !== sourceId);
    const idx = catItems.findIndex(a => a.id === targetId);
    catItems.splice(idx < 0 ? catItems.length : idx, 0, { ...drag, category: cat });
    const changes = new Map<string, Partial<HelpArticle>>();
    catItems.forEach((a, i) => {
      const order = i + 1;
      if (a.id === sourceId) { if ((drag.order ?? 99) !== order || (drag.category || '') !== cat) changes.set(a.id, { order, category: cat }); }
      else if ((a.order ?? 99) !== order) changes.set(a.id, { order });
    });
    if (changes.size === 0) return;
    // Optimistic local update, then persist each changed article.
    setBusy(true);
    setArticles(prev => prev.map(a => changes.has(a.id) ? { ...a, ...changes.get(a.id) } : a));
    try {
      for (const [id, patch] of changes) {
        const base = articles.find(a => a.id === id)!;
        await post({ action: 'update', id, data: { ...base, ...patch } });
      }
    } finally { setBusy(false); await load(); }
  };
  const tabBtn = (k: 'parent' | 'school' | 'staff' | 'all', label: string) => (
    <button onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${tab === k ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>{label} <span className="text-stone-300">{count(k)}</span></button>
  );

  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Help Center articles</h3>
          <p className="text-[11px] font-bold text-stone-400">{articles.length} total · users see the published ones for their role under Help &amp; tutorials</p>
        </div>
        <div className="flex items-center gap-2">
          {!loading && <button onClick={importStarters} disabled={busy} className="px-3 py-2 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors disabled:opacity-40">⬇ Import starters</button>}
          <button onClick={() => setEditing(blank(tab))} className="px-4 py-2 bg-stone-900 text-white rounded-xl text-[11px] font-black uppercase tracking-wide hover:bg-black transition-colors">+ New article</button>
        </div>
      </div>

      {/* Audience tabs — keep school & parent articles separate */}
      <div className="inline-flex bg-stone-100 rounded-2xl p-1 mb-4">
        {tabBtn('parent', '👪 Parents')}
        {tabBtn('school', '🏫 Schools')}
        {tabBtn('staff', '🧑‍🍳 Team')}
        {tabBtn('all', '🌐 Everyone')}
      </div>

      {loading && <p className="text-sm text-stone-400 font-bold py-6 text-center">Loading…</p>}
      {!loading && visible.length === 0 && (
        <p className="text-sm text-stone-400 font-bold py-6 text-center">No {tab === 'all' ? 'shared' : tab} articles yet. {articles.length === 0 ? 'Import the starters to edit, or write your own.' : 'Add one with “+ New article”.'}</p>
      )}

      {sorted.length > 1 && <p className="text-[11px] font-medium text-stone-400 mb-1">Drag the ⠿ handle to set the order parents/schools see.</p>}
      <div className="divide-y divide-stone-50">
        {sorted.map(a => (
          <div
            key={a.id}
            onDragOver={e => { e.preventDefault(); if (overId !== a.id) setOverId(a.id); }}
            onDragLeave={() => setOverId(prev => prev === a.id ? null : prev)}
            onDrop={() => dragId && reorder(dragId, a.id)}
            className={`flex items-center gap-3 py-3 transition-colors ${dragId === a.id ? 'opacity-40' : ''} ${overId === a.id && dragId && dragId !== a.id ? 'bg-emerald-50 rounded-xl' : ''}`}
          >
            <span
              draggable={!busy}
              onDragStart={e => { setDragId(a.id); e.dataTransfer.effectAllowed = 'move'; }}
              onDragEnd={() => { setDragId(null); setOverId(null); }}
              title="Drag to reorder"
              className="shrink-0 text-stone-300 hover:text-stone-500 cursor-grab active:cursor-grabbing select-none px-1 text-lg leading-none"
            >⠿</span>
            <span className="text-xl w-7 text-center shrink-0">{a.emoji || '📄'}</span>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-stone-800 text-sm truncate">{a.title} {!a.published && <span className="text-[9px] font-black uppercase tracking-wide text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded">Draft</span>}</p>
              <p className="text-[11px] font-bold text-stone-400 truncate">{a.category}{a.videoUrl ? ' · 🎬 video' : ''}{(a.helpfulYes || a.helpfulNo) ? ` · 👍 ${a.helpfulYes || 0} 👎 ${a.helpfulNo || 0}` : ''}{a.views ? ` · ${a.views} views` : ''}</p>
            </div>
            <button onClick={() => setEditing(a)} className="shrink-0 px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors">Edit</button>
            <button onClick={() => remove(a)} className="shrink-0 px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-rose-500 hover:bg-rose-50 hover:border-rose-200 transition-colors">Delete</button>
          </div>
        ))}
      </div>

      {editing && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-center justify-center p-4 animate-in fade-in" onClick={() => !busy && setEditing(null)}>
          <div className="bg-white rounded-[2rem] shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
            <h3 className="text-lg font-black text-stone-800 font-display mb-4">{editing.id ? 'Edit article' : 'New article'}</h3>
            <div className="space-y-3">
              <div className="flex gap-3">
                <input value={editing.emoji || ''} onChange={e => setEditing({ ...editing, emoji: e.target.value })} placeholder="📄" className="w-16 text-center bg-stone-50 border border-stone-200 rounded-xl py-2.5 font-bold text-lg outline-none focus:ring-2 focus:ring-orange-200" />
                <input value={editing.title || ''} onChange={e => setEditing({ ...editing, title: e.target.value })} placeholder="Title" className="flex-1 bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-orange-200" />
              </div>
              <div className="flex gap-3">
                <input value={editing.category || ''} onChange={e => setEditing({ ...editing, category: e.target.value })} placeholder="Category" className="flex-1 bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-orange-200" />
                <input type="number" value={editing.order ?? 1} onChange={e => setEditing({ ...editing, order: Number(e.target.value) })} placeholder="Order" className="w-20 bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-orange-200" />
                <select value={editing.audience || 'parent'} onChange={e => setEditing({ ...editing, audience: e.target.value as any })} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-700 text-sm outline-none focus:ring-2 focus:ring-orange-200">
                  <option value="parent">Parents</option>
                  <option value="school">Schools</option>
                  <option value="staff">Team (internal)</option>
                  <option value="all">Everyone</option>
                </select>
                {editing.audience === 'staff' && (
                  <select value={editing.team || 'all'} onChange={e => setEditing({ ...editing, team: e.target.value as any })} title="Which team this guide is for" className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-700 text-sm outline-none focus:ring-2 focus:ring-orange-200">
                    <option value="all">All teams</option>
                    <option value="staff">Staff</option>
                    <option value="kitchen">Kitchen</option>
                    <option value="driver">Drivers</option>
                  </select>
                )}
              </div>
              <textarea value={editing.body || ''} onChange={e => setEditing({ ...editing, body: e.target.value })} placeholder="Body — plain text. Start a line with - for a bullet." rows={8} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-medium text-stone-800 text-sm outline-none focus:ring-2 focus:ring-orange-200 resize-y" />
              <input value={editing.videoUrl || ''} onChange={e => setEditing({ ...editing, videoUrl: e.target.value })} placeholder="Optional video embed URL (YouTube/Loom)" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-orange-200" />
              <label className="flex items-center gap-2 text-sm font-bold text-stone-700">
                <input type="checkbox" checked={!!editing.published} onChange={e => setEditing({ ...editing, published: e.target.checked })} className="w-4 h-4 accent-brand-green" />
                Published (visible to parents)
              </label>
            </div>
            <div className="flex gap-3 mt-5">
              <button onClick={() => setEditing(null)} disabled={busy} className="flex-1 py-3 bg-stone-100 text-stone-500 font-black rounded-2xl uppercase text-xs hover:bg-stone-200 transition-colors">Cancel</button>
              <button onClick={save} disabled={busy} className="flex-1 py-3 bg-emerald-500 text-white font-black rounded-2xl uppercase text-xs hover:bg-emerald-600 transition-colors disabled:opacity-40">{busy ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default HelpArticlesAdmin;
