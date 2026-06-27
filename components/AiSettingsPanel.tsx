// Integrations → AI. Lets admins paste API keys for OpenAI, Claude (Anthropic),
// OpenRouter and Google Gemini, choose which provider powers text/vision (e.g. the
// menu PDF reader) and image generation, and save them to app_config/ai via
// /api/ai/config. Keys are write-only from the UI — only a masked hint comes back.
import React, { useEffect, useState } from 'react';
import { auth } from '../lib/firebase';

type ProviderId = 'openai' | 'anthropic' | 'openrouter' | 'gemini' | 'straico';

const PROVIDERS: { id: ProviderId; name: string; help: string; placeholder: string; link: string }[] = [
  { id: 'anthropic', name: 'Claude (Anthropic)', help: 'Used by default for reading menu PDFs.', placeholder: 'sk-ant-...', link: 'https://console.anthropic.com/settings/keys' },
  { id: 'openai', name: 'OpenAI', help: 'Vision, nutrition & AI photo generation.', placeholder: 'sk-...', link: 'https://platform.openai.com/api-keys' },
  { id: 'openrouter', name: 'OpenRouter', help: 'One key, many models (routes to others).', placeholder: 'sk-or-...', link: 'https://openrouter.ai/keys' },
  { id: 'gemini', name: 'Google Gemini', help: 'Vision, text & image generation.', placeholder: 'AIza...', link: 'https://aistudio.google.com/app/apikey' },
  { id: 'straico', name: 'Straico', help: 'One key, many models (aggregator). Vision & text.', placeholder: 'your Straico API key', link: 'https://straico.com/' },
];

type ImageProviderId = 'openai' | 'gemini' | 'straico';

interface Status {
  provider: ProviderId;
  imageProvider: ImageProviderId;
  providers: Record<ProviderId, { set: boolean; hint: string }>;
}

export const AiSettingsPanel: React.FC<{ onSaved?: (d: any) => void }> = ({ onSaved }) => {
  const [status, setStatus] = useState<Status | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [provider, setProvider] = useState<ProviderId>('anthropic');
  const [imageProvider, setImageProvider] = useState<ImageProviderId>('openai');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const authedFetch = async (init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch('/api/ai/config', { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };

  const load = async () => {
    try {
      const r = await authedFetch();
      const d = await r.json();
      if (d?.ok) { setStatus(d); setProvider(d.provider); setImageProvider(d.imageProvider); }
    } catch { /* leave */ }
  };
  useEffect(() => { load(); }, []);

  const save = async () => {
    setBusy(true); setMsg('');
    try {
      const keys: Record<string, string> = {};
      Object.entries(drafts).forEach(([k, v]) => { const val = String(v || ''); if (val.trim()) keys[k] = val.trim(); });
      const r = await authedFetch({ method: 'POST', body: JSON.stringify({ keys, provider, imageProvider }) });
      const d = await r.json();
      if (d?.ok) {
        setStatus(d); setDrafts({}); setProvider(d.provider); setImageProvider(d.imageProvider);
        setMsg('✓ Saved. Changes take effect within ~30 seconds.');
        onSaved?.(d);
      } else setMsg(d?.error || 'Save failed.');
    } catch { setMsg('Save failed.'); }
    setBusy(false);
  };

  const clearKey = async (id: ProviderId) => {
    if (!confirm(`Remove the ${id} key?`)) return;
    setBusy(true); setMsg('');
    try {
      const r = await authedFetch({ method: 'POST', body: JSON.stringify({ keys: { [id]: '__CLEAR__' } }) });
      const d = await r.json();
      if (d?.ok) { setStatus(d); setProvider(d.provider); setImageProvider(d.imageProvider); setMsg('✓ Key removed.'); onSaved?.(d); }
      else setMsg(d?.error || 'Failed.');
    } catch { setMsg('Failed.'); }
    setBusy(false);
  };

  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="font-black text-stone-800 flex items-center gap-2">🤖 AI providers</h3>
          <p className="text-[13px] font-medium text-stone-500 mt-0.5">Add your own API keys. These power the menu PDF reader, nutrition estimates and AI item photos. Keys are stored securely and never shown again — only a masked hint.</p>
        </div>
      </div>

      <div className="mt-5 space-y-3">
        {PROVIDERS.map(p => {
          const st = status?.providers?.[p.id];
          return (
            <div key={p.id} className="rounded-2xl border border-stone-200 p-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="font-black text-stone-800 text-sm flex items-center gap-2">
                    {p.name}
                    {st?.set
                      ? <span className="text-[10px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-600">Set · {st.hint}</span>
                      : <span className="text-[10px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded bg-stone-100 text-stone-400">Not set</span>}
                  </div>
                  <p className="text-[12px] font-medium text-stone-500 mt-0.5">{p.help} <a href={p.link} target="_blank" rel="noopener" className="text-emerald-600 hover:text-emerald-700 underline">Get a key ↗</a></p>
                </div>
                {st?.set && <button onClick={() => clearKey(p.id)} disabled={busy} className="text-[11px] font-bold text-rose-500 hover:text-rose-600 disabled:opacity-50">Remove</button>}
              </div>
              <input
                type="password"
                autoComplete="off"
                value={drafts[p.id] || ''}
                onChange={e => setDrafts(d => ({ ...d, [p.id]: e.target.value }))}
                placeholder={st?.set ? 'Enter a new key to replace…' : p.placeholder}
                className="mt-3 w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-mono text-[12px] text-stone-700 outline-none focus:ring-2 focus:ring-brand-green"
              />
            </div>
          );
        })}
      </div>

      <div className="mt-5 grid sm:grid-cols-2 gap-4">
        <div>
          <label className="text-[11px] font-black text-stone-400 uppercase tracking-widest">Default AI (text &amp; vision)</label>
          <select value={provider} onChange={e => setProvider(e.target.value as ProviderId)} className="mt-1.5 w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green">
            {PROVIDERS.map(p => <option key={p.id} value={p.id} disabled={!status?.providers?.[p.id]?.set}>{p.name}{!status?.providers?.[p.id]?.set ? ' (no key)' : ''}</option>)}
          </select>
          <p className="text-[11px] text-stone-400 mt-1">Used for reading menu PDFs and estimating nutrition.</p>
        </div>
        <div>
          <label className="text-[11px] font-black text-stone-400 uppercase tracking-widest">AI photos</label>
          <select value={imageProvider} onChange={e => setImageProvider(e.target.value as ImageProviderId)} className="mt-1.5 w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green">
            <option value="openai" disabled={!status?.providers?.openai?.set}>OpenAI{!status?.providers?.openai?.set ? ' (no key)' : ''}</option>
            <option value="gemini" disabled={!status?.providers?.gemini?.set}>Gemini{!status?.providers?.gemini?.set ? ' (no key)' : ''}</option>
            <option value="straico" disabled={!status?.providers?.straico?.set}>Straico{!status?.providers?.straico?.set ? ' (no key)' : ''}</option>
          </select>
          <p className="text-[11px] text-stone-400 mt-1">Claude &amp; OpenRouter can't generate images.</p>
        </div>
      </div>

      <div className="mt-5 flex items-center gap-3">
        <button onClick={save} disabled={busy} className="px-6 py-3 bg-brand-green hover:bg-brand-greenDark disabled:opacity-50 text-white font-black uppercase text-[11px] tracking-widest rounded-xl">{busy ? 'Saving…' : 'Save'}</button>
        {msg && <span className="text-[12px] font-bold text-stone-500">{msg}</span>}
      </div>
    </div>
  );
};

export default AiSettingsPanel;
