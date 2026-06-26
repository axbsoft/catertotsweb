import React, { useCallback, useEffect, useState, lazy, Suspense } from 'react';
import { auth } from '../lib/firebase';
import { EMAIL_BLAST_TEMPLATES } from '../constants';

// Reuse the same rich-text editor the composer uses, so editing a template's body
// gives full formatting. Lazy so its chunk loads only when the manager opens.
const RichTextEditor = lazy(() => import('./RichTextEditor'));

interface Template { id: string; emoji: string; name: string; subject: string; body: string; }

interface Props {
  currentSubject: string;
  currentBody: string;
  onApply: (subject: string, body: string) => void; // load a template into the composer
  onClose: () => void;
}

// Strip tags for a plain-text preview on the cards.
const preview = (html: string) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

const EmailTemplatesModal: React.FC<Props> = ({ currentSubject, currentBody, onApply, onClose }) => {
  const [templates, setTemplates] = useState<Template[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // null = card list; otherwise the (partial) template being created/edited.
  const [editing, setEditing] = useState<Partial<Template> | null>(null);
  const [editorKey, setEditorKey] = useState(0);

  const authedFetch = useCallback(async (url: string, init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await authedFetch('/api/marketing/email-templates');
      const d = await r.json();
      if (d?.configured === false) { setErr('Templates aren’t available — the server isn’t configured yet.'); setTemplates([]); return; }
      let list: Template[] = Array.isArray(d?.templates) ? d.templates : [];
      // First time ever: seed the built-in starters so they're editable like any other.
      if (!d?.seeded && list.length === 0) {
        await authedFetch('/api/marketing/email-templates', { method: 'POST', body: JSON.stringify({ action: 'seed', starters: EMAIL_BLAST_TEMPLATES }) });
        const r2 = await authedFetch('/api/marketing/email-templates');
        const d2 = await r2.json();
        list = Array.isArray(d2?.templates) ? d2.templates : [];
      }
      setTemplates(list);
    } catch { setErr('Could not load templates.'); setTemplates([]); }
    finally { setLoading(false); }
  }, [authedFetch]);
  useEffect(() => { load(); }, [load]);

  const startNew = () => { setErr(null); setEditorKey(k => k + 1); setEditing({ emoji: '📧', name: '', subject: '', body: '' }); };
  const startEdit = (t: Template) => { setErr(null); setEditorKey(k => k + 1); setEditing({ ...t }); };
  const saveFromCurrent = () => {
    setErr(null); setEditorKey(k => k + 1);
    setEditing({ emoji: '📧', name: '', subject: currentSubject, body: currentBody });
  };

  const save = async () => {
    if (!editing?.name?.trim()) { setErr('Give the template a name.'); return; }
    setBusy(true); setErr(null);
    try {
      const { id, ...data } = editing;
      const r = await authedFetch('/api/marketing/email-templates', { method: 'POST', body: JSON.stringify(id ? { action: 'update', id, data } : { action: 'create', data }) });
      const d = await r.json().catch(() => ({}));
      if (!(r.ok && d?.ok)) { setErr(d?.error || 'Could not save.'); return; }
      setEditing(null);
      await load();
    } catch { setErr('Could not save the template.'); }
    finally { setBusy(false); }
  };

  const remove = async (t: Template) => {
    if (!window.confirm(`Delete the “${t.name}” template?`)) return;
    setBusy(true);
    try {
      await authedFetch('/api/marketing/email-templates', { method: 'POST', body: JSON.stringify({ action: 'delete', id: t.id }) });
      await load();
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={onClose}>
      <div className="relative w-full max-w-3xl bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-h-[90vh] flex flex-col animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-stone-100">
          <div className="flex items-center gap-2.5 min-w-0">
            {editing && (
              <button onClick={() => setEditing(null)} title="Back" className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-500 flex items-center justify-center transition-colors shrink-0">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
              </button>
            )}
            <h2 className="text-lg font-black text-stone-800 font-display truncate">{editing ? (editing.id ? 'Edit template' : 'New template') : 'Email templates'}</h2>
          </div>
          <button onClick={onClose} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors shrink-0">✕</button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 custom-scrollbar">
          {err && <p className="mb-3 text-sm font-bold text-brand-red">{err}</p>}

          {/* ---- LIST (cards) ---- */}
          {!editing && (
            <>
              <div className="flex flex-wrap items-center gap-2 mb-4">
                <button onClick={startNew} className="px-4 py-2.5 bg-stone-900 text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-black transition-colors">+ New template</button>
                <button onClick={saveFromCurrent} disabled={!currentSubject.trim() && !currentBody.trim()} className="px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-widest text-stone-600 hover:border-stone-800 transition-colors disabled:opacity-40">Save current message</button>
              </div>

              {loading ? (
                <p className="text-center text-stone-400 font-bold py-16">Loading…</p>
              ) : templates.length === 0 ? (
                <p className="text-center text-stone-400 font-bold py-16">No templates yet — create one, or save your current message.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {templates.map(t => (
                    <div key={t.id} className="group relative bg-stone-50 border border-stone-100 rounded-2xl p-4 flex flex-col hover:border-brand-green/40 transition-colors">
                      <div className="flex items-start gap-2.5 mb-2">
                        <span className="text-xl shrink-0">{t.emoji || '📧'}</span>
                        <div className="min-w-0">
                          <p className="text-sm font-black text-stone-800 truncate">{t.name}</p>
                          <p className="text-[11px] font-bold text-stone-400 truncate">{t.subject || 'No subject'}</p>
                        </div>
                      </div>
                      <p className="text-xs text-stone-500 font-medium leading-snug mb-3 flex-1" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{preview(t.body) || '—'}</p>
                      <div className="flex items-center gap-2">
                        <button onClick={() => onApply(t.subject, t.body)} className="flex-1 py-2 bg-brand-green text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-brand-greenDark transition-colors">Use</button>
                        <button onClick={() => startEdit(t)} title="Edit" className="w-8 h-8 rounded-lg bg-white border border-stone-200 text-stone-500 hover:text-stone-800 flex items-center justify-center transition-colors">
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                        </button>
                        <button onClick={() => remove(t)} title="Delete" className="w-8 h-8 rounded-lg bg-white border border-stone-200 text-stone-400 hover:text-brand-red hover:border-rose-200 flex items-center justify-center transition-colors">
                          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ---- EDITOR ---- */}
          {editing && (
            <div className="space-y-4">
              <div className="flex gap-2">
                <input value={editing.emoji || ''} onChange={e => setEditing({ ...editing, emoji: e.target.value })} placeholder="📧" maxLength={4} className="w-16 text-center bg-stone-50 border border-stone-200 rounded-xl py-3 px-2 text-lg outline-none focus:ring-2 focus:ring-brand-green" />
                <input value={editing.name || ''} onChange={e => setEditing({ ...editing, name: e.target.value })} placeholder="Template name (e.g. No lunch Friday)" className="flex-1 bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Subject</label>
                <input value={editing.subject || ''} onChange={e => setEditing({ ...editing, subject: e.target.value })} placeholder="No school lunch this Friday" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Message <span className="normal-case tracking-normal text-stone-300">· use {'{firstName}'} to personalize</span></label>
                <Suspense fallback={<div className="border border-stone-200 rounded-xl bg-stone-50 min-h-[200px] flex items-center justify-center text-sm font-bold text-stone-400">Loading editor…</div>}>
                  <RichTextEditor key={editorKey} value={editing.body || ''} onChange={html => setEditing(e => (e ? { ...e, body: html } : e))} placeholder="Hi {firstName}, …" />
                </Suspense>
              </div>
              <div className="flex items-center justify-end gap-2 pt-1">
                <button onClick={() => setEditing(null)} className="px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-widest text-stone-500 hover:bg-stone-50 transition-colors">Cancel</button>
                <button onClick={save} disabled={busy || !editing.name?.trim()} className="px-5 py-2.5 bg-brand-green text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-40">{busy ? 'Saving…' : (editing.id ? 'Save changes' : 'Create template')}</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default EmailTemplatesModal;
