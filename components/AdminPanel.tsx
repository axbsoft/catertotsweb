
import React, { useState, useMemo, useEffect, useRef, useCallback, lazy, Suspense } from 'react';
import { AdminTab, MenuItem, OrderDetail, User, School, MenuTemplate, Role, BulkOrder, Coupon, Announcement, MarketingAudience, MealRating, PortionSize, HelpArticle, SchoolAgreement, SchoolAgreementTerms } from '../types';
import { formatDateKey, SCHOOLS, ALLERGEN_LIST, MEAL_STANDARDS, UPGRADE_PRESETS, slugifyOption, isItemSafe, itemOptionLabels, tagConflictsWithAllergens, allergenConflictsWithTags, parseNutrientNumber, MEMBERSHIP_MONTHLY_PRICE, DEFAULT_AGREEMENT_TERMS, getFoodImage } from '../constants';
import { consolidateVariants } from '../lib/menuVariants';
import { collection, query, where, getDocs, addDoc, deleteDoc, updateDoc, doc, onSnapshot, orderBy, limit } from 'firebase/firestore';
import { db, auth, storage } from '../lib/firebase';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { createNotification } from '../services/notificationService';
import { ensureSchoolDirectory } from '../services/schoolService';
import { subscribeLunchFund, grantFromFund, LunchFund, AVG_LUNCH_PRICE } from '../services/lunchFundService';
import { marketingService } from '../services/marketingService';
import { reprintJob } from '../services/printService';
import { archiveCustomer, reassignAccount, deleteCustomer } from '../services/customerAdminService';
import OrderBuilder from './OrderBuilder';
import { AiSettingsPanel } from './AiSettingsPanel';
import { GpsSettingsPanel } from './GpsSettingsPanel';
import { DeliveryZonesPanel } from './DeliveryZonesPanel';
const MenuPdfImporter = lazy(() => import('./MenuPdfImporter'));
const MenuCalendarImporter = lazy(() => import('./MenuCalendarImporter'));
const MenuPhotoUploader = lazy(() => import('./MenuPhotoUploader'));
const MenuMediaLibrary = lazy(() => import('./MenuMediaLibrary'));
import RewardsCatalogEditor from './RewardsCatalogEditor';
import ChatText from './ChatText';
import MascotEmojiPicker from './MascotEmojiPicker';
const ImageCropper = lazy(() => import('./ImageCropper'));
// Lazy so TipTap/ProseMirror only loads when an admin opens the email composer.
const RichTextEditor = lazy(() => import('./RichTextEditor'));
const EmailTemplatesModal = lazy(() => import('./EmailTemplatesModal'));
import SchoolTeam from './SchoolTeam';
import HelpArticlesAdmin from './HelpArticlesAdmin';
import HelpCenter from './HelpCenter';
import TrackingMap from './TrackingMap';
import { AgreementContract, printAgreement } from './SchoolAgreement';
import { Conversation, ChatMessage, ChatNote, CannedReply, SupportConfig, subscribeAllConversations, subscribeMessages, sendStaffMessage, markStaffRead, setConversationStatus, hasUnreadForStaff, uploadChatImage, subscribeCannedReplies, addCannedReply, deleteCannedReply, editMessage, subscribeNotes, addNote, deleteNote, toggleReaction, setTyping, isTyping, setSnooze, ensureConversation, subscribeSupportConfig, saveSupportConfig } from '../services/chatService';
import MessageReactions from './MessageReactions';
import { createPortal } from 'react-dom';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Cell, LineChart, Line, PieChart, Pie, Legend } from 'recharts';

// Trigger a client-side CSV download (quotes/escapes cells; no backend needed).
const downloadCsv = (filename: string, rows: (string | number | null)[][]) => {
  const cell = (v: string | number | null) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const csv = rows.map(r => r.map(cell).join(',')).join('\n');
  const blob = new Blob([`﻿${csv}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click();
  document.body.removeChild(a); URL.revokeObjectURL(url);
};

// Email branding editor (Super Admin) — controls the look of every transactional email.
const EmailBrandingPanel: React.FC = () => {
  const [b, setB] = useState<any | null>(null);
  const [busy, setBusy] = useState<null | 'save' | 'preview'>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const authedFetch = async (init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch('/api/email/branding', { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };
  useEffect(() => { (async () => { try { const r = await authedFetch(); const d = await r.json(); if (d?.branding) setB(d.branding); } catch { /* leave */ } })(); }, []);
  const set = (k: string, v: string) => setB((p: any) => ({ ...p, [k]: v }));
  const uploadLogo = async (file: File) => {
    setBusy('save'); setMsg(null);
    try {
      const dataUrl: string = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.onerror = () => rej(new Error('read failed')); r.readAsDataURL(file); });
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ folder: 'email_branding', dataUrl }) });
      const d = await r.json();
      if (d?.url) { set('logoUrl', d.url); setMsg('✓ Logo uploaded — Save to apply.'); } else setMsg(d?.error || 'Upload failed.');
    } catch { setMsg('Upload failed. You can paste a hosted image URL instead.'); }
    setBusy(null);
  };
  const save = async () => { setBusy('save'); setMsg(null); try { const r = await authedFetch({ method: 'POST', body: JSON.stringify(b) }); const d = await r.json(); if (d?.ok) { setB(d.branding); setMsg('✓ Saved — all emails now use this.'); } else setMsg(d?.error || 'Save failed.'); } catch { setMsg('Save failed.'); } setBusy(null); };
  const preview = async () => { setBusy('preview'); setMsg(null); try { const r = await authedFetch({ method: 'POST', body: JSON.stringify({ ...b, preview: true }) }); const d = await r.json(); setMsg(d?.ok ? '✓ Preview sent to your email.' : (d?.error || 'Preview failed.')); } catch { setMsg('Preview failed.'); } setBusy(null); };
  if (!b) return <p className="text-center text-stone-400 font-bold py-10">Loading…</p>;
  const fields: { k: string; label: string; placeholder: string }[] = [
    { k: 'brandName', label: 'Wordmark text', placeholder: '🍎 CaterTots (shown when no logo)' },
    { k: 'footerText', label: 'Footer text', placeholder: 'Healthy school lunches, sorted.' },
    { k: 'footerLinkText', label: 'Footer link text', placeholder: 'catertots.com' },
    { k: 'footerLinkUrl', label: 'Footer link URL', placeholder: 'https://catertots.com' },
    { k: 'fromName', label: 'From name', placeholder: 'CaterTots (shown as the sender name)' },
    { k: 'replyTo', label: 'Reply-to email', placeholder: 'hello@catertots.com' },
  ];
  return (
    <div className="grid lg:grid-cols-[minmax(0,1fr)_18rem] gap-5 items-start">
      <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm space-y-4">
        <div>
          <h3 className="font-black text-stone-800 flex items-center gap-2">🎨 Email branding</h3>
          <p className="text-[13px] font-medium text-stone-500 mt-0.5">Controls the look of <b>every</b> transactional email — receipts, reminders, digests, blasts and more. Changes apply within ~30 seconds.</p>
        </div>
        {/* Logo: upload a hosted image (overrides the wordmark) */}
        <div>
          <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Logo</label>
          <div className="flex items-center gap-3">
            <div className="w-24 h-12 rounded-lg border border-stone-200 bg-stone-50 flex items-center justify-center overflow-hidden shrink-0">
              {b.logoUrl ? <img src={b.logoUrl} alt="" className="max-h-10 max-w-[88px] object-contain" /> : <span className="text-[10px] font-bold text-stone-300">No logo</span>}
            </div>
            <label className="px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors cursor-pointer">{busy === 'save' ? '…' : '⬆ Upload logo'}<input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) uploadLogo(f); e.target.value = ''; }} /></label>
            {b.logoUrl && <button type="button" onClick={() => set('logoUrl', '')} className="text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red">Remove</button>}
          </div>
          <input value={b.logoUrl || ''} onChange={e => set('logoUrl', e.target.value)} placeholder="…or paste a hosted logo URL" className="mt-2 w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-mono text-[12px] text-stone-700 outline-none focus:ring-2 focus:ring-brand-green" />
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div>
            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Brand color</label>
            <div className="flex items-center gap-2">
              <input type="color" value={b.brandColor || '#2F8F4F'} onChange={e => set('brandColor', e.target.value)} className="w-10 h-10 rounded-lg border border-stone-200 bg-white cursor-pointer p-0.5" />
              <input value={b.brandColor || ''} onChange={e => set('brandColor', e.target.value)} placeholder="#2F8F4F" className="flex-1 bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-mono text-sm text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
            </div>
          </div>
          <div>
            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Page background</label>
            <div className="flex items-center gap-2">
              <input type="color" value={b.pageBg || '#FFFCF4'} onChange={e => set('pageBg', e.target.value)} className="w-10 h-10 rounded-lg border border-stone-200 bg-white cursor-pointer p-0.5" />
              <input value={b.pageBg || ''} onChange={e => set('pageBg', e.target.value)} placeholder="#FFFCF4" className="flex-1 bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-mono text-sm text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
            </div>
          </div>
        </div>
        {fields.map(f => (
          <div key={f.k}>
            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">{f.label}</label>
            <input value={b[f.k] || ''} onChange={e => set(f.k, e.target.value)} placeholder={f.placeholder} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-sm text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
          </div>
        ))}
        {msg && <p className={`text-sm font-bold ${msg.startsWith('✓') ? 'text-emerald-600' : 'text-brand-red'}`}>{msg}</p>}
        <div className="flex gap-2">
          <button onClick={preview} disabled={!!busy} className="px-4 py-3 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-2xl font-black uppercase text-[11px] tracking-widest transition-colors disabled:opacity-40">{busy === 'preview' ? 'Sending…' : 'Send preview to me'}</button>
          <button onClick={save} disabled={!!busy} className="flex-1 py-3 bg-brand-green hover:bg-brand-greenDark text-white rounded-2xl font-black uppercase text-[11px] tracking-widest transition-colors disabled:opacity-40">{busy === 'save' ? 'Saving…' : 'Save branding'}</button>
        </div>
      </div>
      {/* Live preview */}
      <div className="lg:sticky lg:top-6">
        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2">Preview</p>
        <div className="rounded-2xl overflow-hidden border border-stone-100 shadow-sm" style={{ background: b.pageBg || '#FFFCF4' }}>
          <div className="p-3">
            <div className="bg-white rounded-xl overflow-hidden border border-stone-100">
              <div className="px-4 py-3" style={{ background: b.brandColor || '#2F8F4F' }}>
                {b.logoUrl ? <img src={b.logoUrl} alt="" className="h-6" /> : <span className="text-white font-black text-sm">{b.brandName || '🍎 CaterTots'}</span>}
              </div>
              <div className="p-4">
                <p className="font-black text-stone-800 text-sm">Order confirmed 🎉</p>
                <p className="text-[11px] text-stone-500 mt-1 leading-snug">Your lunches are confirmed and on the schedule.</p>
                <span className="inline-block mt-3 px-3 py-1.5 rounded-lg text-white text-[9px] font-black uppercase tracking-wide" style={{ background: b.brandColor || '#2F8F4F' }}>View your orders</span>
                <p className="text-[9px] text-stone-300 mt-3 pt-2 border-t border-stone-100">{b.footerText || 'Healthy school lunches, sorted.'} · <span style={{ color: b.brandColor || '#2F8F4F' }}>{b.footerLinkText || 'catertots.com'}</span></p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

// Automated-email copy editor (Admin / Super Admin) — reword the recurring emails
// the app sends on its own (daily lunch, weekly summary). Backed by /api/email/copy.
// Branding-accurate email preview shell (matches the 🎨 Email branding preview).
// Module-level so it isn't recreated each render — otherwise the live preview (and its
// logo image) would remount on every keystroke.
const EmailPreviewShell: React.FC<{ brand: any; subject?: string; bodyHtml?: string }> = ({ brand, subject, bodyHtml }) => (
  <div className="rounded-2xl overflow-hidden border border-stone-100 shadow-sm" style={{ background: brand.pageBg }}>
    <div className="p-3">
      <div className="bg-white rounded-xl overflow-hidden border border-stone-100">
        <div className="px-4 py-3" style={{ background: brand.brandColor }}>
          {brand.logoUrl ? <img src={brand.logoUrl} alt="" className="h-6 max-h-6 object-contain" /> : <span className="text-white font-black text-sm">{brand.brandName}</span>}
        </div>
        <div className="p-4">
          <p className="font-black text-stone-800 text-base break-words">{subject || <span className="text-stone-300">Your subject…</span>}</p>
          {bodyHtml && bodyHtml.trim()
            ? <div className="ct-rte prose-sm max-w-none mt-2 text-stone-600 text-sm leading-relaxed break-words" dangerouslySetInnerHTML={{ __html: bodyHtml }} />
            : <p className="text-stone-300 text-sm mt-2">Start typing your message…</p>}
          <p className="text-[10px] text-stone-300 mt-4 pt-3 border-t border-stone-100">{brand.footerText} · <span style={{ color: brand.brandColor }}>{brand.footerLinkText}</span></p>
        </div>
      </div>
    </div>
  </div>
);

const AutomatedEmailsPanel: React.FC = () => {
  const [tpls, setTpls] = useState<any[] | null>(null);
  const [vals, setVals] = useState<Record<string, Record<string, string>>>({});
  const [scheds, setScheds] = useState<Record<string, any>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<Record<string, string>>({});
  const authedFetch = async (init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch('/api/email/copy', { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };
  const load = async () => { try { const r = await authedFetch(); const d = await r.json(); if (d?.templates) { setTpls(d.templates); const v: any = {}, sc: any = {}; d.templates.forEach((t: any) => { v[t.id] = {}; t.fields.forEach((f: any) => { v[t.id][f.key] = f.value; }); sc[t.id] = t.schedule || { enabled: true, frequency: 'daily', weekday: 5, dayOfMonth: 1 }; }); setVals(v); setScheds(sc); } } catch { /* leave */ } };
  useEffect(() => { load(); }, []);
  const setField = (id: string, k: string, val: string) => setVals(p => ({ ...p, [id]: { ...p[id], [k]: val } }));
  const setSched = (id: string, k: string, val: any) => setScheds(p => ({ ...p, [id]: { ...p[id], [k]: val } }));
  const save = async (id: string) => { setBusy(`${id}:save`); setMsg(m => ({ ...m, [id]: '' })); try { const r = await authedFetch({ method: 'POST', body: JSON.stringify({ id, values: vals[id], schedule: scheds[id] }) }); const d = await r.json(); setMsg(m => ({ ...m, [id]: d?.ok ? '✓ Saved — live within ~30s.' : (d?.error || 'Save failed.') })); if (d?.ok) load(); } catch { setMsg(m => ({ ...m, [id]: 'Save failed.' })); } setBusy(null); };
  const reset = async (id: string) => { if (!confirm('Reset this email to the default wording?')) return; setBusy(`${id}:reset`); try { const r = await authedFetch({ method: 'POST', body: JSON.stringify({ id, reset: true }) }); const d = await r.json(); setMsg(m => ({ ...m, [id]: d?.ok ? '✓ Reset to default.' : (d?.error || 'Reset failed.') })); if (d?.ok) load(); } catch { setMsg(m => ({ ...m, [id]: 'Reset failed.' })); } setBusy(null); };
  const preview = async (id: string) => { setBusy(`${id}:preview`); setMsg(m => ({ ...m, [id]: '' })); try { const r = await authedFetch({ method: 'POST', body: JSON.stringify({ id, preview: true, values: vals[id] }) }); const d = await r.json(); setMsg(m => ({ ...m, [id]: d?.ok ? '✓ Preview sent to your email.' : (d?.error || 'Preview failed.') })); } catch { setMsg(m => ({ ...m, [id]: 'Preview failed.' })); } setBusy(null); };

  // ── Custom recurring emails (admin-created; /api/marketing/automated-emails) ──
  const [customs, setCustoms] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null); // form model; null = closed
  const [cbusy, setCbusy] = useState<string | null>(null);
  const [cmsg, setCmsg] = useState<string | null>(null);
  const caFetch = async (init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch('/api/marketing/automated-emails', { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };
  const loadCustoms = async () => { try { const r = await caFetch(); const d = await r.json(); if (d?.items) setCustoms(d.items); } catch { /* leave */ } };
  useEffect(() => { loadCustoms(); }, []);
  const BLANK = { name: '', subject: '', body: '', audience: 'all', frequency: 'weekly', weekday: 1, dayOfMonth: 1, hour: 9, enabled: true, promotional: false };
  const HOURS = Array.from({ length: 24 }, (_, h) => ({ h, label: `${((h + 11) % 12) + 1}:00 ${h < 12 ? 'AM' : 'PM'}` }));
  const hourLabel = (h: any) => HOURS[typeof h === 'number' ? h : 9]?.label || '9:00 AM';
  const editField = (k: string, v: any) => setEditing((s: any) => ({ ...s, [k]: v }));
  const saveCustom = async () => {
    if (!editing.subject?.trim() || !editing.body?.trim()) { setCmsg('Add a subject and a message.'); return; }
    setCbusy('save'); setCmsg(null);
    try { const r = await caFetch({ method: 'POST', body: JSON.stringify(editing) }); const d = await r.json(); if (d?.ok) { setEditing(null); loadCustoms(); } else setCmsg(d?.error || 'Save failed.'); } catch { setCmsg('Save failed.'); }
    setCbusy(null);
  };
  const deleteCustom = async (id: string) => { if (!confirm('Delete this automated email?')) return; try { await caFetch({ method: 'POST', body: JSON.stringify({ delete: id }) }); loadCustoms(); } catch { /* ignore */ } };
  const toggleCustom = async (e: any) => { try { await caFetch({ method: 'POST', body: JSON.stringify({ ...e, enabled: !e.enabled }) }); loadCustoms(); } catch { /* ignore */ } };
  const previewCustom = async () => { setCbusy('preview'); setCmsg(null); try { const r = await caFetch({ method: 'POST', body: JSON.stringify({ preview: true, subject: editing.subject, body: editing.body }) }); const d = await r.json(); setCmsg(d?.ok ? '✓ Preview sent to your email.' : (d?.error || 'Preview failed.')); } catch { setCmsg('Preview failed.'); } setCbusy(null); };
  const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const freqLabel = (e: any) => `${e.frequency === 'daily' ? 'Daily' : e.frequency === 'monthly' ? `Monthly · day ${e.dayOfMonth ?? 1}` : `Weekly · ${DOW[e.weekday ?? 0]}`} · ${hourLabel(e.hour)} PT`;
  const schedLabel = (sc: any) => !sc ? '' : `${sc.frequency === 'daily' ? 'Daily' : sc.frequency === 'monthly' ? `Monthly · day ${sc.dayOfMonth ?? 1}` : `Weekly · ${DOW[sc.weekday ?? 5]}`} · ${hourLabel(sc.hour)} PT`;
  const audLabel = (a: string) => a === 'parent' ? 'Parents' : a === 'school' ? 'Schools' : a === 'leads' ? 'Leads' : 'Everyone';
  // Which built-in template card is expanded for editing (null = show the grid).
  const [openTpl, setOpenTpl] = useState<string | null>(null);
  // Live email branding (logo, colors, footer) — so previews match the real emails.
  const [branding, setBranding] = useState<any | null>(null);
  useEffect(() => { (async () => { try { const t = await auth.currentUser?.getIdToken(); const r = await fetch('/api/email/branding', { headers: t ? { Authorization: `Bearer ${t}` } : {} }); const d = await r.json(); if (d?.branding) setBranding(d.branding); } catch { /* defaults below */ } })(); }, []);
  const brand = {
    brandColor: branding?.brandColor || '#2F8F4F', pageBg: branding?.pageBg || '#FFFCF4',
    logoUrl: branding?.logoUrl || '', brandName: branding?.brandName || '🍎 CaterTots',
    footerText: branding?.footerText || 'Healthy school lunches, sorted.', footerLinkText: branding?.footerLinkText || 'catertots.com',
  };
  if (!tpls) return <p className="text-center text-stone-400 font-bold py-10">Loading…</p>;
  return (
    <div className="space-y-5">
      {!openTpl && !editing && (
        <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-black text-stone-800 flex items-center gap-2">📧 Automated emails</h3>
            <p className="text-[13px] font-medium text-stone-500 mt-0.5">Emails the app sends on a schedule — the built-in ones plus any you create. Click a card to edit it. Use <code className="bg-stone-100 text-stone-600 rounded px-1 font-mono text-[11px]">{'{firstName}'}</code> to personalize. Changes go live within ~30 seconds.</p>
          </div>
          <button onClick={() => { setEditing({ ...BLANK }); setCmsg(null); }} className="shrink-0 px-4 py-2.5 bg-brand-green hover:bg-brand-greenDark text-white rounded-xl text-[11px] font-black uppercase tracking-widest transition-colors">+ New</button>
        </div>
      )}
      {/* One unified grid — built-in system emails + your own; click a card to edit */}
      {!openTpl && !editing && (
        <div className="grid sm:grid-cols-2 gap-3">
          {tpls.map(t => {
            const sc = scheds[t.id] || {};
            const on = sc.enabled !== false;
            return (
              <div key={t.id} onClick={() => setOpenTpl(t.id)} className={`group relative rounded-2xl border p-4 transition-all cursor-pointer hover:shadow-md hover:border-brand-green/40 ${on ? 'border-stone-100 bg-white' : 'border-stone-200 bg-stone-50/60 opacity-80'}`}>
                <div className="flex items-start justify-between gap-2">
                  <p className="font-black text-stone-800 text-sm truncate pr-1">{t.name}</p>
                  <button type="button" onClick={e => { e.stopPropagation(); setSched(t.id, 'enabled', !on); }} title={on ? 'On — turn off' : 'Paused — turn on'} className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${on ? 'bg-brand-green' : 'bg-stone-300'}`}><span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-4' : ''}`} /></button>
                </div>
                <p className="text-[12px] font-medium text-stone-500 mt-1 line-clamp-2">{t.desc}</p>
                <p className="text-[11px] font-bold text-stone-400 mt-2">{schedLabel(sc)} · system</p>
              </div>
            );
          })}
          {customs.map(e => (
            <div key={e.id} className={`group relative rounded-2xl border p-4 transition-all cursor-pointer hover:shadow-md hover:border-brand-green/40 ${e.enabled === false ? 'border-stone-200 bg-stone-50/60 opacity-80' : 'border-stone-100 bg-white'}`} onClick={() => { setEditing({ ...BLANK, ...e }); setCmsg(null); }}>
              <div className="flex items-start justify-between gap-2">
                <p className="font-black text-stone-800 text-sm truncate pr-1">{e.name || e.subject || 'Untitled'}</p>
                <button onClick={ev => { ev.stopPropagation(); toggleCustom(e); }} title={e.enabled === false ? 'Paused — turn on' : 'On — turn off'} className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${e.enabled === false ? 'bg-stone-300' : 'bg-brand-green'}`}><span className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${e.enabled === false ? '' : 'translate-x-4'}`} /></button>
              </div>
              <p className="text-[12px] font-medium text-stone-500 truncate mt-1">{e.subject || '—'}</p>
              <p className="text-[11px] font-bold text-stone-400 mt-2">{freqLabel(e)}</p>
              <p className="text-[11px] font-bold text-stone-400">{audLabel(e.audience)}{e.lastSentAt ? ` · last sent ${new Date(e.lastSentAt).toLocaleDateString()}` : ''}</p>
              <button onClick={ev => { ev.stopPropagation(); deleteCustom(e.id); }} title="Delete" className="absolute bottom-3 right-3 text-stone-300 hover:text-brand-red opacity-0 group-hover:opacity-100 transition-opacity text-sm font-black">✕</button>
            </div>
          ))}
        </div>
      )}

      {/* Built-in editor — copy + schedule + a branding-accurate live preview */}
      {openTpl && (() => {
        const t = tpls.find((x: any) => x.id === openTpl);
        if (!t) return null;
        const fieldVal = (k: string) => (vals[t.id]?.[k] ?? '') || (t.fields.find((f: any) => f.key === k)?.default || '');
        const sample = (s: string) => String(s || '').replace(/\{day\}/g, 'Friday').replace(/\{meals\}/g, 'Mac & Cheese, Milk').replace(/\{weekStart\}/g, 'Jun 22');
        const previewBody = `<p>${sample(fieldVal('intro'))}</p><p style="color:#a8a29e;font-size:13px">— the lunch details appear here —</p><p style="color:#a8a29e;font-size:13px">${sample(fieldVal('footer'))}</p>`;
        const on = scheds[t.id]?.enabled !== false;
        return (
          <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
            <div className="flex items-center justify-between gap-3 mb-3">
              <button onClick={() => setOpenTpl(null)} className="text-[11px] font-black uppercase tracking-wide text-stone-500 hover:text-stone-800">← All automated emails</button>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-black uppercase tracking-wide text-stone-400">{on ? 'On' : 'Paused'}</span>
                <button type="button" onClick={() => setSched(t.id, 'enabled', !on)} className={`relative w-11 h-6 rounded-full transition-colors ${on ? 'bg-brand-green' : 'bg-stone-300'}`}><span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : ''}`} /></button>
              </div>
            </div>
            <div className="grid lg:grid-cols-2 gap-5">
              <div className="space-y-3 min-w-0">
                <div>
                  <h4 className="font-black text-stone-800">{t.name}</h4>
                  <p className="text-[12px] font-medium text-stone-500 mt-0.5">{t.desc}</p>
                  {t.vars?.length > 0 && <p className="text-[11px] font-bold text-stone-400 mt-1.5">Placeholders: {t.vars.map((v: string) => <code key={v} className="bg-stone-100 text-stone-600 rounded px-1.5 py-0.5 mr-1 font-mono text-[11px]">{v}</code>)}</p>}
                </div>
                <div className="rounded-2xl border border-stone-100 bg-stone-50 p-3 flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Sends</span>
                  <select value={scheds[t.id]?.frequency || 'daily'} onChange={e => setSched(t.id, 'frequency', e.target.value)} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                  {scheds[t.id]?.frequency === 'weekly' && (
                    <><span className="text-[12px] font-bold text-stone-400">on</span>
                    <select value={scheds[t.id]?.weekday ?? 5} onChange={e => setSched(t.id, 'weekday', parseInt(e.target.value, 10))} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                      {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={i} value={i}>{d}</option>)}
                    </select></>
                  )}
                  {scheds[t.id]?.frequency === 'monthly' && (
                    <><span className="text-[12px] font-bold text-stone-400">on day</span>
                    <select value={scheds[t.id]?.dayOfMonth ?? 1} onChange={e => setSched(t.id, 'dayOfMonth', parseInt(e.target.value, 10))} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                      {Array.from({ length: 28 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                    </select></>
                  )}
                  <span className="text-[12px] font-bold text-stone-400">at</span>
                  <select value={scheds[t.id]?.hour ?? 9} onChange={e => setSched(t.id, 'hour', parseInt(e.target.value, 10))} className="bg-white border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                    {HOURS.map(h => <option key={h.h} value={h.h}>{h.label}</option>)}
                  </select>
                  <span className="text-[11px] font-black uppercase tracking-wide text-stone-400">PST</span>
                </div>
                {t.fields.map((f: any) => (
                  <div key={f.key}>
                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1 block">{f.label}{!f.overridden && <span className="ml-1 normal-case tracking-normal text-stone-300">· using default</span>}</label>
                    {f.multiline
                      ? <textarea value={vals[t.id]?.[f.key] ?? ''} onChange={e => setField(t.id, f.key, e.target.value)} rows={2} placeholder={f.default} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-medium text-stone-800 resize-y outline-none focus:ring-2 focus:ring-brand-green" />
                      : <input value={vals[t.id]?.[f.key] ?? ''} onChange={e => setField(t.id, f.key, e.target.value)} placeholder={f.default} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />}
                  </div>
                ))}
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">Live preview</p>
                <div className="lg:sticky lg:top-2"><EmailPreviewShell brand={brand} subject={fieldVal('heading')} bodyHtml={previewBody} /></div>
              </div>
            </div>
            {msg[t.id] && <p className={`text-sm font-bold mt-3 ${msg[t.id].startsWith('✓') ? 'text-emerald-600' : 'text-brand-red'}`}>{msg[t.id]}</p>}
            <div className="flex gap-2 mt-3 pt-3 border-t border-stone-100">
              <button onClick={() => reset(t.id)} disabled={!!busy} className="px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red border border-stone-200 transition-colors disabled:opacity-40">{busy === `${t.id}:reset` ? '…' : 'Reset'}</button>
              <button onClick={() => preview(t.id)} disabled={!!busy} className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-[11px] font-black uppercase tracking-widest transition-colors disabled:opacity-40">{busy === `${t.id}:preview` ? 'Sending…' : 'Email me a test'}</button>
              <button onClick={() => save(t.id)} disabled={!!busy} className="flex-1 py-2.5 bg-brand-green hover:bg-brand-greenDark text-white rounded-xl text-[11px] font-black uppercase tracking-widest transition-colors disabled:opacity-40">{busy === `${t.id}:save` ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
        );
      })()}

      {/* Editor for a custom automated email (opened from a card or “+ New”) */}
      {editing && (() => {
          const previewBody = String(editing.body || '').replace(/\{first_?name\}/gi, 'Yaz');
          return (
          <div className="rounded-2xl border border-brand-green/30 bg-emerald-50/30 p-4">
            <div className="grid lg:grid-cols-2 gap-5">
              {/* LEFT — inputs */}
              <div className="space-y-3 min-w-0">
                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1 block">Name <span className="normal-case tracking-normal text-stone-300">· internal</span></label>
                    <input value={editing.name} onChange={e => editField('name', e.target.value)} placeholder="e.g. Monday menu highlights" className="w-full bg-white border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1 block">Audience</label>
                    <select value={editing.audience} onChange={e => editField('audience', e.target.value)} className="w-full bg-white border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                      <option value="all">Everyone (parents &amp; schools)</option>
                      <option value="parent">Parents only</option>
                      <option value="school">Schools only</option>
                      <option value="leads">Leads (waitlist &amp; enquiries)</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1 block">Subject</label>
                  <input value={editing.subject} onChange={e => editField('subject', e.target.value)} placeholder="What's the email about?" className="w-full bg-white border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
                </div>
                <div>
                  <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1 block">Message</label>
                  <Suspense fallback={<div className="border border-stone-200 rounded-xl bg-white min-h-[160px] flex items-center justify-center text-sm font-bold text-stone-400">Loading editor…</div>}>
                    <RichTextEditor key={editing.id || 'new'} value={editing.body} onChange={(html: string) => editField('body', html)} placeholder="Hi {firstName}, …" />
                  </Suspense>
                </div>
                <div className="rounded-2xl border border-stone-100 bg-white p-3 flex flex-wrap items-center gap-2">
                  <span className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Sends</span>
                  <select value={editing.frequency} onChange={e => editField('frequency', e.target.value)} className="bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                  {editing.frequency === 'weekly' && (
                    <><span className="text-[12px] font-bold text-stone-400">on</span>
                    <select value={editing.weekday} onChange={e => editField('weekday', parseInt(e.target.value, 10))} className="bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                      {['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => <option key={i} value={i}>{d}</option>)}
                    </select></>
                  )}
                  {editing.frequency === 'monthly' && (
                    <><span className="text-[12px] font-bold text-stone-400">on day</span>
                    <select value={editing.dayOfMonth} onChange={e => editField('dayOfMonth', parseInt(e.target.value, 10))} className="bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                      {Array.from({ length: 28 }, (_, i) => i + 1).map(n => <option key={n} value={n}>{n}</option>)}
                    </select></>
                  )}
                  <span className="text-[12px] font-bold text-stone-400">at</span>
                  <select value={editing.hour ?? 9} onChange={e => editField('hour', parseInt(e.target.value, 10))} className="bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2.5 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                    {HOURS.map(h => <option key={h.h} value={h.h}>{h.label}</option>)}
                  </select>
                  <span className="text-[11px] font-black uppercase tracking-wide text-stone-400">PST</span>
                </div>
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={editing.enabled !== false} onChange={e => editField('enabled', e.target.checked)} className="w-4 h-4 rounded accent-brand-green" /><span className="text-sm font-bold text-stone-600">Active</span></label>
                  <label className="flex items-center gap-2 cursor-pointer"><input type="checkbox" checked={!!editing.promotional} onChange={e => editField('promotional', e.target.checked)} className="w-4 h-4 rounded accent-brand-green" /><span className="text-sm font-bold text-stone-600">Promotional <span className="font-medium text-stone-400">(adds an unsubscribe link)</span></span></label>
                </div>
              </div>
              {/* RIGHT — live preview */}
              <div className="min-w-0">
                <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-2">Live preview</p>
                <div className="lg:sticky lg:top-2">
                  <EmailPreviewShell brand={brand} subject={editing.subject} bodyHtml={previewBody} />
                  <p className="text-[11px] font-medium text-stone-400 mt-2">{audLabel(editing.audience)} · {freqLabel(editing)}. {'{firstName}'} shows the recipient's name (previewed as “Yaz”).</p>
                </div>
              </div>
            </div>
            {cmsg && <p className={`text-sm font-bold mt-3 ${cmsg.startsWith('✓') ? 'text-emerald-600' : 'text-brand-red'}`}>{cmsg}</p>}
            <div className="flex flex-wrap gap-2 mt-3 pt-3 border-t border-emerald-100">
              <button onClick={() => { setEditing(null); setCmsg(null); }} disabled={!!cbusy} className="px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600 border border-stone-200 transition-colors disabled:opacity-40">Cancel</button>
              {editing.id && <button onClick={async () => { await deleteCustom(editing.id); setEditing(null); }} disabled={!!cbusy} className="px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red border border-stone-200 hover:border-rose-200 transition-colors disabled:opacity-40">Delete</button>}
              <button onClick={previewCustom} disabled={!!cbusy} className="px-4 py-2.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-xl text-[11px] font-black uppercase tracking-widest transition-colors disabled:opacity-40">{cbusy === 'preview' ? 'Sending…' : 'Email me a test'}</button>
              <button onClick={saveCustom} disabled={!!cbusy} className="flex-1 py-2.5 bg-brand-green hover:bg-brand-greenDark text-white rounded-xl text-[11px] font-black uppercase tracking-widest transition-colors disabled:opacity-40">{cbusy === 'save' ? 'Saving…' : 'Save'}</button>
            </div>
          </div>
          );
        })()}
    </div>
  );
};

// QuickBooks Online panel for the Timesheets report: connect/disconnect, map
// team members to QBO employees, and push the selected range's shifts as
// TimeActivity records. All gated behind server config (configured:false → hint).
const QuickBooksPanel: React.FC<{ mode?: 'manage' | 'sync'; from?: string; to?: string; onGoIntegrations?: () => void }> = ({ mode = 'manage', from, to, onGoIntegrations }) => {
  const [status, setStatus] = useState<any | null>(null);
  const [map, setMap] = useState<{ qboEmployees: any[]; team: any[] } | null>(null);
  const [showMap, setShowMap] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [result, setResult] = useState<any | null>(null);

  const authedFetch = async (url: string, init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };
  const loadStatus = async () => { try { const r = await authedFetch('/api/quickbooks/status'); setStatus(await r.json()); } catch { setStatus({ configured: false }); } };
  const loadMap = async () => { try { const r = await authedFetch('/api/quickbooks/employees'); setMap(await r.json()); } catch { /* ignore */ } };
  useEffect(() => { loadStatus(); }, []);

  const connect = async () => { const t = await auth.currentUser?.getIdToken(); window.location.href = `/api/quickbooks/connect?token=${encodeURIComponent(t || '')}`; };
  const disconnect = async () => { if (!confirm('Disconnect QuickBooks?')) return; await authedFetch('/api/quickbooks/disconnect', { method: 'POST' }); setStatus(null); setMap(null); setShowMap(false); loadStatus(); };
  const toggleMap = async () => { const next = !showMap; setShowMap(next); if (next && !map) await loadMap(); };
  const setMapping = async (userId: string, employeeId: string) => {
    setMap(m => m ? ({ ...m, team: m.team.map((t: any) => t.id === userId ? { ...t, quickbooksEmployeeId: employeeId || null } : t) }) : m);
    await authedFetch('/api/quickbooks/employees', { method: 'POST', body: JSON.stringify({ userId, employeeId: employeeId || null }) });
  };
  const [matching, setMatching] = useState(false);
  const autoMatch = async () => {
    setMatching(true);
    try { const r = await authedFetch('/api/quickbooks/employees', { method: 'POST', body: JSON.stringify({ action: 'automatch' }) }); const d = await r.json(); await loadMap(); setResult({ note: `Auto-matched ${d.matched || 0} by email.` }); }
    catch { /* ignore */ } finally { setMatching(false); }
  };
  const sync = async () => {
    setSyncing(true); setResult(null);
    try { const r = await authedFetch('/api/quickbooks/sync-time', { method: 'POST', body: JSON.stringify({ from, to }) }); setResult(await r.json()); }
    catch { setResult({ error: 'Sync failed.' }); } finally { setSyncing(false); }
  };
  const setAutoSync = async (on: boolean) => {
    setStatus((s: any) => s ? { ...s, autoSync: on } : s);
    await authedFetch('/api/quickbooks/status', { method: 'POST', body: JSON.stringify({ autoSync: on }) });
  };

  if (!status) return null;
  // In sync mode (Timesheets), stay quiet when QuickBooks isn't set up at all.
  if (status.configured === false) {
    if (mode === 'sync') return null;
    return (
      <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
        <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-1">QuickBooks</h3>
        <p className="text-[11px] font-bold text-stone-400">Not enabled. Add <span className="text-stone-600">QUICKBOOKS_CLIENT_ID / SECRET / REDIRECT_URI</span> on the server to sync timesheets to QuickBooks Online.</p>
      </div>
    );
  }
  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-9 h-9 rounded-xl bg-[#2CA01C]/10 text-[#2CA01C] flex items-center justify-center font-black">qb</span>
          <div>
            <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide flex items-center gap-2">QuickBooks{status.env === 'sandbox' && <span className="bg-amber-50 text-amber-600 text-[9px] px-1.5 py-0.5 rounded normal-case tracking-normal">Sandbox</span>}</h3>
            <p className="text-[11px] font-bold text-stone-400">{status.connected ? `Connected${status.companyName ? ` · ${status.companyName}` : ''}` : 'Not connected'}</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {mode === 'sync' ? (
            status.connected ? (
              <button onClick={sync} disabled={syncing} className="px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-[#2CA01C] text-white hover:brightness-95 transition disabled:opacity-40">{syncing ? 'Syncing…' : 'Sync range'}</button>
            ) : (
              <button onClick={() => onGoIntegrations?.()} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-stone-100 text-stone-600 hover:bg-stone-200 transition">Connect in Integrations →</button>
            )
          ) : status.connected ? (
            <>
              <button onClick={toggleMap} className="px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors">Map employees</button>
              <button onClick={disconnect} className="text-[10px] font-black uppercase tracking-widest text-stone-400 hover:text-brand-red transition-colors">Disconnect</button>
            </>
          ) : (
            <button onClick={connect} className="px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-[#2CA01C] text-white hover:brightness-95 transition">Connect QuickBooks</button>
          )}
        </div>
      </div>

      {result && (
        <div className={`mt-4 rounded-2xl px-4 py-3 text-sm font-bold ${result.error ? 'bg-rose-50 text-rose-600' : 'bg-emerald-50 text-emerald-700'}`}>
          {result.error ? result.error : result.note ? `✓ ${result.note}` : (
            <>✓ Synced {result.synced} shift{result.synced === 1 ? '' : 's'} to QuickBooks{result.alreadySynced ? ` · ${result.alreadySynced} already synced` : ''}{result.unmapped ? ` · ${result.unmapped} skipped (unmapped: ${(result.unmappedNames || []).join(', ')})` : ''}{result.errorCount ? ` · ${result.errorCount} error(s)` : ''}</>
          )}
        </div>
      )}

      {mode === 'sync' && status.connected && (
        <p className="text-[11px] font-bold text-stone-400 mt-3">Pushes closed shifts in the selected range to QuickBooks as TimeActivity. Manage the connection and employee mapping in <button onClick={() => onGoIntegrations?.()} className="text-emerald-600 hover:text-emerald-700 underline">Integrations</button>.</p>
      )}

      {mode === 'manage' && status.connected && (
        <div className="mt-4 pt-4 border-t border-stone-100 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-black text-stone-800 text-sm">Nightly auto-sync</p>
            <p className="text-[11px] font-bold text-stone-400">
              {status.lastAutoSyncAt
                ? `Last run ${new Date(status.lastAutoSyncAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}${status.lastSyncResult && typeof status.lastSyncResult.synced === 'number' ? ` · ${status.lastSyncResult.synced} synced` : status.lastSyncResult?.error ? ' · error' : ''}`
                : 'Pushes the last 7 days of closed shifts to QuickBooks every night.'}
            </p>
          </div>
          <button onClick={() => setAutoSync(!status.autoSync)} aria-label="Toggle nightly auto-sync" className={`relative w-12 h-7 rounded-full transition-colors shrink-0 ${status.autoSync ? 'bg-[#2CA01C]' : 'bg-stone-200'}`}>
            <span className={`absolute top-1 left-1 w-5 h-5 bg-white rounded-full shadow transition-transform ${status.autoSync ? 'translate-x-5' : ''}`} />
          </button>
        </div>
      )}

      {mode === 'manage' && status.connected && showMap && (
        <div className="mt-4 pt-4 border-t border-stone-100">
          <div className="flex items-center justify-between gap-3 mb-3">
            <p className="text-[11px] font-bold text-stone-400">Match each team member to their QuickBooks employee. Unmapped people are skipped when syncing.</p>
            <button onClick={autoMatch} disabled={matching} className="shrink-0 px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors disabled:opacity-40">{matching ? 'Matching…' : '✨ Auto-match by email'}</button>
          </div>
          {!map ? <p className="text-sm text-stone-400 font-bold py-4 text-center">Loading…</p> : map.team.length === 0 ? (
            <p className="text-sm text-stone-400 font-bold py-4 text-center">No team members to map.</p>
          ) : (() => {
            const emailToEmp = new Map<string, string>((map.qboEmployees || []).filter((q: any) => q.email).map((q: any) => [String(q.email).toLowerCase(), q.id]));
            return (
              <div className="divide-y divide-stone-50">
                {map.team.map((t: any) => {
                  const suggestId = !t.quickbooksEmployeeId && t.email ? emailToEmp.get(String(t.email).toLowerCase()) : undefined;
                  return (
                    <div key={t.id} className="flex items-center justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="font-bold text-stone-800 text-sm truncate">{t.name}</p>
                        <p className="text-[10px] font-bold text-stone-400 truncate">{({ SUPER_ADMIN: 'Super Admin', ADMIN: 'Staff', STAFF: 'Kitchen', DRIVER: 'Driver' } as any)[t.role] || t.role}{t.email ? ` · ${t.email}` : ''}{suggestId ? <span className="text-emerald-600 uppercase tracking-wide"> · email match</span> : null}</p>
                      </div>
                      <select value={t.quickbooksEmployeeId || ''} onChange={e => setMapping(t.id, e.target.value)} className={`border rounded-xl py-2 px-3 font-bold text-sm outline-none focus:ring-2 focus:ring-emerald-200 shrink-0 max-w-[55%] ${suggestId ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-stone-50 border-stone-200 text-stone-700'}`}>
                        <option value="">{suggestId ? 'Not mapped — email match available' : 'Not mapped'}</option>
                        {(map.qboEmployees || []).map((q: any) => <option key={q.id} value={q.id}>{q.name}{q.email ? ` (${q.email})` : ''}</option>)}
                      </select>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};

// Admin-created custom invoices for a school, via Stripe Invoicing. Build line
// items, send a real hosted Stripe invoice, then reconcile (mark paid / void).
const CustomInvoices: React.FC<{ schools: { id: string; name: string }[] }> = ({ schools }) => {
  const [data, setData] = useState<any | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<any | null>(null);
  const blankForm = { schoolId: '', dueDays: '30', poNumber: '', memo: '', items: [{ description: '', quantity: '1', amount: '' }] };
  const [form, setForm] = useState<any>(blankForm);

  const authedFetch = async (url: string, init?: RequestInit) => {
    const token = await auth.currentUser?.getIdToken();
    return fetch(url, { ...init, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init?.headers || {}) } });
  };
  const load = async () => { try { const r = await authedFetch('/api/school/custom-invoice'); setData(await r.json()); } catch { setData({ configured: false }); } };
  useEffect(() => { load(); }, []);

  const total = form.items.reduce((s: number, it: any) => s + (Number(it.amount) || 0) * (Number(it.quantity) || 1), 0);
  const setItem = (i: number, patch: any) => setForm((f: any) => ({ ...f, items: f.items.map((it: any, idx: number) => idx === i ? { ...it, ...patch } : it) }));
  const addItem = () => setForm((f: any) => ({ ...f, items: [...f.items, { description: '', quantity: '1', amount: '' }] }));
  const removeItem = (i: number) => setForm((f: any) => ({ ...f, items: f.items.filter((_: any, idx: number) => idx !== i) }));

  const create = async () => {
    setResult(null);
    if (!form.schoolId) { setResult({ error: 'Pick a school.' }); return; }
    const items = form.items.filter((it: any) => it.description.trim() && Number(it.amount) > 0);
    if (items.length === 0) { setResult({ error: 'Add at least one line item with a description and amount.' }); return; }
    setBusy(true);
    try {
      const r = await authedFetch('/api/school/custom-invoice', { method: 'POST', body: JSON.stringify({ action: 'create', schoolId: form.schoolId, dueDays: Number(form.dueDays) || 30, poNumber: form.poNumber, memo: form.memo, lineItems: items.map((it: any) => ({ description: it.description, quantity: Number(it.quantity) || 1, amount: Number(it.amount) })) }) });
      const d = await r.json();
      if (r.ok && d.ok) { setResult({ ok: true, ...d }); setForm(blankForm); await load(); }
      else setResult({ error: d.error || 'Could not create the invoice.' });
    } catch { setResult({ error: 'Could not create the invoice.' }); } finally { setBusy(false); }
  };
  const act = async (id: string, action: 'pay' | 'void') => {
    if (action === 'void' && !confirm('Void this invoice in Stripe? This cannot be undone.')) return;
    if (action === 'pay' && !confirm('Mark this invoice paid (check received)? This is final in Stripe.')) return;
    try { await authedFetch('/api/school/custom-invoice', { method: 'POST', body: JSON.stringify({ action, id }) }); await load(); }
    catch { alert('Could not update the invoice.'); }
  };

  const inputCls = 'bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-emerald-200';
  const statusStyle: Record<string, string> = { open: 'bg-amber-50 text-amber-600', paid: 'bg-emerald-50 text-emerald-600', void: 'bg-stone-100 text-stone-400' };

  if (data?.configured === false) {
    return (
      <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
        <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-1">Custom invoices</h3>
        <p className="text-[11px] font-bold text-stone-400">Connect Stripe (set STRIPE_SECRET_KEY) to create and send invoices to schools.</p>
      </div>
    );
  }
  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Custom invoices</h3>
          <p className="text-[11px] font-bold text-stone-400">Bill a school for anything — hosted Stripe invoice, payable by card/ACH.</p>
        </div>
        <button onClick={() => { setResult(null); setForm(blankForm); setOpen(true); }} className="px-4 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-widest bg-stone-900 text-white hover:bg-black transition-colors shrink-0">+ New invoice</button>
      </div>

      {(data?.invoices || []).length === 0 ? (
        <p className="text-sm text-stone-400 font-bold py-6 text-center">No custom invoices yet.</p>
      ) : (
        <div className="divide-y divide-stone-50">
          {data.invoices.map((inv: any) => (
            <div key={inv.id} className="flex items-center gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="font-bold text-stone-800 text-sm truncate">{inv.schoolName} <span className="text-stone-400 font-medium">· {inv.number || 'draft'}</span></p>
                <p className="text-[11px] font-bold text-stone-400">${Number(inv.amount).toFixed(2)}{inv.dueDate ? ` · due ${new Date(inv.dueDate).toLocaleDateString()}` : ''}{inv.poNumber ? ` · PO ${inv.poNumber}` : ''}</p>
              </div>
              <span className={`px-2 py-1 rounded text-[10px] font-black uppercase tracking-wide shrink-0 ${statusStyle[inv.status] || 'bg-stone-100 text-stone-400'}`}>{inv.status}</span>
              {inv.hostedUrl && <a href={inv.hostedUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-black uppercase tracking-wide text-sky-600 hover:text-sky-700 shrink-0">Open ↗</a>}
              {inv.status === 'open' && <button onClick={() => act(inv.id, 'pay')} className="text-[11px] font-black uppercase tracking-wide text-emerald-600 hover:text-emerald-700 shrink-0">Mark paid</button>}
              {inv.status === 'open' && <button onClick={() => act(inv.id, 'void')} className="text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red shrink-0">Void</button>}
            </div>
          ))}
        </div>
      )}

      {open && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-stone-900/40 backdrop-blur-sm" onClick={() => setOpen(false)}>
          <div className="bg-white w-full max-w-lg rounded-[2rem] shadow-2xl max-h-[90vh] overflow-y-auto p-6 animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-xl font-black font-display text-stone-800">New invoice</h3>
              <button onClick={() => setOpen(false)} className="w-8 h-8 rounded-full bg-stone-100 text-stone-400 hover:bg-stone-200">✕</button>
            </div>

            {result?.ok ? (
              <div className="text-center py-6">
                <div className="text-4xl mb-2">🎉</div>
                <p className="font-black text-stone-800">Invoice {result.number} created &amp; emailed.</p>
                {result.hostedUrl && <a href={result.hostedUrl} target="_blank" rel="noopener noreferrer" className="inline-block mt-4 px-5 py-3 rounded-2xl bg-stone-900 text-white font-black uppercase text-xs tracking-widest hover:bg-black">Open invoice ↗</a>}
                <button onClick={() => { setResult(null); setOpen(false); }} className="block mx-auto mt-3 text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600">Done</button>
              </div>
            ) : (
              <div className="space-y-3">
                <select value={form.schoolId} onChange={e => setForm((f: any) => ({ ...f, schoolId: e.target.value }))} className={`w-full ${inputCls}`}>
                  <option value="">Select a school…</option>
                  {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>

                <div className="space-y-2">
                  {form.items.map((it: any, i: number) => (
                    <div key={i} className="flex gap-2 items-center">
                      <input placeholder="Description" value={it.description} onChange={e => setItem(i, { description: e.target.value })} className={`flex-1 ${inputCls}`} />
                      <input type="number" min="1" placeholder="Qty" value={it.quantity} onChange={e => setItem(i, { quantity: e.target.value })} className={`w-16 ${inputCls}`} />
                      <input type="number" min="0" step="0.01" placeholder="$ each" value={it.amount} onChange={e => setItem(i, { amount: e.target.value })} className={`w-24 ${inputCls}`} />
                      {form.items.length > 1 && <button onClick={() => removeItem(i)} className="text-stone-300 hover:text-brand-red text-lg shrink-0">✕</button>}
                    </div>
                  ))}
                  <button onClick={addItem} className="text-[11px] font-black uppercase tracking-wide text-emerald-600 hover:text-emerald-700">+ Add line</button>
                </div>

                <div className="flex justify-between items-center py-1 border-t border-stone-100 pt-3">
                  <span className="text-xs font-black uppercase tracking-widest text-stone-400">Total</span>
                  <span className="text-xl font-black font-display text-stone-800">${total.toFixed(2)}</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Due in (days)</label><input type="number" min="0" value={form.dueDays} onChange={e => setForm((f: any) => ({ ...f, dueDays: e.target.value }))} className={`w-full ${inputCls}`} /></div>
                  <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">PO number (optional)</label><input value={form.poNumber} onChange={e => setForm((f: any) => ({ ...f, poNumber: e.target.value }))} className={`w-full ${inputCls}`} /></div>
                </div>
                <textarea placeholder="Memo / note shown on the invoice (optional)" value={form.memo} onChange={e => setForm((f: any) => ({ ...f, memo: e.target.value }))} rows={2} className={`w-full ${inputCls} resize-none`} />

                {result?.error && <p className="text-rose-500 text-sm font-bold">{result.error}</p>}
                <button onClick={create} disabled={busy} className="w-full py-4 bg-brand-green text-white font-black rounded-2xl uppercase text-xs tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-50">{busy ? 'Creating…' : 'Create & send invoice'}</button>
                <p className="text-[11px] font-bold text-stone-400 text-center">Emails a real Stripe invoice to the school, payable online. You can mark it paid here when a check arrives.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// Live "who's on the clock" card for the dashboard. Polls /api/time/active and
// ticks every 30s so the running timers stay current without a reload.
const ROLE_LABEL: Record<string, string> = { SUPER_ADMIN: 'Super Admin', ADMIN: 'Staff', STAFF: 'Kitchen', DRIVER: 'Driver' };
const ROLE_DOT: Record<string, string> = { SUPER_ADMIN: 'bg-violet-500', ADMIN: 'bg-emerald-500', STAFF: 'bg-orange-500', DRIVER: 'bg-sky-500' };
const OnTheClockCard: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
  const [active, setActive] = useState<{ userId: string; name: string; role: string; clockInAt: string }[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [, setTick] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try { const token = await auth.currentUser?.getIdToken(); const r = await fetch('/api/time/active', { headers: token ? { Authorization: `Bearer ${token}` } : {} }); const d = await r.json(); if (!cancelled) setActive(Array.isArray(d?.active) ? d.active : []); }
      catch { /* ignore */ } finally { if (!cancelled) setLoaded(true); }
    };
    load();
    const poll = setInterval(load, 60000);
    const tick = setInterval(() => setTick(t => t + 1), 30000);
    return () => { cancelled = true; clearInterval(poll); clearInterval(tick); };
  }, []);
  const fmtDur = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000)); return `${Math.floor(m / 60)}h ${m % 60}m`; };
  const fmtT = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return (
    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm flex flex-col">
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide flex items-center gap-2">
          <span className="relative flex h-2.5 w-2.5">{active.length > 0 && <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-60" />}<span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${active.length > 0 ? 'bg-emerald-500' : 'bg-stone-300'}`} /></span>
          On the clock <span className="text-stone-400 normal-case font-bold tracking-normal">· {active.length}</span>
        </h3>
        <button onClick={onOpen} className="text-[10px] font-black uppercase tracking-widest text-stone-400 hover:text-stone-600 transition-colors">Timesheets →</button>
      </div>
      {!loaded ? (
        <p className="text-sm text-stone-400 font-bold py-6 text-center">Loading…</p>
      ) : active.length === 0 ? (
        <p className="text-sm text-stone-400 font-bold py-6 text-center">No one is clocked in right now.</p>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2 overflow-y-auto custom-scrollbar -mr-2 pr-2" style={{ maxHeight: 320 }}>
          {active.map(a => (
            <div key={a.userId} className="flex items-center gap-3 bg-stone-50 rounded-2xl px-4 py-2.5">
              <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${ROLE_DOT[a.role] || 'bg-stone-400'}`} />
              <div className="min-w-0 flex-1">
                <p className="font-black text-stone-800 text-sm truncate">{a.name}</p>
                <p className="text-[11px] font-bold text-stone-400">{ROLE_LABEL[a.role] || a.role || 'Staff'} · since {fmtT(a.clockInAt)}</p>
              </div>
              <span className="font-black text-emerald-600 text-sm tabular-nums shrink-0">{fmtDur(a.clockInAt)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

// Compact per-row actions menu (kebab → portal popover) so the Customers table
// isn't a wall of buttons. Rendered to <body> so it never clips inside the table.
type RowAction = { label: string; onClick: () => void; danger?: boolean; divider?: boolean; icon?: React.ReactNode };
// Small outline icon for a row-action menu item.
const riIcon = (d: string) => (
  <svg className="w-3.5 h-3.5 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
    <path strokeLinecap="round" strokeLinejoin="round" d={d} />
  </svg>
);
const RA_ICON = {
  accessCode: 'M15 7a2 2 0 012 2m4-2a6 6 0 01-7.743 5.743L11 14H9v2H7v2H4a1 1 0 01-1-1v-2.586a1 1 0 01.293-.707l5.964-5.964A6 6 0 1121 9z',
  standard: 'M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z',
  team: 'M17 20h5v-2a4 4 0 00-3-3.87M9 20H4v-2a4 4 0 013-3.87m6-1.13a4 4 0 10-6 0M21 13a4 4 0 00-3-3.87',
  orders: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4',
  membership: 'M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z',
  credit: 'M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z',
  view: 'M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z',
  role: 'M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm6 0h-3v-1a6 6 0 00-3-5.197',
  archive: 'M5 8h14M5 8a2 2 0 110-4h14a2 2 0 110 4M5 8v10a2 2 0 002 2h10a2 2 0 002-2V8m-9 4h4',
  email: 'M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z',
  billing: 'M3 21h18M5 21V10m4 11V10m6 11V10m4 11V10M3 10l9-6 9 6M3 10h18',
  trash: 'M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16',
};
const RowActionsMenu: React.FC<{ items: RowAction[] }> = ({ items }) => {
  const [open, setOpen] = React.useState(false);
  const btnRef = React.useRef<HTMLButtonElement>(null);
  const [pos, setPos] = React.useState<{ top: number; left: number }>({ top: 0, left: 0 });
  const reposition = React.useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    // Open below the button, but FLIP upward when the menu would spill past the
    // bottom of the viewport (e.g. the last row of a table) so it's never cut off.
    const estH = Math.min(items.length * 38 + 14, window.innerHeight - 16);
    const below = r.bottom + 6;
    const top = below + estH > window.innerHeight - 8 ? Math.max(8, r.top - 6 - estH) : below;
    setPos({ top, left: Math.max(8, r.right - 208) });
  }, [items.length]);
  const toggle = () => {
    if (!open) reposition();
    setOpen(o => !o);
  };
  // While open, keep the menu glued to the three-dots button as the page or table
  // scrolls/resizes — otherwise the fixed-position menu drifts away from its trigger.
  React.useEffect(() => {
    if (!open) return;
    const onMove = () => reposition();
    window.addEventListener('scroll', onMove, true); // capture: catches scroll in any container
    window.addEventListener('resize', onMove);
    return () => {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
    };
  }, [open, reposition]);
  return (
    <>
      <button ref={btnRef} onClick={toggle} title="Actions" className="w-9 h-9 inline-flex items-center justify-center bg-white border border-stone-200 rounded-xl text-stone-500 hover:bg-stone-50 hover:border-stone-300 transition-colors">
        <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2" /><circle cx="12" cy="12" r="2" /><circle cx="19" cy="12" r="2" /></svg>
      </button>
      {open && createPortal(
        <>
          <div className="fixed inset-0 z-[200]" onClick={() => setOpen(false)} />
          <div className="fixed z-[201] w-52 bg-white rounded-2xl shadow-xl border border-stone-100 p-1.5 animate-in fade-in zoom-in-95 origin-top-right" style={{ top: pos.top, left: pos.left, maxHeight: 'calc(100vh - 16px)', overflowY: 'auto' }}>
            {items.map((it, i) => (
              <React.Fragment key={i}>
                {it.divider && <div className="my-1 border-t border-stone-100" />}
                <button onClick={() => { setOpen(false); it.onClick(); }} className={`w-full text-left px-3 py-2 rounded-xl text-xs font-bold transition-colors flex items-center gap-2.5 ${it.danger ? 'text-brand-red hover:bg-rose-50' : 'text-stone-600 hover:bg-stone-50'}`}>{it.icon && <span className={it.danger ? 'text-brand-red' : 'text-stone-400'}>{it.icon}</span>}{it.label}</button>
              </React.Fragment>
            ))}
          </div>
        </>, document.body)}
    </>
  );
};

// One row in the per-dish "who voted" table.
type DishVoter = { name: string; category: 'Parent' | 'School'; email: string; phone: string; rating: MealRating; date: string };

// One row in the Orders report table (a flattened, label-ready order).
type OrderRow = {
    id: string; date: string; studentName: string; grade: string; schoolName: string;
    entree: string; sides: string; drink: string; portion: string; allergies: string;
    notes: string; parentName: string; parentEmail: string; parentPhone: string;
    status: string; totalPrice: number; treat?: string;
    labelQueuedAt?: string; labelJobId?: string;
};
type OrderSortKey = 'date' | 'student' | 'school' | 'entree' | 'portion' | 'status';

interface AdminPanelProps {
  currentUser?: User;
  orders: OrderDetail[];
  // Ask the app to widen the live orders window when a report needs older data.
  onNeedOrdersSince?: (dateStr: string) => void;
  bulkOrders: BulkOrder[];
  menuItems: MenuItem[];
  menuSchedule: Record<string, string[]>;
  holidays: Record<string, string>;
  onSetHoliday: (date: string, label: string | null) => void;
  onUpdateMenuItem: (item: MenuItem) => void;
  onAddMenuItem: (item: MenuItem) => void;
  onDeleteMenuItem: (id: string) => void;
  onUpdateSchedule: (date: string, items: string[]) => void;
  activeTab: AdminTab;
  onImpersonate: (userId: string) => void;
  onSetActiveTab?: (tab: AdminTab) => void;
  coupons?: Coupon[];
  announcements?: Announcement[];
  onSaveCoupon?: (coupon: Coupon) => void;
  onDeleteCoupon?: (id: string) => void;
  onSaveAnnouncement?: (a: Announcement) => void;
  onDeleteAnnouncement?: (id: string) => void;
}

const ITEMS_PER_PAGE = 13;

const DIETARY_TAGS = ['VEGETARIAN', 'VEGAN', 'GLUTEN FREE', 'DAIRY FREE', 'NUT FREE', 'HALAL', 'KOSHER'];

interface Transaction {
    id: string;
    date: string;
    type: 'CREDIT' | 'REFUND' | 'ADJUSTMENT';
    amount: number;
    userId: string;
    userRole?: string;
    userName?: string;
    description: string;
    performedBy?: string;
}

// Per-role badge colors + friendly labels, used wherever a role is shown.
const ROLE_STYLE: Record<string, { cls: string; label: string }> = {
  SUPER_ADMIN: { cls: 'bg-purple-100 text-purple-700', label: 'Super Admin' },
  ADMIN: { cls: 'bg-violet-100 text-violet-700', label: 'Staff' },
  STAFF: { cls: 'bg-teal-100 text-teal-700', label: 'Kitchen' },
  DRIVER: { cls: 'bg-sky-100 text-sky-700', label: 'Driver' },
  SCHOOL_ADMIN: { cls: 'bg-indigo-100 text-indigo-700', label: 'School' },
  PARENT: { cls: 'bg-orange-100 text-orange-700', label: 'Parent' },
};
const roleStyle = (r?: string) => ROLE_STYLE[r || ''] || { cls: 'bg-stone-100 text-stone-600', label: r || 'User' };

export const AdminPanel: React.FC<AdminPanelProps> = ({
  currentUser,
  orders,
  onNeedOrdersSince,
  bulkOrders,
  menuItems,
  menuSchedule,
  holidays,
  onSetHoliday,
  onUpdateMenuItem,
  onAddMenuItem,
  onDeleteMenuItem,
  onUpdateSchedule,
  activeTab,
  onImpersonate,
  onSetActiveTab,
  coupons = [],
  announcements = [],
  onSaveCoupon,
  onDeleteCoupon,
  onSaveAnnouncement,
  onDeleteAnnouncement
}) => {
  const [menuViewMode, setMenuViewMode] = useState<'planner' | 'builder' | 'database'>('planner');

  const [showTemplateLibrary, setShowTemplateLibrary] = useState(false);
  const [libraryViewMode, setLibraryViewMode] = useState<'grid' | 'list'>('grid');
  const [showImportModal, setShowImportModal] = useState(false);
  const [showPdfImport, setShowPdfImport] = useState(false);
  const [showCalendarImport, setShowCalendarImport] = useState(false);
  const [showPhotoUpload, setShowPhotoUpload] = useState(false);
  const [showImportChooser, setShowImportChooser] = useState(false); // the Robust Menu Uploader front door
  const [pdfInitialFile, setPdfInitialFile] = useState<File | null>(null);
  const [photoInitialFiles, setPhotoInitialFiles] = useState<File[] | null>(null);
  const [chooserImages, setChooserImages] = useState<File[]>([]); // images awaiting "menu vs dish photos" choice
  const [showMediaLibrary, setShowMediaLibrary] = useState(false);
  const [cropTarget, setCropTarget] = useState<{ src: string; apply: (url: string) => void } | null>(null);
  // Route a dropped/selected file to the right flow: CSV → mapping wizard, PDF → AI reader,
  // images → ask whether they're a menu to read or dish photos to attach.
  const routeUpload = async (files: FileList | File[]) => {
      const arr = Array.from(files || []);
      if (!arr.length) return;
      const csv = arr.find(f => f.type === 'text/csv' || f.type === 'application/vnd.ms-excel' || /\.csv$/i.test(f.name));
      if (csv) { try { const text = await csv.text(); setChooserImages([]); setShowImportChooser(false); parseAndAdvance(text); setShowImportModal(true); } catch { alert('Could not read that CSV.'); } return; }
      const pdf = arr.find(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
      if (pdf) { setChooserImages([]); setShowImportChooser(false); setPdfInitialFile(pdf); setShowPdfImport(true); return; }
      const imgs = arr.filter(f => f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic)$/i.test(f.name));
      if (imgs.length) { setChooserImages(imgs); return; } // ask: menu vs dish photos
      alert('Unsupported file — upload a CSV, a PDF, or images.');
  };
  const imagesAsMenu = () => { const f = chooserImages[0]; setShowImportChooser(false); setChooserImages([]); setPdfInitialFile(f); setShowPdfImport(true); };
  const imagesAsPhotos = () => { const fs = chooserImages; setShowImportChooser(false); setChooserImages([]); setPhotoInitialFiles(fs); setShowPhotoUpload(true); };
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [showRenameModal, setShowRenameModal] = useState(false);
  const [editingTemplateId, setEditingTemplateId] = useState<string | null>(null);
  
  const [currentPlannerMonth, setCurrentPlannerMonth] = useState(new Date());
  const [menuContext, setMenuContext] = useState('GLOBAL');
  const [isSyncing, setIsSyncing] = useState(false);
  const [isPublished, setIsPublished] = useState(false); // New State for published checkmark
  const [selectedDay, setSelectedDay] = useState<Date | null>(null);
  // Date key (YYYY-MM-DD) of the calendar day currently under a drag, for the drop highlight.
  const [dragOverDay, setDragOverDay] = useState<string | null>(null);
  const [plannerSearch, setPlannerSearch] = useState('');
  const [libraryCategory, setLibraryCategory] = useState<'entree' | 'side' | 'drink' | 'family_tray'>('entree');
  const [libraryPage, setLibraryPage] = useState(0);
  // Quick filter in the Item Library search: show only emergency or family-tray items.
  const [libraryFilter, setLibraryFilter] = useState<'none' | 'emergency' | 'family_tray'>('none');
  const [showLibraryFilter, setShowLibraryFilter] = useState(false);

  // New State for Edit/Import/Delete
  const [showItemModal, setShowItemModal] = useState(false);
  const [wizardStep, setWizardStep] = useState(1); // 1 = Details, 2 = Pricing
  const stepAdvancedAtRef = useRef(0); // guards against an accidental save right after advancing a step
  const [templateName, setTemplateName] = useState('');
  const [templates, setTemplates] = useState<MenuTemplate[]>([]);
  
  // Database Search & Filter State
  const [databaseSearch, setDatabaseSearch] = useState('');
  const [databaseCategory, setDatabaseCategory] = useState<'ALL' | 'entree' | 'side' | 'drink' | 'snack' | 'condiment' | 'family_tray' | 'emergency'>('ALL');
  // Bulk selection (item database + customers) for multi-row actions like delete.
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);

  // Customers Tab State
  const [users, setUsers] = useState<User[]>([]);
  // Backfill/maintain the public school_directory from staff side: whenever the user list
  // loads, upsert each school's directory entry (idempotent, once per id per session) so
  // every school is findable at signup even before that admin logs in.
  const dirSyncedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    users.forEach(u => {
      if (u.role !== Role.SCHOOL_ADMIN || !u.schoolName || dirSyncedRef.current.has(u.id)) return;
      dirSyncedRef.current.add(u.id);
      ensureSchoolDirectory({ id: u.id, schoolName: u.schoolName, schoolCode: u.schoolCode, dietaryCertifications: u.dietaryCertifications, schoolYearStart: u.schoolYearStart, schoolYearEnd: u.schoolYearEnd });
    });
  }, [users]);
  const [userSearch, setUserSearch] = useState('');
  const [filterRole, setFilterRole] = useState<'ALL' | Role>('ALL');
  
  // Credit Modal State
  const [showCreditModal, setShowCreditModal] = useState(false);
  const [selectedUserForCredit, setSelectedUserForCredit] = useState<User | null>(null);
  const [creditAdjustmentAmount, setCreditAdjustmentAmount] = useState('');

  // Reports State
  const [reportStartDate, setReportStartDate] = useState(new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString().split('T')[0]);
  const [reportEndDate, setReportEndDate] = useState(new Date().toISOString().split('T')[0]);
  const [reportView, setReportView] = useState<'feedback' | 'production' | 'orders' | 'support' | 'fund' | 'labels' | 'finance' | 'drivers' | 'timesheets' | 'contracts'>('orders');
  const [driverDate, setDriverDate] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [tsFrom, setTsFrom] = useState<string>(() => { const d = new Date(); d.setDate(d.getDate() - 13); return d.toLocaleDateString('en-CA'); });
  const [tsTo, setTsTo] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [tsData, setTsData] = useState<{ employees: any[]; entries: any[] }>({ employees: [], entries: [] });
  const [driverRuns, setDriverRuns] = useState<any[]>([]);
  const [driverExpenses, setDriverExpenses] = useState<any[]>([]);
  const [routeAssign, setRouteAssign] = useState<{ schools: any[]; allSchools: any[]; drivers: any[]; assignments: Record<string, string>; standing: Record<string, string>; dayOverrides: Record<string, string> }>({ schools: [], allSchools: [], drivers: [], assignments: {}, standing: {}, dayOverrides: {} });
  const [assignTab, setAssignTab] = useState<'today' | 'standing'>('today');
  const [costFrom, setCostFrom] = useState<string>(() => { const d = new Date(); d.setDate(d.getDate() - 29); return d.toLocaleDateString('en-CA'); });
  const [costTo, setCostTo] = useState<string>(() => new Date().toLocaleDateString('en-CA'));
  const [costData, setCostData] = useState<any | null>(null);
  const [costLoading, setCostLoading] = useState(false);
  // Leads board (school demand + sales inquiries).
  const [leadsData, setLeadsData] = useState<{ demand: any[]; inquiries: any[] } | null>(null);
  const [leadsLoading, setLeadsLoading] = useState(false);
  const [expandedLead, setExpandedLead] = useState<string | null>(null); // demand row expanded to show parents
  useEffect(() => {
      if (activeTab !== 'leads') return;
      let cancelled = false;
      setLeadsLoading(true);
      (async () => { try { const t = await auth.currentUser?.getIdToken(); const r = await fetch('/api/leads', { headers: t ? { Authorization: `Bearer ${t}` } : {} }); const d = await r.json(); if (!cancelled && d?.ok) setLeadsData({ demand: d.demand || [], inquiries: d.inquiries || [] }); } catch { /* leave */ } finally { if (!cancelled) setLeadsLoading(false); } })();
      return () => { cancelled = true; };
  }, [activeTab]);
  const setLeadStatus = async (key: string, status: string) => {
      setLeadsData(prev => prev ? { demand: prev.demand.map(g => g.key === key ? { ...g, status } : g), inquiries: prev.inquiries.map(i => i.key === key ? { ...i, status } : i) } : prev);
      try { const t = await auth.currentUser?.getIdToken(); await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ key, status }) }); } catch { /* best-effort */ }
  };
  const deleteLead = async (key: string, label?: string) => {
      if (!window.confirm(`Delete this lead${label ? ` (${label})` : ''}? This can't be undone.`)) return;
      setLeadsData(prev => prev ? { demand: prev.demand.filter(g => g.key !== key), inquiries: prev.inquiries.filter(i => i.key !== key) } : prev);
      try { const t = await auth.currentUser?.getIdToken(); await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ delete: key }) }); } catch { /* best-effort */ }
  };
  const [integStatus, setIntegStatus] = useState<any | null>(null);
  const [integDetail, setIntegDetail] = useState<string | null>(null); // which integration is open (grid → detail)
  const [commsCfg, setCommsCfg] = useState<{ emailEnabled: boolean; notificationsEnabled: boolean; updatedByName?: string | null; updatedAt?: string | null } | null>(null);
  const [commsSaving, setCommsSaving] = useState<null | 'emailEnabled' | 'notificationsEnabled'>(null);
  const [aiCfgStatus, setAiCfgStatus] = useState<any | null>(null); // masked AI provider config for Integrations → AI
  useEffect(() => {
      if (activeTab !== 'integrations') return;
      let cancelled = false;
      (async () => { try { const token = await auth.currentUser?.getIdToken(); const r = await fetch('/api/integrations/status', { headers: token ? { Authorization: `Bearer ${token}` } : {} }); const d = await r.json(); if (!cancelled) setIntegStatus(d); } catch { if (!cancelled) setIntegStatus(null); } })();
      (async () => { try { const token = await auth.currentUser?.getIdToken(); const r = await fetch('/api/ai/config', { headers: token ? { Authorization: `Bearer ${token}` } : {} }); const d = await r.json(); if (!cancelled && d?.ok) setAiCfgStatus(d); } catch { /* leave null */ } })();
      (async () => { try { const token = await auth.currentUser?.getIdToken(); const r = await fetch('/api/comms/config', { headers: token ? { Authorization: `Bearer ${token}` } : {} }); const d = await r.json(); if (!cancelled && d?.ok) setCommsCfg(d); } catch { /* leave null */ } })();
      (async () => { try { const token = await auth.currentUser?.getIdToken(); const r = await fetch('/api/webhooks', { headers: token ? { Authorization: `Bearer ${token}` } : {} }); const d = await r.json(); if (!cancelled && d?.ok) { setWebhooks(d.webhooks || []); setWebhookEvents(d.events || []); } } catch { /* leave */ } })();
      return () => { cancelled = true; };
  }, [activeTab]);
  const toggleComms = async (key: 'emailEnabled' | 'notificationsEnabled', next: boolean) => {
      setCommsSaving(key);
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch('/api/comms/config', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ [key]: next }) });
          const d = await r.json();
          if (d?.ok) setCommsCfg(d);
      } catch { /* keep previous state on failure */ }
      setCommsSaving(null);
  };
  // Outbound webhooks (Integrations → Webhooks).
  type Webhook = { id: string; url: string; label?: string | null; events: string[]; active: boolean; secret?: string | null; lastStatus?: any; lastEvent?: string | null; lastDeliveryAt?: string | null; failureCount?: number; autoDisabledAt?: string | null; autoDisabledReason?: string | null; createdByName?: string | null };
  const [webhooks, setWebhooks] = useState<Webhook[]>([]);
  const [webhookEvents, setWebhookEvents] = useState<string[]>([]);
  const [newWebhookUrl, setNewWebhookUrl] = useState('');
  const [newWebhookLabel, setNewWebhookLabel] = useState('');
  const [webhookBusy, setWebhookBusy] = useState<string | null>(null); // 'create' | id | 'test:<id>'
  const [webhookMsg, setWebhookMsg] = useState<string | null>(null);
  const [revealedSecrets, setRevealedSecrets] = useState<Record<string, boolean>>({});
  const webhookFetch = async (method: string, payload?: any) => {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch(`/api/webhooks${method === 'DELETE' && payload?.id ? `?id=${encodeURIComponent(payload.id)}` : ''}`, {
          method,
          headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
          ...(payload && method !== 'DELETE' ? { body: JSON.stringify(payload) } : {}),
      });
      return r.json();
  };
  const createWebhook = async () => {
      if (!/^https?:\/\/.+/i.test(newWebhookUrl.trim())) { setWebhookMsg('Enter a valid https:// URL.'); return; }
      setWebhookBusy('create'); setWebhookMsg(null);
      try {
          const d = await webhookFetch('POST', { url: newWebhookUrl.trim(), label: newWebhookLabel.trim() || undefined });
          if (d?.ok && d.webhook) { setWebhooks(w => [d.webhook, ...w]); setNewWebhookUrl(''); setNewWebhookLabel(''); setRevealedSecrets(s => ({ ...s, [d.webhook.id]: true })); }
          else setWebhookMsg(d?.error || 'Could not create webhook.');
      } catch { setWebhookMsg('Could not create webhook.'); }
      setWebhookBusy(null);
  };
  const updateWebhook = async (id: string, patch: any) => {
      setWebhookBusy(id);
      try { const d = await webhookFetch('PATCH', { id, ...patch }); if (d?.ok && d.webhook) setWebhooks(w => w.map(x => x.id === id ? d.webhook : x)); } catch { /* noop */ }
      setWebhookBusy(null);
  };
  const testWebhook = async (id: string) => {
      setWebhookBusy(`test:${id}`); setWebhookMsg(null);
      try { const d = await webhookFetch('POST', { id, test: true }); if (d?.ok && d.webhook) { setWebhooks(w => w.map(x => x.id === id ? d.webhook : x)); setWebhookMsg(`Test sent — endpoint replied ${d.webhook.lastStatus}.`); } else setWebhookMsg(d?.error || 'Test failed.'); } catch { setWebhookMsg('Test failed.'); }
      setWebhookBusy(null);
  };
  const deleteWebhook = async (id: string) => {
      if (!confirm('Delete this webhook? Deliveries to it will stop.')) return;
      setWebhookBusy(id);
      try { const d = await webhookFetch('DELETE', { id }); if (d?.ok) setWebhooks(w => w.filter(x => x.id !== id)); } catch { /* noop */ }
      setWebhookBusy(null);
  };
  const rotateWebhook = async (id: string) => {
      if (!confirm('Rotate this signing secret? The current secret stops working immediately — update it wherever you verify deliveries.')) return;
      setWebhookBusy(id);
      try { const d = await webhookFetch('POST', { id, rotate: true }); if (d?.ok && d.webhook) { setWebhooks(w => w.map(x => x.id === id ? d.webhook : x)); setRevealedSecrets(s => ({ ...s, [id]: true })); setWebhookMsg('Signing secret rotated.'); } } catch { /* noop */ }
      setWebhookBusy(null);
  };
  const [editingEventsId, setEditingEventsId] = useState<string | null>(null);
  const toggleWebhookEvent = (w: Webhook, ev: string) => {
      const all = !w.events || w.events.length === 0;          // empty list = all events
      const base = all ? [...webhookEvents] : [...w.events];
      const has = base.includes(ev);
      const next = has ? base.filter(e => e !== ev) : [...base, ev];
      // If they end up with everything selected, store [] (= all, incl. future events).
      updateWebhook(w.id, { events: next.length >= webhookEvents.length ? [] : next });
  };
  const [finTab, setFinTab] = useState<'overview' | 'receivables' | 'invoicing' | 'payouts'>('overview'); // Finance sub-tab
  const [finChart, setFinChart] = useState<'table' | 'bar' | 'line' | 'pie'>('table'); // Activity view mode
  // Finance filter bar (date range + school + status + search).
  const [finFrom, setFinFrom] = useState(() => { const d = new Date(); d.setDate(1); return d.toISOString().slice(0, 10); });
  const [finTo, setFinTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [finSchool, setFinSchool] = useState<string>('all');
  const [finStatus, setFinStatus] = useState<'all' | 'collected' | 'owed' | 'refunded'>('all');
  const [finSearch, setFinSearch] = useState('');
  // The shared reportView is split across three tabs: Kitchen (orders/production/
  // labels), Administration (finance/drivers/timesheets), Reports (support/feedback/
  // fund). Keep it pointed at a view that belongs to the current tab.
  useEffect(() => {
      const kitchenViews = ['orders', 'production', 'labels'];
      const adminViews = ['finance', 'contracts', 'drivers', 'timesheets'];
      const reportsViews = ['support', 'feedback', 'fund'];
      if (activeTab === 'kitchen' && !kitchenViews.includes(reportView)) setReportView('orders');
      if (activeTab === 'admin' && !adminViews.includes(reportView)) setReportView('finance');
      if (activeTab === 'reports' && !reportsViews.includes(reportView)) setReportView('support');
  }, [activeTab]); // eslint-disable-line react-hooks/exhaustive-deps
  const [myShifts, setMyShifts] = useState<any[]>([]);
  const [myClock, setMyClock] = useState<{ open: any; todayMins: number } | null>(null);
  useEffect(() => {
      if (activeTab !== 'mytime') return;
      let cancelled = false;
      const load = async () => {
          try { const token = await auth.currentUser?.getIdToken(); const r = await fetch('/api/time/clock', { headers: token ? { Authorization: `Bearer ${token}` } : {} }); const d = await r.json(); if (!cancelled) { setMyShifts(Array.isArray(d?.recent) ? d.recent : []); setMyClock({ open: d?.open || null, todayMins: Number(d?.todayMins) || 0 }); } }
          catch { if (!cancelled) { setMyShifts([]); setMyClock(null); } }
      };
      load();
      // Refresh while the tab is open so a kiosk clock-in/out reflects here.
      const id = setInterval(load, 60000);
      return () => { cancelled = true; clearInterval(id); };
  }, [activeTab]);
  const [teamSchoolId, setTeamSchoolId] = useState<string | null>(null); // school whose team is being managed
  // Lunch Fund ("pay it forward") — totals + the grant tool.
  const [lunchFund, setLunchFund] = useState<LunchFund>({ totalRaised: 0, totalGranted: 0, grantsCount: 0 });
  const [fundRecipient, setFundRecipient] = useState<User | null>(null);
  const [fundRecipientSearch, setFundRecipientSearch] = useState('');
  const [fundAmount, setFundAmount] = useState('');
  const [fundBusy, setFundBusy] = useState(false);
  const [fundMsg, setFundMsg] = useState<string | null>(null);
  useEffect(() => subscribeLunchFund(setLunchFund), []);
  const doFundGrant = async () => {
      if (!fundRecipient || fundBusy) return;
      const amt = parseFloat(fundAmount);
      if (!amt || amt <= 0) { setFundMsg('Enter an amount greater than $0.'); return; }
      setFundBusy(true); setFundMsg(null);
      const res = await grantFromFund(fundRecipient.id, amt);
      setFundBusy(false);
      if (res.ok) {
          setFundMsg(`✓ Granted $${amt.toFixed(2)} to ${fundRecipient.name || 'the family'}.`);
          setFundRecipient(null); setFundRecipientSearch(''); setFundAmount('');
      } else {
          setFundMsg(res.error || 'Could not complete the grant.');
      }
  };
  const [supportStats, setSupportStats] = useState<any>(null);
  const [supportStatsLoading, setSupportStatsLoading] = useState(false);
  const [helpArticles, setHelpArticles] = useState<HelpArticle[]>([]);
  // School service agreement editor (admin sets variable terms / views the signed copy).
  const [agreementSchool, setAgreementSchool] = useState<User | null>(null);
  const [agreementData, setAgreementData] = useState<SchoolAgreement | null>(null);
  const [agreementHistory, setAgreementHistory] = useState<SchoolAgreement[]>([]);
  const [agreementTerms, setAgreementTerms] = useState<SchoolAgreementTerms>(DEFAULT_AGREEMENT_TERMS);
  const [agreementBusy, setAgreementBusy] = useState(false);
  // Contracts / renewals list (Accounting → Contracts).
  const [contractsList, setContractsList] = useState<any[] | null>(null);
  const loadContracts = useCallback(async () => {
    setContractsList(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/school/agreement?all=1', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      const d = await r.json();
      setContractsList(d?.items || []);
    } catch { setContractsList([]); }
  }, []);
  useEffect(() => { if (activeTab === 'admin' && reportView === 'contracts') loadContracts(); }, [activeTab, reportView, loadContracts]);
  // Customer 360 drawer — click a customer's name to see their info in one place.
  const [customerDrawer, setCustomerDrawer] = useState<User | null>(null);
  const [drawerTab, setDrawerTab] = useState<'overview' | 'orders' | 'contracts' | 'invoices'>('overview');
  const [drawerAgreement, setDrawerAgreement] = useState<any | null>(null);
  const openCustomer = async (u: User) => {
    setCustomerDrawer(u); setDrawerTab('overview'); setDrawerAgreement(null);
    if (u.role === Role.SCHOOL_ADMIN) {
      try { const t = await auth.currentUser?.getIdToken(); const r = await fetch(`/api/school/agreement?schoolId=${encodeURIComponent(u.id)}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} }); const d = await r.json(); setDrawerAgreement(d?.agreement || null); } catch { /* ignore */ }
    }
  };
  const openAgreementAdmin = async (u: User) => {
      setAgreementSchool(u);
      setAgreementData(null);
      setAgreementHistory([]);
      setAgreementTerms(DEFAULT_AGREEMENT_TERMS);
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch(`/api/school/agreement?schoolId=${encodeURIComponent(u.id)}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          const d = await r.json();
          if (Array.isArray(d?.history)) setAgreementHistory(d.history);
          if (d?.agreement) { setAgreementData(d.agreement); setAgreementTerms({ ...DEFAULT_AGREEMENT_TERMS, ...d.agreement.terms }); }
      } catch { /* ignore */ }
  };
  const uploadSchoolLogo = async (file: File) => {
      if (!agreementSchool || !file) return;
      setAgreementBusy(true);
      try {
          const ext = (file.name.split('.').pop() || 'png').toLowerCase();
          const r = storageRef(storage, `agreement_logos/${agreementSchool.id}.${ext}`);
          await uploadBytes(r, file, { contentType: file.type });
          const url = await getDownloadURL(r);
          setAgreementTerms(t => ({ ...t, schoolLogoUrl: url }));
      } catch (e) { console.error('logo upload failed', e); alert('Could not upload the logo. You can paste a hosted image URL instead.'); }
      finally { setAgreementBusy(false); }
  };
  const saveAgreementTerms = async () => {
      if (!agreementSchool) return;
      if (agreementData?.status === 'signed' && !confirm('This agreement is already signed. Changing the terms will void the signature and require the school to re-sign. Continue?')) return;
      setAgreementBusy(true);
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch('/api/school/agreement', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ action: 'set-terms', schoolId: agreementSchool.id, terms: agreementTerms }) });
          const d = await r.json().catch(() => ({}));
          if (r.ok && d.ok) { alert('Agreement sent to the school for signature.'); setAgreementSchool(null); }
          else alert(d.error || 'Could not save the agreement.');
      } catch { alert('Could not save the agreement.'); }
      finally { setAgreementBusy(false); }
  };
  // Per-dish feedback drill-down (full page): which dish's voter table is open, how it's
  // sorted, and the search / rating filters applied to it.
  const [selectedDish, setSelectedDish] = useState<{ id: string; name: string; image?: string } | null>(null);
  const [dishSort, setDishSort] = useState<{ key: 'name' | 'category' | 'email' | 'phone' | 'rating' | 'date'; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'desc' });
  const [dishVoterSearch, setDishVoterSearch] = useState('');
  const [dishRatingFilter, setDishRatingFilter] = useState<'all' | MealRating>('all');

  const openDishVoters = (item: { id: string; name: string; image?: string }) => {
      setDishSort({ key: 'date', dir: 'desc' });
      setDishVoterSearch('');
      setDishRatingFilter('all');
      setSelectedDish(item);
  };
  const [transactions, setTransactions] = useState<Transaction[]>([]);

  // --- ORDERS REPORT (Plan-B label printing / big order database) ---
  const [orderStart, setOrderStart] = useState<string>(() => formatDateKey(new Date()));
  const [orderEnd, setOrderEnd] = useState<string>(() => formatDateKey(new Date()));
  // When a report's date range reaches before the live window, ask the app to load
  // those older orders (it only ever widens — already-loaded data stays).
  useEffect(() => {
      const earliest = [reportStartDate, orderStart].filter(Boolean).sort()[0];
      if (earliest) onNeedOrdersSince?.(earliest);
  }, [reportStartDate, orderStart, onNeedOrdersSince]);
  const [orderSchoolFilter, setOrderSchoolFilter] = useState<string>('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState<'active' | 'confirmed' | 'pending' | 'delivered' | 'cancelled' | 'all'>('confirmed');
  const [orderSearch, setOrderSearch] = useState('');
  const [orderSort, setOrderSort] = useState<{ key: OrderSortKey; dir: 'asc' | 'desc' }>({ key: 'date', dir: 'asc' });
  // Customers > view-orders modal: which month accordions are open.
  const [expandedOrderMonths, setExpandedOrderMonths] = useState<Set<string>>(new Set());

  // --- MARKETING TAB STATE ---
  const [marketingView, setMarketingView] = useState<'coupons' | 'announcements' | 'campaigns' | 'email' | 'help' | 'rewards'>('coupons');
  // Email blast composer (real email to a customer audience — announcements/operational).
  const [emailBlast, setEmailBlast] = useState<{ subject: string; body: string; audience: MarketingAudience; schoolIds: string[] }>({ subject: '', body: '', audience: 'all', schoolIds: [] });
  // Manual recipients — typed into the To/Cc fields, or added via a mail icon on a
  // customer/lead row. When any exist, these become the exact recipients (To each get
  // their own personalized email; Cc get one shared copy) and the audience is bypassed.
  const [manualTo, setManualTo] = useState<{ email: string; name?: string }[]>([]);
  const [manualCc, setManualCc] = useState<{ email: string; name?: string }[]>([]);
  const [toInput, setToInput] = useState('');
  const [ccInput, setCcInput] = useState('');
  const [showCc, setShowCc] = useState(false);
  const hasManualRecipients = manualTo.length > 0 || manualCc.length > 0;
  const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(e || '').trim());
  // Accept either "name@x.com" or "Jane Doe <name@x.com>".
  const parseRecipient = (raw: string): { email: string; name?: string } | null => {
    const s = String(raw || '').trim().replace(/[,;]+$/, '').trim();
    if (!s) return null;
    const m = s.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
    const email = (m ? m[2] : s).trim();
    const name = m ? m[1].replace(/^"|"$/g, '').trim() : '';
    if (!isValidEmail(email)) return null;
    return { email, name: name || undefined };
  };
  const addRecipient = (which: 'to' | 'cc', raw: string): boolean => {
    const r = parseRecipient(raw);
    if (!r) return false;
    const setter = which === 'to' ? setManualTo : setManualCc;
    setter(prev => prev.some(p => p.email.toLowerCase() === r.email.toLowerCase()) ? prev : [...prev, r]);
    return true;
  };
  const removeRecipient = (which: 'to' | 'cc', email: string) => {
    const setter = which === 'to' ? setManualTo : setManualCc;
    setter(prev => prev.filter(p => p.email.toLowerCase() !== email.toLowerCase()));
  };
  const composeEmailTo = (email: string, name?: string) => {
    if (!email) return;
    setManualTo(prev => prev.some(p => p.email.toLowerCase() === email.toLowerCase()) ? prev : [...prev, { email, name }]);
    setMarketingView('email');
    onSetActiveTab?.('marketing');
  };
  // Bumped to force the rich-text editor to remount (and clear) after a send.
  const [emailComposerKey, setEmailComposerKey] = useState(0);
  const [showEmailTemplates, setShowEmailTemplates] = useState(false);
  const [showBrandingModal, setShowBrandingModal] = useState(false);   // email branding editor (in the blast view)
  const [showAutomatedModal, setShowAutomatedModal] = useState(false); // automated-email cards (in the blast view)
  // Load a template's subject + body into the composer (overwrites — confirm if there's content).
  const applyEmailContent = (subject: string, body: string) => {
    if ((emailBlast.subject.trim() || emailBlast.body.trim()) && !window.confirm('Replace the current subject and message with this template?')) return;
    setEmailBlast(b => ({ ...b, subject, body }));
    setEmailComposerKey(k => k + 1); // remount the editor so it loads the template body
    setShowEmailTemplates(false);
  };
  // Per-staff email signature — appended to the bottom of emails THIS staff member sends.
  const [emailSignature, setEmailSignature] = useState('');
  const [emailSigEnabled, setEmailSigEnabled] = useState(false);
  const [showSigEditor, setShowSigEditor] = useState(false);
  const [sigBusy, setSigBusy] = useState(false);
  const [sigMsg, setSigMsg] = useState<string | null>(null);
  const [sigKey, setSigKey] = useState(0);
  const [sigLoaded, setSigLoaded] = useState(false);
  const [sigHtmlMode, setSigHtmlMode] = useState(false); // raw-HTML mode for pasted signatures
  // Clean pasted signature HTML: pull out the <body> if a full doc was copied, drop
  // head/scripts/styles/event-handlers so it renders safely in the email.
  const sanitizeSigHtml = (raw: string): string => {
    let s = String(raw || '');
    const m = s.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    if (m) s = m[1];
    return s
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<\/?(script|style|head|meta|link|title|html|body|o:p)[^>]*>/gi, '')
      .replace(/\son\w+\s*=\s*"[^"]*"/gi, '')
      .replace(/\son\w+\s*=\s*'[^']*'/gi, '')
      .replace(/\son\w+\s*=\s*[^\s>]+/gi, '')
      .replace(/javascript:/gi, '')
      .trim();
  };
  // When pasting into the HTML box, prefer the clipboard's rich text/html (so copying a
  // rendered signature from Gmail/Outlook keeps its formatting) over the plain text.
  const onSigPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const html = e.clipboardData.getData('text/html');
    if (html && html.trim()) { e.preventDefault(); setEmailSignature(sanitizeSigHtml(html)); }
  };
  // Upload an exported signature (.html) — read it, sanitize, drop it into the HTML box.
  const sigFileRef = useRef<HTMLInputElement>(null);
  const onSigFile = (file?: File | null) => {
    if (!file) return;
    if (!/\.html?$/i.test(file.name) && file.type !== 'text/html') { setSigMsg('Choose an .html file.'); return; }
    const reader = new FileReader();
    reader.onload = () => { setEmailSignature(sanitizeSigHtml(String(reader.result || ''))); setSigHtmlMode(true); setSigMsg('✓ HTML loaded — review below, then Save signature.'); };
    reader.onerror = () => setSigMsg('Couldn’t read that file.');
    reader.readAsText(file);
  };
  useEffect(() => {
    if (marketingView !== 'email' || sigLoaded) return;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const r = await fetch('/api/marketing/signature', { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
        const d = await r.json();
        const sig = String(d?.signature || '');
        setEmailSignature(sig);
        setEmailSigEnabled(!!sig.trim()); // default on when they already have one
        // Complex (table/image/styled) signatures must stay in HTML mode — the
        // rich-text Editor can't represent them and would flatten the layout.
        if (/<(table|img)\b|style\s*=/i.test(sig)) setSigHtmlMode(true);
        setSigKey(k => k + 1);
      } catch { /* ignore */ } finally { setSigLoaded(true); }
    })();
  }, [marketingView, sigLoaded]);
  const saveSignature = async () => {
    setSigBusy(true); setSigMsg(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/marketing/signature', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ signature: emailSignature }) });
      const d = await r.json();
      if (r.ok && d?.ok) { setSigMsg('✓ Saved'); if (emailSignature.trim()) setEmailSigEnabled(true); }
      else setSigMsg(d?.error || 'Could not save.');
    } catch { setSigMsg('Could not save.'); } finally { setSigBusy(false); }
  };
  // Email-blast history — upcoming scheduled + recently sent, so the team doesn't
  // send the same announcement twice.
  const [blastScheduled, setBlastScheduled] = useState<any[]>([]);
  const [blastRecent, setBlastRecent] = useState<any[]>([]);
  const fetchBlastHistory = useCallback(async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/marketing/blast-history', { headers: token ? { Authorization: `Bearer ${token}` } : undefined });
      const d = await r.json();
      if (d?.ok) { setBlastScheduled(d.scheduled || []); setBlastRecent(d.recent || []); }
    } catch { /* ignore */ }
  }, []);
  useEffect(() => { if (marketingView === 'email') fetchBlastHistory(); }, [marketingView, fetchBlastHistory]);
  const cancelScheduledBlast = async (id: string) => {
    if (!window.confirm('Cancel this scheduled email?')) return;
    try {
      const token = await auth.currentUser?.getIdToken();
      await fetch('/api/marketing/blast-history', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ cancelId: id }) });
      fetchBlastHistory();
    } catch { /* ignore */ }
  };
  const audienceLabel = (a: string) => a === 'parent' ? 'Parents' : a === 'school' ? 'Schools' : 'Everyone';
  // AI assist now lives in the editor toolbar. This just calls the endpoint against the
  // editor's current content and returns the result for the editor to apply.
  const aiRun = useCallback(async (mode: 'draft' | 'improve' | 'shorten' | 'friendlier' | 'grammar', opts: { current: string; brief: string }) => {
    const token = await auth.currentUser?.getIdToken();
    const r = await fetch('/api/marketing/ai-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ mode, brief: opts.brief, current: opts.current, subject: emailBlast.subject }),
    });
    // A non-JSON response means the endpoint isn't deployed (Vercel serves an HTML 404),
    // so surface that clearly instead of a raw "Unexpected token '<'" parse error.
    if (!(r.headers.get('content-type') || '').includes('application/json')) {
      throw new Error(r.status === 404
        ? 'AI endpoint not found on this deployment yet. If you just deployed, wait for it to finish and refresh.'
        : `AI request failed (HTTP ${r.status}). The server may still be deploying.`);
    }
    const d = await r.json();
    if (d?.configured === false) throw new Error('AI isn’t set up on the server yet (add OPENAI_API_KEY).');
    if (!r.ok || !d.ok) throw new Error(d?.error || 'AI request failed.');
    return { subject: d.subject as string | undefined, body: d.body as string };
  }, [emailBlast.subject]);
  const [emailBlastCopyMe, setEmailBlastCopyMe] = useState(false);
  const [emailBlastBusy, setEmailBlastBusy] = useState<null | 'send' | 'test'>(null);
  const [emailBlastMsg, setEmailBlastMsg] = useState<string | null>(null);
  const [emailBlastSendAt, setEmailBlastSendAt] = useState(''); // datetime-local; '' = send now
  const [emailPickPeople, setEmailPickPeople] = useState(false);             // narrow to specific people
  const [emailDeselected, setEmailDeselected] = useState<Set<string>>(new Set()); // ids unchecked in the picker
  const [emailPeopleSearch, setEmailPeopleSearch] = useState('');
  // Distinct lead emails (parent waitlist + school enquiries) for the "Leads" audience.
  const leadEmails = useMemo(() => {
    if (!leadsData) return [] as { email: string; name?: string }[];
    const map = new Map<string, string>();
    (leadsData.demand || []).forEach((g: any) => (g.parents || []).forEach((p: any) => { if (p.email) map.set(String(p.email).toLowerCase(), p.name || ''); }));
    (leadsData.inquiries || []).forEach((i: any) => { if (i.email) map.set(String(i.email).toLowerCase(), i.name || ''); });
    return Array.from(map, ([email, name]) => ({ email, name }));
  }, [leadsData]);
  // Everyone the current audience + school filter matches (and who has an email). For the
  // Leads audience the candidates are the lead emails (no user docs), shaped like users so
  // the people-picker below can reuse the same UI — their "id" IS their email.
  const emailBlastCandidates = useMemo(() => {
    if (emailBlast.audience === 'leads') return leadEmails.map(l => ({ id: l.email, name: l.name, email: l.email, role: 'LEAD' } as any));
    const set = new Set(emailBlast.schoolIds);
    return users.filter(u => {
      const role = String(u.role);
      if (emailBlast.audience === 'parent' && role !== 'PARENT') return false;
      if (emailBlast.audience === 'school' && role !== 'SCHOOL_ADMIN') return false;
      if (emailBlast.audience === 'all' && role !== 'PARENT' && role !== 'SCHOOL_ADMIN') return false;
      if (set.size > 0) {
        const matches = role === 'SCHOOL_ADMIN' ? set.has(u.id) : (u.students || []).some((s: any) => set.has(String(s.schoolId)));
        if (!matches) return false;
      }
      if (!u.email) return false;
      return true;
    });
  }, [users, emailBlast.audience, emailBlast.schoolIds, leadEmails]);
  // Actual recipients = candidates minus anyone unchecked in the picker.
  const emailBlastRecipientList = useMemo(
    () => emailPickPeople ? emailBlastCandidates.filter(u => !emailDeselected.has(u.id)) : emailBlastCandidates,
    [emailBlastCandidates, emailPickPeople, emailDeselected]
  );
  // Load leads when the Leads audience is chosen in the composer (count + server resolve).
  useEffect(() => {
    if (marketingView !== 'email' || emailBlast.audience !== 'leads' || leadsData || leadsLoading) return;
    setLeadsLoading(true);
    (async () => {
      try { const t = await auth.currentUser?.getIdToken(); const r = await fetch('/api/leads', { headers: t ? { Authorization: `Bearer ${t}` } : {} }); const d = await r.json(); if (d?.ok) setLeadsData({ demand: d.demand || [], inquiries: d.inquiries || [] }); } catch { /* ignore */ } finally { setLeadsLoading(false); }
    })();
  }, [marketingView, emailBlast.audience, leadsData, leadsLoading]);
  const emailBlastRecipients = hasManualRecipients ? manualTo.length : emailBlastRecipientList.length;
  const resetComposer = () => {
    setEmailBlast(b => ({ ...b, subject: '', body: '' }));
    setEmailComposerKey(k => k + 1);
    setManualTo([]); setManualCc([]); setToInput(''); setCcInput(''); setShowCc(false);
  };
  const sendEmailBlast = async (test: boolean) => {
    if (!emailBlast.subject.trim()) { setEmailBlastMsg('Enter a subject.'); return; }
    if (!emailBlast.body.trim()) { setEmailBlastMsg('Enter a message.'); return; }
    // Commit anything still half-typed in the To/Cc boxes so a click on Send doesn't drop it.
    let toList = manualTo, ccList = manualCc;
    const pt = parseRecipient(toInput); if (pt && !toList.some(p => p.email.toLowerCase() === pt.email.toLowerCase())) { toList = [...toList, pt]; setManualTo(toList); setToInput(''); }
    const pc = parseRecipient(ccInput); if (pc && !ccList.some(p => p.email.toLowerCase() === pc.email.toLowerCase())) { ccList = [...ccList, pc]; setManualCc(ccList); setCcInput(''); }
    const manualMode = toList.length > 0 || ccList.length > 0;
    if (manualMode && toList.length === 0) { setEmailBlastMsg('Add at least one “To” recipient.'); return; }
    const recipientCount = manualMode ? toList.length : emailBlastRecipientList.length;
    if (!test && recipientCount === 0) { setEmailBlastMsg('No recipients selected.'); return; }
    const scheduling = !test && !!emailBlastSendAt;
    if (!test && !confirm(scheduling ? `Schedule this email to ${recipientCount} recipient${recipientCount === 1 ? '' : 's'}${ccList.length ? ` (+${ccList.length} cc)` : ''} for ${new Date(emailBlastSendAt).toLocaleString()}?` : `Send this email to ${recipientCount} recipient${recipientCount === 1 ? '' : 's'}${ccList.length ? ` (+${ccList.length} cc)` : ''}? This sends immediately.`)) return;
    setEmailBlastBusy(test ? 'test' : 'send');
    setEmailBlastMsg(null);
    try {
      const token = await auth.currentUser?.getIdToken();
      // Manual To/Cc → explicit recipients. Otherwise: a narrowed people-picker sends an
      // explicit list (lead emails for the Leads audience, user ids for everyone else),
      // and a wide-open audience lets the server resolve the whole list.
      let userIds: string[] | undefined;
      let directEmails: { email: string; name?: string }[] | undefined;
      let cc: { email: string; name?: string }[] | undefined;
      if (manualMode) {
        directEmails = toList;
        if (ccList.length) cc = ccList;
      } else if (emailPickPeople) {
        if (emailBlast.audience === 'leads') directEmails = emailBlastRecipientList.map(u => ({ email: u.email, name: u.name }));
        else userIds = emailBlastRecipientList.map(u => u.id);
      }
      const r = await fetch('/api/marketing/email-blast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ subject: emailBlast.subject, body: emailBlast.body, audience: emailBlast.audience, schoolIds: emailBlast.schoolIds, userIds, directEmails, cc, copyToSelf: emailBlastCopyMe, includeSignature: emailSigEnabled, test, sendAt: scheduling ? new Date(emailBlastSendAt).toISOString() : undefined }),
      });
      const d = await r.json();
      if (!r.ok) { setEmailBlastMsg(d?.error || 'Send failed.'); }
      else if (test) { setEmailBlastMsg('✓ Test email sent to you.'); }
      else if (d.scheduled) { setEmailBlastMsg(`⏰ Scheduled for ${new Date(d.sendAt).toLocaleString()} · ${recipientCount} recipient${recipientCount === 1 ? '' : 's'}.`); resetComposer(); setEmailBlastSendAt(''); fetchBlastHistory(); }
      else { setEmailBlastMsg(`✓ Sent to ${d.sent} of ${d.total}.${d.failed ? ` ${d.failed} failed.` : ''}`); resetComposer(); fetchBlastHistory(); }
    } catch { setEmailBlastMsg('Send failed.'); }
    setEmailBlastBusy(null);
  };
  // Notification campaign composer (bell + push blast).
  const [campaign, setCampaign] = useState<{ icon: string; title: string; message: string; audience: MarketingAudience; link: string; schoolIds: string[] }>({ icon: '🎉', title: '', message: '', audience: 'all', link: '', schoolIds: [] });
  const [campaignAlsoBanner, setCampaignAlsoBanner] = useState(false);
  const [campaignBusy, setCampaignBusy] = useState(false);
  const [campaignMsg, setCampaignMsg] = useState<string | null>(null);
  const [campaignSendAt, setCampaignSendAt] = useState(''); // datetime-local; '' = send now
  // Upcoming scheduled campaigns (server sends them when due).
  type ScheduledCampaign = { id: string; title?: string; message: string; icon?: string; audience: string; link?: string; sendAt: string; alsoBanner?: boolean; schoolIds?: string[]; createdByName?: string };
  const [scheduledCampaigns, setScheduledCampaigns] = useState<ScheduledCampaign[]>([]);
  useEffect(() => {
    const q = query(collection(db, 'scheduled_campaigns'), where('status', '==', 'scheduled'));
    const unsub = onSnapshot(q, snap => {
      setScheduledCampaigns(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as ScheduledCampaign)).sort((a, b) => String(a.sendAt).localeCompare(String(b.sendAt))));
    }, (err) => { console.warn('scheduled_campaigns listener error:', (err as any)?.code || err); });
    return () => unsub();
  }, []);
  const cancelScheduled = async (id: string) => {
    if (!confirm('Delete this scheduled notification?')) return;
    await marketingService.cancelScheduledCampaign(id);
  };
  // Edit a scheduled notification: load it back into the composer and remove the
  // pending copy. Re-submitting (with its date still set) reschedules it fresh.
  const editScheduled = async (sc: ScheduledCampaign) => {
    const toLocalInput = (iso: string) => {
      const d = new Date(iso); const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    };
    setCampaign({ icon: sc.icon || '🎉', title: sc.title || '', message: sc.message, audience: (sc.audience as MarketingAudience) || 'all', link: sc.link || '', schoolIds: sc.schoolIds || [] });
    setCampaignAlsoBanner(!!sc.alsoBanner);
    setCampaignSendAt(toLocalInput(sc.sendAt));
    setCampaignMsg('✎ Editing a scheduled notification — update it, then re-schedule.');
    await marketingService.cancelScheduledCampaign(sc.id);
    try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ }
  };
  // History of notifications sent (so the owner can see what staff have blasted).
  type CampaignLog = { id: string; title?: string; message: string; icon?: string; audience: string; sent?: number; sentByName?: string; sentAt: string; alsoBanner?: boolean; schoolIds?: string[] };
  const [campaignLog, setCampaignLog] = useState<CampaignLog[]>([]);
  useEffect(() => {
    const q = query(collection(db, 'campaign_log'), orderBy('sentAt', 'desc'), limit(50));
    const unsub = onSnapshot(q, snap => {
      setCampaignLog(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as CampaignLog)));
    }, () => {});
    return () => unsub();
  }, []);

  // Label print queue (Kitchen → Labels): live view of jobs heading to the Pi.
  type PrintJob = { id: string; status?: string; batch?: string; deliveryDate?: string; schoolName?: string; labels?: any[]; copies?: number; createdAt?: string; printedAt?: string; error?: string; attempts?: number; needsAttention?: boolean; pausedReason?: string };
  const [printJobs, setPrintJobs] = useState<PrintJob[]>([]);
  const [reprintingId, setReprintingId] = useState<string | null>(null);
  useEffect(() => {
    const q = query(collection(db, 'print_jobs'), orderBy('createdAt', 'desc'), limit(100));
    const unsub = onSnapshot(q, snap => {
      setPrintJobs(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) } as PrintJob)));
    }, (err) => { console.warn('print_jobs listener error:', (err as any)?.code || err); });
    return () => unsub();
  }, []);
  const handleReprint = async (job: PrintJob) => {
    if (!confirm(`Re-print ${job.schoolName || 'this job'}? (${(job.labels || []).length} labels)`)) return;
    setReprintingId(job.id);
    const res = await reprintJob(job.id);
    setReprintingId(null);
    if (!res.ok) alert(res.error || 'Could not re-print.');
  };

  // --- Kitchen display PIN (set in-app instead of via the KITCHEN_PIN env var) ---
  const [kitchenHasPin, setKitchenHasPin] = useState<boolean | null>(null);
  const [kitchenPinInput, setKitchenPinInput] = useState('');
  const [kitchenPinSaving, setKitchenPinSaving] = useState(false);
  const [kitchenPinMsg, setKitchenPinMsg] = useState('');
  const loadKitchenPin = async () => {
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/kitchen/config', { headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
      const data = await res.json().catch(() => ({}));
      if (data.configured === false) { setKitchenHasPin(false); return; }
      setKitchenHasPin(!!data.hasPin);
    } catch { setKitchenHasPin(null); }
  };
  useEffect(() => { if (activeTab === 'kitchen' && reportView === 'production') loadKitchenPin(); }, [activeTab, reportView]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveKitchenPin = async (clear = false) => {
    const pin = clear ? '' : kitchenPinInput.trim();
    if (!clear && !/^\d{4,8}$/.test(pin)) { setKitchenPinMsg('PIN must be 4–8 digits.'); return; }
    setKitchenPinSaving(true); setKitchenPinMsg('');
    try {
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch('/api/kitchen/config', {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) { setKitchenHasPin(!!data.hasPin); setKitchenPinInput(''); setKitchenPinMsg(clear ? 'PIN cleared.' : 'PIN saved.'); }
      else setKitchenPinMsg(data.error || 'Could not save the PIN.');
    } catch { setKitchenPinMsg('Could not save the PIN.'); }
    finally { setKitchenPinSaving(false); }
  };

  const sendCampaign = async () => {
      if (!campaign.message.trim()) { setCampaignMsg('Enter a message.'); return; }
      const who = campaign.audience === 'parent' ? 'all parents' : campaign.audience === 'school' ? 'all schools' : 'all customers';
      const common = { title: campaign.title, message: campaign.message, audience: campaign.audience, icon: campaign.icon, link: campaign.link || undefined, schoolIds: campaign.schoolIds, alsoBanner: campaignAlsoBanner };

      // SCHEDULED send
      if (campaignSendAt) {
          const when = new Date(campaignSendAt);
          if (isNaN(when.getTime()) || when.getTime() < Date.now()) { setCampaignMsg('Pick a future date & time.'); return; }
          if (!confirm(`Schedule this to ${who} for ${when.toLocaleString()}?`)) return;
          setCampaignBusy(true); setCampaignMsg(null);
          const res = await marketingService.scheduleCampaign({ ...common, sendAt: when.toISOString() });
          setCampaignBusy(false);
          if (res.ok) {
              setCampaignMsg(`✓ Scheduled for ${when.toLocaleString()}.`);
              setCampaign({ icon: '🎉', title: '', message: '', audience: 'all', link: '', schoolIds: [] });
              setCampaignAlsoBanner(false); setCampaignSendAt('');
          } else { setCampaignMsg(res.error || 'Could not schedule the campaign.'); }
          return;
      }

      // IMMEDIATE send
      if (!confirm(`Send this to ${who} now? It sends a real in-app notification + push.`)) return;
      setCampaignBusy(true); setCampaignMsg(null);
      const res = await marketingService.sendCampaign(common);
      if (res.ok && campaignAlsoBanner) {
          onSaveAnnouncement?.({ id: '', message: campaign.message, title: campaign.title || undefined, style: 'sale', display: 'banner', audience: campaign.audience, active: true, dismissible: true, ...(campaign.schoolIds.length ? { schoolIds: campaign.schoolIds } : {}) } as Announcement);
      }
      setCampaignBusy(false);
      if (res.ok) {
          setCampaignMsg(`✓ Sent to ${res.sent ?? 0} ${res.sent === 1 ? 'person' : 'people'}.${campaignAlsoBanner ? ' Banner posted.' : ''}`);
          setCampaign({ icon: '🎉', title: '', message: '', audience: 'all', link: '', schoolIds: [] });
          setCampaignAlsoBanner(false);
      } else {
          setCampaignMsg(res.error || 'Could not send the campaign.');
      }
  };
  const [editingCoupon, setEditingCoupon] = useState<Coupon | null>(null);
  const [editingAnnouncement, setEditingAnnouncement] = useState<Announcement | null>(null);

  const blankCoupon = (): Coupon => ({
      id: '', code: '', description: '', discountType: 'percent', value: 10,
      active: true, audience: 'parent', minSubtotal: 0, usageLimit: 0, usedCount: 0,
  });
  const blankAnnouncement = (): Announcement => ({
      id: '', title: '', message: '', style: 'sale', display: 'banner',
      audience: 'all', ctaLabel: '', ctaUrl: '', active: true, dismissible: true,
  });

  const saveCouponFromEditor = () => {
      if (!editingCoupon) return;
      const code = editingCoupon.code.trim().toUpperCase().replace(/\s+/g, '');
      if (!code) { alert('Enter a code (e.g. JULY4).'); return; }
      if (!(editingCoupon.value > 0)) { alert('Enter a discount value greater than 0.'); return; }
      onSaveCoupon?.({ ...editingCoupon, code });
      setEditingCoupon(null);
  };
  const saveAnnouncementFromEditor = () => {
      if (!editingAnnouncement) return;
      if (!editingAnnouncement.message.trim()) { alert('Enter a message.'); return; }
      onSaveAnnouncement?.(editingAnnouncement);
      setEditingAnnouncement(null);
  };

  // We initialize nutrition structure to avoid undefined errors
  const [editingItem, setEditingItem] = useState<Partial<MenuItem>>({
      nutrition: { calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] },
  });
  
  const [csvText, setCsvText] = useState('');
  const [importWizardStep, setImportWizardStep] = useState<number>(1);
  const [rawHeaders, setRawHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<string[][]>([]);
  const [columnMappings, setColumnMappings] = useState<Record<string, string>>({
      name: '',
      category: '',
      price: '',
      description: '',
      tags: '',
      image: '',
      juniorPrice: '',
      superPrice: '',
      allergens: '',
      nutritionCalories: '',
  });
  const [dragActive, setDragActive] = useState(false);
  const [isRawPasteOpen, setIsRawPasteOpen] = useState(false);
  // AI enrichment layered onto the CSV preview (keyed by lowercased item name).
  const [csvNutrition, setCsvNutrition] = useState<Record<string, any>>({});
  const [csvPhotos, setCsvPhotos] = useState<Record<string, string>>({});
  const [csvAiBusy, setCsvAiBusy] = useState<null | 'nutrition' | 'photos'>(null);
  const [csvAiMsg, setCsvAiMsg] = useState('');
  const [mergeVariants, setMergeVariants] = useState(true); // fold Organic/Halal/Kosher variants into upgrades on import
  // AI generate buttons inside the Add/Edit dish modal.
  const [itemAiBusy, setItemAiBusy] = useState<null | 'photo' | 'desc' | 'nutrition'>(null);

  const splitCsvLine = (line: string): string[] => {
      const result: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
          const char = line[i];
          if (char === '"') {
              inQuotes = !inQuotes;
          } else if (char === ',' && !inQuotes) {
              result.push(current.trim().replace(/^"|"$/g, ''));
              current = '';
          } else {
              current += char;
          }
      }
      result.push(current.trim().replace(/^"|"$/g, ''));
      return result;
  };

  const parseAndAdvance = (textToParse: string) => {
      const lines = textToParse.split('\n').map(l => l.trim()).filter(Boolean);
      if (lines.length < 1) {
          alert("The uploaded/pasted file seems to be empty. Please check the content.");
          return;
      }
      const headers = splitCsvLine(lines[0]);
      setRawHeaders(headers);
      
      const parsedRows = lines.slice(1).map(line => splitCsvLine(line));
      setRawRows(parsedRows);

      // Auto-detect mappings based on header name match
      const initialMappings: Record<string, string> = {
          name: '',
          category: '',
          price: '',
          description: '',
          tags: '',
          image: '',
          juniorPrice: '',
          superPrice: '',
          allergens: '',
          nutritionCalories: ''
      };
      headers.forEach(h => {
          const lowerH = h.toLowerCase().trim();
          if (lowerH === 'name' || lowerH === 'title' || lowerH === 'item' || lowerH.includes('item name') || lowerH.includes('product name')) {
              if (!initialMappings.name) initialMappings.name = h;
          } else if (lowerH === 'category' || lowerH === 'type' || lowerH.includes('menu category')) {
              if (!initialMappings.category) initialMappings.category = h;
          } else if (lowerH.includes('super') || lowerH.includes('large')) {
              if (!initialMappings.superPrice) initialMappings.superPrice = h;
          } else if (lowerH === 'price' || lowerH === 'cost' || lowerH.includes('price regular') || lowerH === 'rate') {
              if (!initialMappings.price) initialMappings.price = h;
          } else if (lowerH.includes('allergen') || lowerH === 'contains') {
              if (!initialMappings.allergens) initialMappings.allergens = h;
          } else if (lowerH.includes('desc') || lowerH === 'about' || lowerH === 'info') {
              if (!initialMappings.description) initialMappings.description = h;
          } else if (lowerH.includes('tag') || lowerH === 'labels' || lowerH === 'keywords' || lowerH === 'dietary') {
              if (!initialMappings.tags) initialMappings.tags = h;
          } else if (lowerH.includes('image') || lowerH.includes('picture') || lowerH.includes('photo') || lowerH.includes('img') || lowerH.includes('url')) {
              if (!initialMappings.image) initialMappings.image = h;
          } else if (lowerH.includes('junior') || lowerH.includes('kid') || lowerH.includes('child')) {
              if (!initialMappings.juniorPrice) initialMappings.juniorPrice = h;
          } else if (lowerH.includes('cal') || lowerH.includes('energy') || lowerH.includes('calories')) {
              if (!initialMappings.nutritionCalories) initialMappings.nutritionCalories = h;
          }
      });
      setColumnMappings(initialMappings);
      setImportWizardStep(2);
  };

  const getMappedItems = () => {
      return rawRows.map((cols) => {
          const getVal = (fieldKey: string) => {
              const header = columnMappings[fieldKey];
              if (!header) return '';
              const headerIndex = rawHeaders.indexOf(header);
              if (headerIndex === -1) return '';
              return cols[headerIndex] || '';
          };

          const nameVal = getVal('name').trim();
          const categoryVal = getVal('category').trim().toLowerCase();
          const priceVal = parseFloat(getVal('price')) || 0;
          const descriptionVal = getVal('description').trim();
          const tagsVal = getVal('tags').trim() ? getVal('tags').split(/[|;,]/).map(t => t.trim()).filter(Boolean) : [];
          const imageVal = getVal('image').trim() || '';
          const juniorPriceVal = getVal('juniorPrice').trim() ? (parseFloat(getVal('juniorPrice')) || undefined) : undefined;
          const superPriceVal = getVal('superPrice').trim() ? (parseFloat(getVal('superPrice')) || undefined) : undefined;
          const csvAllergens = getVal('allergens').trim() ? getVal('allergens').split(/[|;,]/).map(t => t.trim()).filter(Boolean) : [];
          const caloriesVal = getVal('nutritionCalories').trim() ? (parseInt(getVal('nutritionCalories')) || 0) : 0;
          // AI enrichment (if run) layered on top, keyed by item name.
          const aiKey = nameVal.toLowerCase();
          const aiNut = csvNutrition[aiKey];
          const aiPhoto = csvPhotos[aiKey];

          const warnings: string[] = [];
          const errors: string[] = [];

          if (!nameVal) {
              errors.push("Missing item name");
          }

          let categoryMatched: 'entree' | 'side' | 'drink' | 'snack' | 'condiment' | 'family_tray' = 'entree';
          const validCategories = ['entree', 'side', 'drink', 'snack', 'condiment', 'family_tray'];
          if (!categoryVal) {
              warnings.push("Category is empty. Defaulted to 'entree'");
          } else if (!validCategories.includes(categoryVal)) {
              const normalized = categoryVal.replace('_', '').replace(' ', '');
              const matched = validCategories.find(c => c.replace('_', '').replace(' ', '') === normalized || c.includes(normalized) || normalized.includes(c));
              if (matched) {
                  categoryMatched = matched as any;
                  warnings.push(`Mapped category "${categoryVal}" to standard key "${matched}"`);
              } else {
                  categoryMatched = 'entree';
                  warnings.push(`Unsupported Category "${categoryVal}". Defaulted to "entree"`);
              }
          } else {
              categoryMatched = categoryVal as any;
          }

          if (priceVal <= 0) {
              warnings.push("Price is missing or <= $0. Defaulted to $0.10");
          }

          const nutrition = aiNut
              ? {
                  calories: aiNut.calories ?? caloriesVal,
                  protein: `${aiNut.proteinG ?? 0}g`, carbs: `${aiNut.carbsG ?? 0}g`, fat: `${aiNut.fatG ?? 0}g`,
                  allergens: (csvAllergens.length ? csvAllergens : (aiNut.allergens || [])),
                  proteinG: aiNut.proteinG, carbsG: aiNut.carbsG, fatG: aiNut.fatG,
                  fiberG: aiNut.fiberG, sugarG: aiNut.sugarG, sodiumMg: aiNut.sodiumMg,
                }
              : { calories: caloriesVal, protein: '0g', carbs: '0g', fat: '0g', allergens: csvAllergens };

          return {
              id: Math.random().toString(36).substr(2, 9),
              name: nameVal || "Unnamed Item",
              category: categoryMatched,
              price: priceVal || 0.1,
              description: descriptionVal,
              tags: tagsVal,
              // Priority: explicit CSV image → AI-generated photo → keyword stock photo.
              image: imageVal || aiPhoto || getFoodImage(nameVal || 'food', categoryMatched),
              juniorPrice: juniorPriceVal,
              superPrice: superPriceVal,
              nutrition,
              warnings,
              errors,
              isValid: errors.length === 0
          };
      });
  };

  // Estimate nutrition for the CSV preview with AI, keyed by item name.
  const estimateCsvNutrition = async () => {
      const valid = getMappedItems().filter(i => i.isValid && i.name);
      const seen = new Set<string>();
      const uniq = valid.filter(i => { const k = i.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      if (!uniq.length) return;
      setCsvAiBusy('nutrition'); setCsvAiMsg('Estimating nutrition…');
      try {
          const token = await auth.currentUser?.getIdToken();
          const out: Record<string, any> = {};
          const CHUNK = 40;
          for (let c = 0; c < uniq.length; c += CHUNK) {
              const batch = uniq.slice(c, c + CHUNK);
              const r = await fetch('/api/menu/nutrition', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ items: batch.map(b => ({ name: b.name, hint: b.category === 'family_tray' ? 'family-style serving' : b.description })) }) });
              const d = await r.json().catch(() => ({}));
              if (!r.ok) throw new Error(d?.error || `Request failed (${r.status})`);
              if (d?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
              (Array.isArray(d?.results) ? d.results : []).forEach((row: any, k: number) => {
                  const target = batch.find(b => b.name.toLowerCase() === String(row?.name || '').toLowerCase()) || batch[k];
                  if (target) out[target.name.toLowerCase()] = row;
              });
              setCsvAiMsg(`Estimated ${Math.min(c + CHUNK, uniq.length)} / ${uniq.length}…`);
          }
          setCsvNutrition(prev => ({ ...prev, ...out }));
          setCsvAiMsg(`✓ Nutrition estimated for ${Object.keys(out).length} items. Spot-check before relying on them.`);
      } catch (e: any) { setCsvAiMsg(`Couldn't estimate: ${e?.message || 'failed'}.`); }
      setCsvAiBusy(null);
  };

  // Generate an AI photo per CSV item, host it, and key the URL by item name.
  const generateCsvPhotos = async () => {
      const valid = getMappedItems().filter(i => i.isValid && i.name);
      const seen = new Set<string>();
      const uniq = valid.filter(i => { const k = i.name.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; });
      if (!uniq.length) return;
      setCsvAiBusy('photos');
      const token = await auth.currentUser?.getIdToken();
      let done = 0, failed = 0, lastErr = '';
      const genOne = async (it: any) => {
          try {
              const gen = await fetch('/api/menu/photo', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ name: it.name, description: it.description }) });
              const gd = await gen.json().catch(() => ({}));
              if (!gen.ok) throw new Error(gd?.error || ((gen.status === 502 || gen.status === 504) ? 'the image service timed out' : `failed (${gen.status})`));
              if (gd?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
              if (!gd?.dataUrl) throw new Error('No image returned.');
              const up = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ folder: 'menu_photos', dataUrl: gd.dataUrl }) });
              const ud = await up.json().catch(() => ({}));
              if (!up.ok || !ud?.url) throw new Error(ud?.error || 'Could not host the image.');
              setCsvPhotos(prev => ({ ...prev, [it.name.toLowerCase()]: ud.url }));
              done++;
          } catch (e: any) { failed++; lastErr = e?.message || 'failed'; }
          setCsvAiMsg(`Generating photos… ${done}/${uniq.length}${failed ? ` · ${failed} failed` : ''}`);
      };
      // Run a few at a time (each is its own request) — much faster than one-by-one.
      let idx = 0;
      const CONC = 3;
      await Promise.all(Array.from({ length: Math.min(CONC, uniq.length) }, async () => {
          while (idx < uniq.length) { const my = idx++; await genOne(uniq[my]); }
      }));
      setCsvAiMsg(`✓ Generated ${done} photo${done === 1 ? '' : 's'}${failed ? ` · ${failed} failed (${lastErr})` : ''}.`);
      setCsvAiBusy(null);
  };

  // Generate a photo for the dish being edited (uses its title), host it, set the URL.
  const generateItemPhoto = async () => {
      const it: any = editingItem;
      if (!it?.name?.trim()) { alert('Add a dish name first.'); return; }
      setItemAiBusy('photo');
      const token = await auth.currentUser?.getIdToken();
      const attempt = async () => {
          const gen = await fetch('/api/menu/photo', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ name: it.name, description: it.description }) });
          const gd = await gen.json().catch(() => ({}));
          if (!gen.ok) throw new Error(gd?.error || ((gen.status === 502 || gen.status === 504) ? 'the image service timed out' : `Failed (${gen.status})`));
          if (gd?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
          if (!gd?.dataUrl) throw new Error('No image returned.');
          const up = await fetch('/api/upload/image', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ folder: 'menu_photos', dataUrl: gd.dataUrl }) });
          const ud = await up.json().catch(() => ({}));
          if (!up.ok || !ud?.url) throw new Error(ud?.error || 'Could not host the image.');
          setEditingItem((prev: any) => prev ? { ...prev, image: ud.url } : prev);
      };
      try {
          try { await attempt(); }
          catch (e1: any) { if (/timed out/i.test(e1?.message || '')) { await attempt(); } else { throw e1; } } // one auto-retry on timeout
      } catch (e: any) { alert(`Photo: ${e?.message || 'failed'}`); }
      setItemAiBusy(null);
  };

  // Estimate the dish's nutrition facts with AI and fill the fields.
  const generateItemNutrition = async () => {
      const it: any = editingItem;
      if (!it?.name?.trim()) { alert('Add a dish name first.'); return; }
      setItemAiBusy('nutrition');
      try {
          const token = await auth.currentUser?.getIdToken();
          const hint = [it.portion ? `portion: ${it.portion}` : '', it.category === 'family_tray' ? 'family-style serving' : '', it.description].filter(Boolean).join(' · ');
          const r = await fetch('/api/menu/nutrition', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ items: [{ name: it.name, hint }] }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d?.error || `Failed (${r.status})`);
          if (d?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
          const row = (Array.isArray(d?.results) ? d.results : [])[0];
          if (!row) throw new Error('No nutrition returned.');
          setEditingItem((prev: any) => prev ? { ...prev, nutrition: {
              ...prev.nutrition,
              calories: row.calories ?? prev.nutrition?.calories ?? 0,
              protein: `${row.proteinG ?? 0}g`, carbs: `${row.carbsG ?? 0}g`, fat: `${row.fatG ?? 0}g`,
              proteinG: row.proteinG, carbsG: row.carbsG, fatG: row.fatG, fiberG: row.fiberG, sugarG: row.sugarG, sodiumMg: row.sodiumMg,
              allergens: Array.from(new Set([...(prev.nutrition?.allergens || []), ...(Array.isArray(row.allergens) ? row.allergens : [])])),
          } } : prev);
      } catch (e: any) { alert(`Nutrition: ${e?.message || 'failed'}`); }
      setItemAiBusy(null);
  };

  // Generate a description for the dish being edited (from its title).
  const generateItemDescription = async () => {
      const it: any = editingItem;
      if (!it?.name?.trim()) { alert('Add a dish name first.'); return; }
      setItemAiBusy('desc');
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch('/api/menu/describe', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ name: it.name, category: it.category }) });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(d?.error || `Failed (${r.status})`);
          if (d?.configured === false) throw new Error('No AI key configured (Integrations → AI).');
          if (d?.description) setEditingItem((prev: any) => prev ? { ...prev, description: d.description } : prev);
      } catch (e: any) { alert(`Description: ${e?.message || 'failed'}`); }
      setItemAiBusy(null);
  };

  const handleDrag = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.type === "dragenter" || e.type === "dragover") {
          setDragActive(true);
      } else if (e.type === "dragleave") {
          setDragActive(false);
      }
  };

  const handleDrop = (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      setDragActive(false);
      if (e.dataTransfer.files && e.dataTransfer.files[0]) {
          const file = e.dataTransfer.files[0];
          readAndParseCsvFile(file);
      }
  };

  const readAndParseCsvFile = (file: File) => {
      const reader = new FileReader();
      reader.onload = (evt) => {
          if (evt.target?.result) {
              const textResult = evt.target.result as string;
              setCsvText(textResult);
              parseAndAdvance(textResult);
          }
      };
      reader.readAsText(file);
  };

  const [schools, setSchools] = useState<School[]>([...SCHOOLS]);

  // Load Schools
  useEffect(() => {
    const fetchSchools = async () => {
        try {
            const q = query(collection(db, 'users'), where('role', '==', 'SCHOOL_ADMIN'));
            const snap = await getDocs(q);
            const loadedSchools: School[] = [];
            snap.forEach(doc => {
                const data = doc.data();
                if (data.schoolName) { 
                    loadedSchools.push({
                        id: doc.id,
                        name: data.schoolName,
                        code: data.schoolCode || 'UNK',
                        address: data.schoolAddress || '',
                        phone: data.schoolPhone,
                        minOrderRequirement: 0
                    });
                }
            });
            
            setSchools(prev => {
                const existingIds = new Set(prev.map(s => s.id));
                const newSchools = loadedSchools.filter(s => !existingIds.has(s.id));
                return [...prev, ...newSchools];
            });
        } catch (e) {
            console.error("Error loading schools in admin", e);
        }
    };
    fetchSchools();
  }, []);

  // ... (Subscriptions for templates, users, transactions, etc. preserved) ...
  useEffect(() => {
      const q = query(collection(db, 'menu_templates'));
      const unsubscribe = onSnapshot(q, (snapshot) => {
          const loaded: MenuTemplate[] = [];
          snapshot.forEach(doc => {
              loaded.push({ id: doc.id, ...doc.data() } as MenuTemplate);
          });
          // Sort by newest
          setTemplates(loaded.sort((a, b) => (b.savedAt || '').localeCompare(a.savedAt || '')));
      });
      return () => unsubscribe();
  }, []);

  // ... (Rest of subscriptions preserved) ...
  useEffect(() => {
      // Every tab that renders from `users` must be listed here — a missing tab shows
      // an empty (or stale) list until some other tab happens to start the listener.
      // 'administration' = Team; 'dashboard' needs it for pending school requests.
      if (['customers', 'reports', 'admin', 'kitchen', 'support', 'menu', 'marketing', 'leads', 'administration', 'dashboard'].includes(activeTab)) {
          const q = query(collection(db, 'users'));
          const unsubscribe = onSnapshot(q, (snapshot) => {
              const loadedUsers: User[] = [];
              snapshot.forEach(doc => {
                  loadedUsers.push({ id: doc.id, ...doc.data() } as User);
              });
              setUsers(loadedUsers);
          });
          return () => unsubscribe();
      }
  }, [activeTab]);

  useEffect(() => {
      if (activeTab === 'reports' || activeTab === 'admin') {
          const q = query(collection(db, 'transactions'));
          const unsubscribe = onSnapshot(q, (snapshot) => {
              const loaded: Transaction[] = [];
              snapshot.forEach(doc => {
                  loaded.push({ id: doc.id, ...doc.data() } as Transaction);
              });
              setTransactions(loaded);
          });
          return () => unsubscribe();
      }
  }, [activeTab]);

  // Driver runs/assignments (Drivers operations tab) + vehicle expenses (Drivers report).
  useEffect(() => {
      const onDriversTab = activeTab === 'drivers';
      const onDriversReport = (activeTab === 'reports' || activeTab === 'admin') && reportView === 'drivers';
      if (!onDriversTab && !onDriversReport) return;
      let cancelled = false;
      (async () => {
          try {
              const token = await auth.currentUser?.getIdToken();
              const h = token ? { Authorization: `Bearer ${token}` } : {};
              const [runsR, expR, asgR] = await Promise.all([
                  fetch(`/api/driver/runs?date=${driverDate}`, { headers: h }),
                  fetch(`/api/driver/expense?scope=all`, { headers: h }),
                  fetch(`/api/driver/assign?date=${driverDate}`, { headers: h }),
              ]);
              const runsD = await runsR.json(); const expD = await expR.json(); const asgD = await asgR.json();
              if (!cancelled) {
                  setDriverRuns(Array.isArray(runsD?.runs) ? runsD.runs : []);
                  setDriverExpenses(Array.isArray(expD?.expenses) ? expD.expenses : []);
                  setRouteAssign({ schools: asgD?.schools || [], allSchools: asgD?.allSchools || [], drivers: asgD?.drivers || [], assignments: asgD?.assignments || {}, standing: asgD?.standing || {}, dayOverrides: asgD?.dayOverrides || {} });
              }
          } catch { if (!cancelled) { setDriverRuns([]); setDriverExpenses([]); } }
      })();
      return () => { cancelled = true; };
  }, [activeTab, reportView, driverDate]);

  // Re-fetch route assignment (standing + day overrides + effective) after an edit.
  const refreshAssign = useCallback(async () => {
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch(`/api/driver/assign?date=${driverDate}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          const asgD = await r.json();
          setRouteAssign({ schools: asgD?.schools || [], allSchools: asgD?.allSchools || [], drivers: asgD?.drivers || [], assignments: asgD?.assignments || {}, standing: asgD?.standing || {}, dayOverrides: asgD?.dayOverrides || {} });
      } catch { /* ignore */ }
  }, [driverDate]);
  const postAssign = useCallback(async (body: any) => {
      try {
          const token = await auth.currentUser?.getIdToken();
          await fetch('/api/driver/assign', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
          await refreshAssign();
      } catch { alert('Could not save the assignment.'); }
  }, [refreshAssign]);

  // Cost-per-delivery analytics (its own date range) for the Driver costs report.
  useEffect(() => {
      if (!((activeTab === 'reports' || activeTab === 'admin') && reportView === 'drivers')) return;
      let cancelled = false;
      setCostLoading(true);
      (async () => {
          try {
              const token = await auth.currentUser?.getIdToken();
              const r = await fetch(`/api/driver/analytics?from=${costFrom}&to=${costTo}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
              const d = await r.json();
              if (!cancelled) setCostData(d?.ok ? d : null);
          } catch { if (!cancelled) setCostData(null); }
          finally { if (!cancelled) setCostLoading(false); }
      })();
      return () => { cancelled = true; };
  }, [activeTab, reportView, costFrom, costTo]);

  // Timesheets — loaded when the Time report opens.
  const loadTimesheets = useCallback(async () => {
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch(`/api/time/list?from=${tsFrom}&to=${tsTo}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
          const d = await r.json();
          setTsData({ employees: Array.isArray(d?.employees) ? d.employees : [], entries: Array.isArray(d?.entries) ? d.entries : [] });
      } catch { setTsData({ employees: [], entries: [] }); }
  }, [tsFrom, tsTo]);
  useEffect(() => { if ((activeTab === 'reports' || activeTab === 'admin') && reportView === 'timesheets') loadTimesheets(); }, [activeTab, reportView, loadTimesheets]);

  // Help Center article analytics — loaded when the Support report opens (views + 👍/👎).
  useEffect(() => {
      if (activeTab !== 'reports' || reportView !== 'support') return;
      let cancelled = false;
      (async () => {
          try {
              const token = await auth.currentUser?.getIdToken();
              const r = await fetch('/api/help/articles?scope=all', { headers: token ? { Authorization: `Bearer ${token}` } : {} });
              const d = await r.json();
              if (!cancelled) setHelpArticles(Array.isArray(d?.articles) ? d.articles : []);
          } catch { if (!cancelled) setHelpArticles([]); }
      })();
      return () => { cancelled = true; };
  }, [activeTab, reportView]);

  // Support analytics — computed once when the Support report opens (reads conversations
  // + their messages). Volume/first-response need message timestamps, so it's a one-shot
  // fetch rather than a live listener.
  useEffect(() => {
      if (activeTab !== 'reports' || reportView !== 'support') return;
      let cancelled = false;
      (async () => {
          setSupportStatsLoading(true);
          try {
              const convSnap = await getDocs(collection(db, 'conversations'));
              let total = 0, resolved = 0, needsReply = 0, csatUp = 0, csatDown = 0;
              const firstResponses: number[] = [];
              const weekly: Record<string, { convs: number; msgs: number }> = {};
              const weekKey = (iso: string) => { const d = new Date(iso); const day = (d.getDay() + 6) % 7; const mon = new Date(d); mon.setDate(d.getDate() - day); mon.setHours(0, 0, 0, 0); return mon.toISOString().split('T')[0]; };
              const bump = (wk: string, k: 'convs' | 'msgs') => { (weekly[wk] ||= { convs: 0, msgs: 0 })[k]++; };

              for (const cd of convSnap.docs) {
                  const c = cd.data() as any;
                  total++;
                  if (c.status === 'closed') resolved++;
                  if (c.lastSenderRole === 'user' && c.status !== 'closed') needsReply++;
                  if (c.csat === 'up') csatUp++; else if (c.csat === 'down') csatDown++;
                  const mSnap = await getDocs(collection(db, 'conversations', cd.id, 'messages'));
                  const msgs = mSnap.docs.map(d => d.data() as any).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
                  msgs.forEach(m => { if (m.createdAt) bump(weekKey(m.createdAt), 'msgs'); });
                  const firstUser = msgs.find(m => m.senderRole === 'user');
                  if (firstUser?.createdAt) {
                      bump(weekKey(firstUser.createdAt), 'convs');
                      const firstStaff = msgs.find(m => m.senderRole === 'staff' && (m.createdAt || '') > firstUser.createdAt);
                      if (firstStaff?.createdAt) firstResponses.push(new Date(firstStaff.createdAt).getTime() - new Date(firstUser.createdAt).getTime());
                  }
              }
              if (cancelled) return;
              firstResponses.sort((a, b) => a - b);
              const median = firstResponses.length ? firstResponses[Math.floor(firstResponses.length / 2)] : 0;
              const avg = firstResponses.length ? firstResponses.reduce((s, x) => s + x, 0) / firstResponses.length : 0;
              const weeks = Object.keys(weekly).sort().slice(-8).map(wk => ({
                  label: new Date(wk + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                  conversations: weekly[wk].convs,
                  messages: weekly[wk].msgs,
              }));
              setSupportStats({ total, resolved, needsReply, csatUp, csatDown, medianMs: median, avgMs: avg, responded: firstResponses.length, weeks });
          } catch (e) {
              console.warn('support analytics failed', e);
              if (!cancelled) setSupportStats(null);
          } finally {
              if (!cancelled) setSupportStatsLoading(false);
          }
      })();
      return () => { cancelled = true; };
  }, [activeTab, reportView]);

  // --- SUPPORT INBOX ---
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [convMessages, setConvMessages] = useState<ChatMessage[]>([]);
  const [chatLimit, setChatLimit] = useState(12);
  const [supportConfig, setSupportConfig] = useState<SupportConfig>({});
  const [showSupportSettings, setShowSupportSettings] = useState(false);
  const [cfgDraft, setCfgDraft] = useState<SupportConfig>({});
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [uploadingReplyImg, setUploadingReplyImg] = useState(false);
  const [convSearch, setConvSearch] = useState('');
  const [convFilter, setConvFilter] = useState<'needs' | 'open' | 'resolved' | 'all'>('needs');
  const [cannedReplies, setCannedReplies] = useState<CannedReply[]>([]);
  const [showCanned, setShowCanned] = useState(false);
  const [showStaffEmoji, setShowStaffEmoji] = useState(false);
  const [newCanTitle, setNewCanTitle] = useState('');
  const [newCanBody, setNewCanBody] = useState('');
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [historyMsgId, setHistoryMsgId] = useState<string | null>(null);
  const [notes, setNotes] = useState<ChatNote[]>([]);
  const [noteText, setNoteText] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [chatNow, setChatNow] = useState(Date.now());
  const [showSnooze, setShowSnooze] = useState(false);
  const [showNewChat, setShowNewChat] = useState(false);
  const [newChatSearch, setNewChatSearch] = useState('');
  const chatEndRef = useRef<HTMLDivElement>(null);
  const replyFileRef = useRef<HTMLInputElement>(null);
  const staffTypeRef = useRef(0);

  // Tick while a conversation is open so the customer's "typing…" indicator self-clears.
  useEffect(() => {
      if (activeTab !== 'support' || !selectedConvId) return;
      const id = setInterval(() => setChatNow(Date.now()), 2000);
      return () => clearInterval(id);
  }, [activeTab, selectedConvId]);

  const onReplyChange = (v: string) => {
      setReplyText(v);
      const t = Date.now();
      if (selectedConvId && t - staffTypeRef.current > 2500) { staffTypeRef.current = t; setTyping(selectedConvId, 'staff'); }
  };

  const snoozeFor = (hours: number | 'tomorrow') => {
      if (!selectedConvId) return;
      let until: Date;
      if (hours === 'tomorrow') { until = new Date(); until.setDate(until.getDate() + 1); until.setHours(8, 0, 0, 0); }
      else { until = new Date(Date.now() + hours * 3600000); }
      setSnooze(selectedConvId, until.toISOString());
      setShowSnooze(false);
  };

  const startProactiveChat = async (u: User) => {
      await ensureConversation(u);
      setSelectedConvId(u.id);
      setShowNewChat(false);
      setNewChatSearch('');
  };

  const isSupportAdmin = currentUser?.role === Role.ADMIN || currentUser?.role === Role.SUPER_ADMIN;
  const openSupportSettings = () => {
      setCfgDraft({ awayEnabled: false, awayMessage: "Thanks for reaching out! Our team is away right now — we'll reply as soon as we're back.", openDays: [1, 2, 3, 4, 5], openHour: 9, closeHour: 17, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, ...supportConfig });
      setShowSupportSettings(true);
  };
  const saveSupportSettings = async () => { await saveSupportConfig(cfgDraft); setShowSupportSettings(false); };
  const toggleCfgDay = (d: number) => setCfgDraft(prev => {
      const days = new Set(prev.openDays || []);
      days.has(d) ? days.delete(d) : days.add(d);
      return { ...prev, openDays: Array.from(days).sort() };
  });

  // Live conversations on the Support tab AND the Dashboard (the dashboard shows an
  // unread-chat alert). Canned replies + support config are only needed on Support.
  useEffect(() => {
      if (activeTab !== 'support' && activeTab !== 'dashboard') return;
      const unsubConv = subscribeAllConversations(setConversations);
      if (activeTab !== 'support') return () => { unsubConv(); };
      const unsubCanned = subscribeCannedReplies(setCannedReplies);
      const unsubCfg = subscribeSupportConfig(setSupportConfig);
      return () => { unsubConv(); unsubCanned(); unsubCfg(); };
  }, [activeTab]);

  // Live internal notes for the open conversation; reset per-conversation view state.
  useEffect(() => {
      setEditingMsgId(null);
      setHistoryMsgId(null);
      setChatLimit(12);
      if (!selectedConvId) { setNotes([]); return; }
      const unsub = subscribeNotes(selectedConvId, setNotes);
      return () => unsub();
  }, [selectedConvId]);

  // Live messages (most recent `chatLimit`; "Load earlier" raises it).
  useEffect(() => {
      if (!selectedConvId) { setConvMessages([]); return; }
      const unsub = subscribeMessages(selectedConvId, chatLimit, setConvMessages);
      markStaffRead(selectedConvId);
      return () => unsub();
  }, [selectedConvId, chatLimit]);

  // Scroll to bottom on a NEW message (last id changes) — not when loading earlier.
  const chatLastId = convMessages[convMessages.length - 1]?.id;
  useEffect(() => {
      if (selectedConvId && convMessages.length) markStaffRead(selectedConvId);
      chatEndRef.current?.scrollIntoView({ block: 'end' });
  }, [chatLastId, selectedConvId]);

  const sendReply = async () => {
      const body = replyText.trim();
      if (!body || !selectedConvId || sendingReply) return;
      setSendingReply(true);
      setReplyText('');
      try {
          await sendStaffMessage(selectedConvId, { id: currentUser?.id || '', name: currentUser?.name, avatar: currentUser?.photoURL }, body);
      }
      catch (e) { console.warn('reply failed', e); setReplyText(body); }
      finally { setSendingReply(false); }
  };

  const onPickReplyImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !file.type.startsWith('image/') || !selectedConvId || uploadingReplyImg) return;
      setUploadingReplyImg(true);
      try {
          const url = await uploadChatImage(selectedConvId, file);
          await sendStaffMessage(selectedConvId, { id: currentUser?.id || '', name: currentUser?.name, avatar: currentUser?.photoURL }, '', url);
      } catch (err) { console.warn('reply image failed', err); alert('Could not send that image. Please try again.'); }
      finally { setUploadingReplyImg(false); }
  };

  // Email the conversation transcript to the customer via the server (SES).
  const emailTranscript = async () => {
      const conv = conversations.find(c => c.id === selectedConvId) || null;
      const u = selectedConvId ? users.find(x => x.id === selectedConvId) : null;
      const email = conv?.userEmail || u?.email;
      if (!email) { alert('No email on file for this customer.'); return; }
      const fmt = (iso?: string) => { if (!iso) return ''; try { return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
      const lines = convMessages.map(m => `[${fmt(m.createdAt)}] ${m.senderRole === 'staff' ? 'CaterTots' : (m.senderName || 'You')}: ${m.imageUrl ? '[photo] ' : ''}${m.text || ''}`);
      try {
          const token = await auth.currentUser?.getIdToken();
          const resp = await fetch('/api/support/transcript', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
              body: JSON.stringify({ to: email, name: conv?.userName || '', lines }),
          });
          const data = await resp.json().catch(() => ({}));
          if (data.configured === false) { alert('Email isn’t configured on the server yet.'); return; }
          if (resp.ok && data.ok) alert(`Transcript emailed to ${email}.`);
          else alert(data.error || 'Could not send the transcript.');
      } catch (e) { alert('Could not send the transcript.'); }
  };

  const insertCanned = (body: string) => { setReplyText(prev => (prev.trim() ? `${prev.trim()} ${body}` : body)); setShowCanned(false); };
  const saveCanned = async () => { await addCannedReply(newCanTitle, newCanBody); setNewCanTitle(''); setNewCanBody(''); };

  const startEditMsg = (m: ChatMessage) => { setEditingMsgId(m.id); setEditingText(m.text || ''); };
  const saveEditMsg = async (m: ChatMessage) => {
      const body = editingText.trim();
      setEditingMsgId(null);
      if (!body || body === m.text || !selectedConvId) return;
      try { await editMessage(selectedConvId, m.id, body, m.text || ''); } catch (e) { console.warn('edit failed', e); }
  };
  const saveNote = async () => {
      const body = noteText.trim();
      if (!body || !selectedConvId) return;
      setNoteText('');
      try { await addNote(selectedConvId, { id: currentUser?.id || '', name: currentUser?.name }, body); } catch (e) { console.warn('note failed', e); }
  };

  const dashboardStats = useMemo(() => {
      // Stats Logic
      const now = new Date();
      const todayStr = now.toISOString().split('T')[0];
      const tomorrow = new Date(now);
      tomorrow.setDate(tomorrow.getDate() + 1);
      const tomorrowStr = tomorrow.toISOString().split('T')[0];
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

      const validOrders = orders.filter(o => o.status !== 'cancelled');
      const validBulkOrders = bulkOrders.filter(o => o.status !== 'cancelled');

      // 1. Time-based Filters
      const monthOrders = validOrders.filter(o => new Date(o.date) >= startOfMonth);
      const todayOrders = validOrders.filter(o => o.date === todayStr);
      const tomorrowOrders = validOrders.filter(o => o.date === tomorrowStr);
      
      const monthBulkOrders = validBulkOrders.filter(o => new Date(o.date) >= startOfMonth);
      const todayBulkOrders = validBulkOrders.filter(o => o.date === todayStr);
      const tomorrowBulkOrders = validBulkOrders.filter(o => o.date === tomorrowStr);

      // Revenue Metrics
      const indRevMonth = monthOrders.reduce((acc, o) => acc + o.totalPrice, 0);
      const bulkRevMonth = monthBulkOrders.reduce((acc, o) => acc + o.totalPrice, 0);
      const totalRevenueMonth = indRevMonth + bulkRevMonth;

      const indOrderCountToday = todayOrders.length;
      const bulkOrderCountToday = todayBulkOrders.length; 
      const totalOrdersToday = indOrderCountToday + bulkOrderCountToday;

      // 5. Chart Data (Last 7 Days)
      const chartData = [];
      for (let i = 6; i >= 0; i--) {
          const d = new Date();
          d.setDate(d.getDate() - i);
          const dStr = d.toISOString().split('T')[0];
          
          const dayIndOrders = validOrders.filter(o => o.date === dStr);
          const dayBulkOrders = validBulkOrders.filter(o => o.date === dStr);
          
          const dailyRevenue = dayIndOrders.reduce((a, o) => a + o.totalPrice, 0) + dayBulkOrders.reduce((a, o) => a + o.totalPrice, 0);
          
          chartData.push({
              name: d.toLocaleDateString('en-US', { weekday: 'short' }),
              revenue: dailyRevenue,
              count: dayIndOrders.length + dayBulkOrders.length
          });
      }

      // 6. Recent Activity (Mix of latest orders)
      const recentActivity = [...validOrders].sort((a,b) => (b.createdAt || '').localeCompare(a.createdAt || '')).slice(0, 5);

      return {
          totalRevenueMonth,
          totalOrdersToday,
          chartData,
          recentActivity,
          activeSchoolCount: new Set([...monthOrders.map(o => o.schoolId), ...monthBulkOrders.map(o => o.schoolId)]).size
      };
  }, [orders, bulkOrders]);

  const plannerDays = useMemo(() => {
    const days = [];
    const year = currentPlannerMonth.getFullYear();
    const month = currentPlannerMonth.getMonth();
    const date = new Date(year, month, 1);
    while (date.getMonth() === month) {
        if (date.getDay() !== 0 && date.getDay() !== 6) {
            days.push(new Date(date));
        }
        date.setDate(date.getDate() + 1);
    }
    return days;
  }, [currentPlannerMonth]);

  // PRE-PUBLISH ALLERGY COVERAGE: for the current menu context, find days where an
  // allergic student would have NO safe entrée. In GLOBAL we check every allergic kid
  // who eats the global menu that day (i.e. whose school hasn't overridden it); in a
  // school context we check that school's allergic kids against their effective menu.
  const allergyCoverage = useMemo(() => {
    const empty = { problems: [] as { dateStr: string; day: Date; students: { name: string; allergies: string[] }[] }[], checkedKids: 0 };
    if (menuContext === 'FAMILY_TRAY' || menuContext === 'EMERGENCY') return empty;
    const isGlobal = menuContext === 'GLOBAL';
    const allergicKids = users.flatMap(u => (u.students || []))
      .filter(s => (s.allergies || []).length > 0);
    const relevantKids = isGlobal ? allergicKids : allergicKids.filter(s => s.schoolId === menuContext);
    if (relevantKids.length === 0) return empty;

    const entreesOf = (ids: string[]) => ids.map(id => menuItems.find(i => i.id === id)).filter(i => i && i.category === 'entree') as MenuItem[];
    const problems: typeof empty.problems = [];
    for (const day of plannerDays) {
      const dateStr = formatDateKey(day);
      const globalItems = (menuSchedule[dateStr] || []) as string[];
      const dayKids: { name: string; allergies: string[] }[] = [];
      for (const kid of relevantKids) {
        const override = menuSchedule[`${dateStr}::${kid.schoolId}`] as string[] | undefined;
        const hasOverride = !!override && override.length > 0;
        if (isGlobal && hasOverride) continue; // covered by that school's own context
        const entrees = entreesOf(hasOverride && !isGlobal ? override! : globalItems);
        if (entrees.length === 0) continue; // no menu scheduled that day → not a gap
        if (!entrees.some(e => isItemSafe(kid.allergies, e))) dayKids.push({ name: kid.name || 'A student', allergies: kid.allergies });
      }
      if (dayKids.length) problems.push({ dateStr, day, students: dayKids });
    }
    return { problems, checkedKids: relevantKids.length };
  }, [menuContext, users, menuSchedule, menuItems, plannerDays]);


  const downloadTemplate = (type: 'menu') => {
      let headers = '';
      let example = '';
      headers = 'Name,Category,Price,Description,Tags';
      example = '\nCheese Pizza,entree,5.50,Classic cheese slice,Vegetarian';
      const blob = new Blob([headers + example], { type: 'text/csv' });
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${type}_template.csv`;
      a.click();
      window.URL.revokeObjectURL(url);
  };

  // --- ADMIN ORDER MANAGEMENT ---
  const [viewingOrdersUser, setViewingOrdersUser] = useState<User | null>(null);

  // Cancel any order from the back office and refund the full price to the
  // parent's wallet (admin cancellations are goodwill/operational, so no tiering).
  const adminCancelOrder = async (order: OrderDetail) => {
      if (order.status === 'cancelled') return;
      const owner = users.find(u => u.id === order.userId);
      const refund = order.status === 'confirmed' ? (order.totalPrice || 0) : 0;
      const msg = refund > 0
          ? `Cancel this order and refund $${refund.toFixed(2)} to ${owner?.name || 'the parent'}'s wallet?`
          : 'Cancel this order? No payment was taken, so no refund is issued.';
      if (!window.confirm(msg)) return;
      try {
          await updateDoc(doc(db, 'orders', order.id), { status: 'cancelled', refundAmount: refund });
          if (refund > 0 && owner) {
              await updateDoc(doc(db, 'users', owner.id), { creditBalance: (owner.creditBalance || 0) + refund });
              await addDoc(collection(db, 'transactions'), {
                  date: new Date().toISOString(), type: 'REFUND', amount: refund, userId: owner.id,
                  userName: owner.name, userRole: owner.role, description: 'Refund — cancelled by admin', performedBy: 'Admin',
              });
          }
      } catch (e) {
          console.error('Admin cancel failed', e);
          alert('Failed to cancel the order.');
      }
  };

  // Flattened, label-ready order rows for the Orders report (filtered by the controls).
  const orderRows = useMemo<OrderRow[]>(() => {
      const idx: Record<string, { name: string; grade: string; allergies: string[]; schoolId: string; schoolName: string; parentName: string; parentEmail: string; parentPhone: string }> = {};
      users.forEach(u => (u.students || []).forEach(s => {
          idx[s.id] = {
              name: s.name || 'Student', grade: s.grade || '', allergies: s.allergies || [],
              schoolId: s.schoolId, schoolName: s.schoolName || schools.find(x => x.id === s.schoolId)?.name || '',
              parentName: u.name || '', parentEmail: u.email || '', parentPhone: u.phone || '',
          };
      }));
      const nameById = (id?: string) => (id ? menuItems.find(i => i.id === id)?.name || '' : '');
      return orders.filter(o => {
          if (orderStart && o.date < orderStart) return false;
          if (orderEnd && o.date > orderEnd) return false;
          const statusOk = orderStatusFilter === 'all' ? true
              : orderStatusFilter === 'active' ? o.status !== 'cancelled'
              : o.status === orderStatusFilter;
          if (!statusOk) return false;
          if (orderSchoolFilter !== 'all' && (idx[o.studentId]?.schoolId || o.schoolId) !== orderSchoolFilter) return false;
          return true;
      }).map(o => {
          const s = idx[o.studentId];
          return {
              id: o.id, date: o.date,
              studentName: s?.name || 'Student', grade: s?.grade || '',
              schoolName: s?.schoolName || schools.find(x => x.id === o.schoolId)?.name || '',
              entree: `${o.entreeName || nameById(o.entreeId) || 'Meal'}${(() => { const u = itemOptionLabels(menuItems.find(i => i.id === o.entreeId), (o.selectedOptions?.[o.entreeId]) || []); return u.length ? ` · ${u.join(', ')}` : ''; })()}`,
              sides: (o.sideIds || []).map(nameById).filter(Boolean).join(', '),
              drink: nameById(o.drinkId),
              treat: o.birthdayTreatId ? nameById(o.birthdayTreatId) : '',
              portion: o.portionSize,
              allergies: (s?.allergies || []).join(', '),
              notes: o.notes || '',
              parentName: s?.parentName || '', parentEmail: s?.parentEmail || '', parentPhone: s?.parentPhone || '',
              status: o.status, totalPrice: o.totalPrice,
              labelQueuedAt: o.labelQueuedAt, labelJobId: o.labelJobId,
          };
      });
  }, [orders, users, schools, menuItems, orderStart, orderEnd, orderStatusFilter, orderSchoolFilter]);

  const sortedOrderRows = useMemo<OrderRow[]>(() => {
      const q = orderSearch.trim().toLowerCase();
      const filtered = q ? orderRows.filter(r =>
          r.studentName.toLowerCase().includes(q) || r.parentName.toLowerCase().includes(q) ||
          r.schoolName.toLowerCase().includes(q) || r.entree.toLowerCase().includes(q)
      ) : orderRows;
      const { key, dir } = orderSort;
      const val = (r: OrderRow) => key === 'student' ? r.studentName : key === 'school' ? r.schoolName
          : key === 'entree' ? r.entree : key === 'portion' ? r.portion : key === 'status' ? r.status : r.date;
      return [...filtered].sort((a, b) => {
          const cmp = String(val(a)).localeCompare(String(val(b)));
          return dir === 'asc' ? cmp : -cmp;
      });
  }, [orderRows, orderSearch, orderSort]);

  // --- KITCHEN PRODUCTION SHEET (Reports → Production) ---
  // Uses the shared Reports date range (orderStart/orderEnd) + school filter. Totals are
  // aggregated across the range; the pack list is grouped by service date.
  type KitchenChild = { id: string; date: string; studentName: string; grade: string; schoolId: string; schoolName: string; portion: PortionSize; entree: string; sides: string[]; drink: string; tray: string; treat: string; allergies: string[]; notes: string; allergySafe: boolean };
  const kitchenData = useMemo(() => {
      const studentIdx: Record<string, { name: string; grade: string; allergies: string[]; schoolId: string; schoolName: string }> = {};
      users.forEach(u => (u.students || []).forEach(s => {
          studentIdx[s.id] = { name: s.name || 'Student', grade: s.grade || '', allergies: s.allergies || [], schoolId: s.schoolId, schoolName: s.schoolName || schools.find(x => x.id === s.schoolId)?.name || '' };
      }));
      const item = (id?: string) => (id ? menuItems.find(i => i.id === id) : undefined);
      const schoolNameById = (id?: string) => schools.find(x => x.id === id)?.name || users.find(u => u.id === id)?.schoolName || (id || 'School');
      const inRange = (d: string) => (!orderStart || d >= orderStart) && (!orderEnd || d <= orderEnd);
      const inScope = (schoolId?: string) => orderSchoolFilter === 'all' || schoolId === orderSchoolFilter;

      const totals: Record<string, { name: string; category: string; regular: number; junior: number; super: number }> = {};
      const addTotal = (id: string | undefined, portion: PortionSize, qty: number) => {
          const it = item(id); if (!it || !id) return;
          if (!totals[id]) totals[id] = { name: it.name, category: it.category, regular: 0, junior: 0, super: 0 };
          if (portion === 'Junior') totals[id].junior += qty; else if (portion === 'Super') totals[id].super += qty; else totals[id].regular += qty;
      };
      const upgrades: Record<string, number> = {};
      const addUpgrades = (id: string | undefined, selIds?: string[]) => {
          const it = item(id); if (!it) return;
          (it.options || []).filter(o => (selIds || []).includes(o.id)).forEach(o => { upgrades[o.label] = (upgrades[o.label] || 0) + 1; });
      };

      const childOrders: KitchenChild[] = [];
      orders.forEach(o => {
          if (!inRange(o.date) || o.status !== 'confirmed') return;
          const s = studentIdx[o.studentId];
          const schoolId = s?.schoolId || o.schoolId;
          if (!inScope(schoolId)) return;
          const portion: PortionSize = o.portionSize === 'Junior' ? 'Junior' : o.portionSize === 'Super' ? 'Super' : 'Regular';
          if (o.entreeId) addTotal(o.entreeId, portion, 1);
          (o.sideIds || []).forEach(sid => addTotal(sid, portion, 1));
          if (o.drinkId) addTotal(o.drinkId, portion, 1);
          if (o.familyTrayId) addTotal(o.familyTrayId, 'Regular', 1);
          if (o.birthdayTreatId) addTotal(o.birthdayTreatId, portion, 1);
          const sel = o.selectedOptions || {};
          [o.entreeId, ...(o.sideIds || []), o.drinkId, o.familyTrayId].forEach(id => addUpgrades(id || undefined, id ? sel[id] : undefined));
          const upLabels = itemOptionLabels(item(o.entreeId), sel[o.entreeId || ''] || []);
          childOrders.push({
              id: o.id,
              date: o.date,
              studentName: s?.name || 'Student',
              grade: s?.grade || '',
              schoolId, schoolName: s?.schoolName || schoolNameById(schoolId),
              portion,
              entree: `${o.entreeName || item(o.entreeId)?.name || (o.allergySafeRequest ? 'Allergy-safe meal' : 'Meal')}${upLabels.length ? ` · ${upLabels.join(', ')}` : ''}`,
              sides: (o.sideIds || []).map(id => item(id)?.name || '').filter(Boolean),
              drink: item(o.drinkId)?.name || '',
              tray: item(o.familyTrayId)?.name || '',
              treat: item(o.birthdayTreatId)?.name || '',
              allergies: s?.allergies || [],
              notes: o.notes || '',
              allergySafe: !!o.allergySafeRequest,
          });
      });

      let bulkCount = 0;
      (bulkOrders || []).forEach(b => {
          if (!inRange(b.date) || b.status !== 'confirmed' || !inScope(b.schoolId)) return;
          (b.items || []).forEach(bi => { addTotal(bi.itemId, bi.portionSize === 'Junior' ? 'Junior' : bi.portionSize === 'Super' ? 'Super' : 'Regular', bi.quantity); bulkCount += bi.quantity; });
      });

      const cats: [string, string][] = [['entree', 'Entrées'], ['side', 'Sides'], ['snack', 'Snacks'], ['drink', 'Drinks'], ['family_tray', 'Family Trays'], ['condiment', 'Condiments']];
      const totalsByCat = cats.map(([cat, label]) => ({
          label,
          rows: Object.entries(totals).filter(([, t]) => t.category === cat).map(([id, t]) => ({ id, ...t })).sort((a, b) => a.name.localeCompare(b.name)),
      })).filter(g => g.rows.length > 0);

      // Pack list grouped by service date (then school + name within each date).
      const byDate: Record<string, KitchenChild[]> = {};
      childOrders.forEach(c => { if (!byDate[c.date]) byDate[c.date] = []; byDate[c.date].push(c); });
      Object.values(byDate).forEach((list: KitchenChild[]) => list.sort((a, b) => a.schoolName.localeCompare(b.schoolName) || a.studentName.localeCompare(b.studentName)));
      const dates = Object.keys(byDate).sort();

      const allergyKids = childOrders.filter(c => c.allergySafe || c.allergies.length > 0);
      return { totalsByCat, upgrades, byDate, dates, bulkCount, allergyKids, childCount: childOrders.length };
  }, [orders, bulkOrders, users, schools, menuItems, orderStart, orderEnd, orderSchoolFilter]);

  // --- BUSINESS DASHBOARD (Reports → Business) ---
  const businessStats = useMemo(() => {
      const now = new Date();
      const monthPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      const settled = orders.filter(o => o.status === 'confirmed' || o.status === 'delivered');
      const bulkSettled = (bulkOrders || []).filter(b => b.status === 'confirmed');
      const sumPrice = (arr: { totalPrice?: number }[]) => arr.reduce((s, x) => s + (x.totalPrice || 0), 0);

      const revAll = sumPrice(settled) + sumPrice(bulkSettled);
      const revMonth = sumPrice(settled.filter(o => (o.date || '').startsWith(monthPrefix)))
          + sumPrice(bulkSettled.filter(b => (b.date || '').startsWith(monthPrefix)));
      const ordersMonth = settled.filter(o => (o.date || '').startsWith(monthPrefix)).length;
      const activeMembers = users.reduce((n, u) => n + (u.students || []).filter(s => s.subscription?.status === 'active').length, 0);
      const walletLiability = users.reduce((s, u) => s + (u.creditBalance || 0), 0);
      const pointsOutstanding = users.reduce((s, u) => s + (u.points || 0), 0);
      const parents = users.filter(u => u.role === Role.PARENT).length;
      const couponRedemptions = (coupons || []).reduce((s, c) => s + (c.usedCount || 0), 0);

      // Revenue by week (Mon-start), last 8 weeks, by service date.
      const monday = (dateStr: string) => { const x = new Date(dateStr + 'T12:00:00'); const day = (x.getDay() + 6) % 7; x.setDate(x.getDate() - day); return x.toISOString().slice(0, 10); };
      const weeks: string[] = [];
      for (let i = 7; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i * 7); weeks.push(monday(d.toISOString().slice(0, 10))); }
      const rev: Record<string, number> = Object.fromEntries(weeks.map(w => [w, 0]));
      const add = (dateStr?: string, amt?: number) => { if (!dateStr) return; const w = monday(dateStr); if (w in rev) rev[w] += (amt || 0); };
      settled.forEach(o => add(o.date, o.totalPrice));
      bulkSettled.forEach(b => add(b.date, b.totalPrice));
      const weekly = weeks.map(w => ({ label: new Date(w + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), revenue: Math.round(rev[w] * 100) / 100 }));

      return { revAll, revMonth, ordersMonth, activeMembers, walletLiability, pointsOutstanding, parents, couponRedemptions, weekly };
  }, [orders, bulkOrders, users, coupons]);

  // Command-center metrics for the overhauled dashboard: confirmed-revenue trend,
  // today/tomorrow service load, A/R + overdue, allergy prep, MRR, top schools, and a
  // unified recent-activity feed. Confirmed-only (never counts pending) so the numbers
  // mean money/meals that are actually real.
  const cmd = useMemo(() => {
      const now = new Date();
      const todayStr = now.toISOString().slice(0, 10);
      const tmr = new Date(now); tmr.setDate(tmr.getDate() + 1);
      const tomorrowStr = tmr.toISOString().slice(0, 10);
      const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const monthPrefix = ym(now);
      const prevPrefix = ym(new Date(now.getFullYear(), now.getMonth() - 1, 1));

      const settled = orders.filter(o => o.status === 'confirmed' || o.status === 'delivered');
      const bulkSettled = bulkOrders.filter(b => b.status === 'confirmed');
      const sum = (arr: { totalPrice?: number }[]) => arr.reduce((s, x) => s + (x.totalPrice || 0), 0);
      const bulkMeals = (arr: any[]) => arr.reduce((s, b) => s + (b.items || []).reduce((a: number, i: any) => a + (Number(i.quantity) || 0), 0), 0);

      const revMonth = sum(settled.filter(o => (o.date || '').startsWith(monthPrefix))) + sum(bulkSettled.filter(b => (b.date || '').startsWith(monthPrefix)));
      const revPrev = sum(settled.filter(o => (o.date || '').startsWith(prevPrefix))) + sum(bulkSettled.filter(b => (b.date || '').startsWith(prevPrefix)));
      const revTrend = revPrev > 0 ? ((revMonth - revPrev) / revPrev) * 100 : (revMonth > 0 ? 100 : 0);
      const ordersMonth = settled.filter(o => (o.date || '').startsWith(monthPrefix)).length + bulkSettled.filter(b => (b.date || '').startsWith(monthPrefix)).length;
      const aov = ordersMonth > 0 ? revMonth / ordersMonth : 0;

      const parentToday = settled.filter(o => o.date === todayStr);
      const bulkTodayMeals = bulkMeals(bulkSettled.filter(b => b.date === todayStr));
      const parentTmr = settled.filter(o => o.date === tomorrowStr);
      const bulkTmrMeals = bulkMeals(bulkSettled.filter(b => b.date === tomorrowStr));

      const invoiced = bulkOrders.filter(b => b.status === 'confirmed' && b.paymentStatus === 'invoiced');
      const arTotal = sum(invoiced);
      const overdue = invoiced.filter(b => b.dueDate && new Date(b.dueDate) < now);
      const overdueTotal = sum(overdue);
      const allergyAhead = settled.filter(o => (o as any).allergySafeRequest && (o.date || '') >= todayStr).length;

      let mrr = 0;
      users.forEach(u => (u.students || []).forEach(s => { if (s.subscription?.status === 'active') mrr += s.subscription.plan === 'annual' ? (1500 / 12) : MEMBERSHIP_MONTHLY_PRICE; }));
      mrr = Math.round(mrr * 100) / 100;

      const bySchool: Record<string, number> = {};
      [...settled, ...bulkSettled].forEach(o => { if (!o.schoolId) return; bySchool[o.schoolId] = (bySchool[o.schoolId] || 0) + (o.totalPrice || 0); });
      const nameOf = (id: string) => users.find(u => u.id === id)?.schoolName || users.find(u => u.id === id)?.name || 'School';
      const topSchools = Object.entries(bySchool).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([id, rev]) => ({ id, name: nameOf(id), rev: rev as number }));

      const recent = [
          ...settled.map(o => ({ id: o.id, date: o.date, amount: o.totalPrice || 0, kind: 'parent' as const, status: o.status, when: (o as any).paidAt || (o as any).createdAt || o.date })),
          ...bulkSettled.map(b => ({ id: b.id, date: b.date, amount: b.totalPrice || 0, kind: 'school' as const, status: b.paymentStatus === 'invoiced' ? 'invoiced' : 'confirmed', when: (b as any).paidAt || (b as any).invoicedAt || (b as any).createdAt || b.date })),
      ].sort((a, b) => String(b.when).localeCompare(String(a.when))).slice(0, 8);

      return {
          revMonth, revPrev, revTrend, ordersMonth, aov,
          mealsToday: parentToday.length + bulkTodayMeals, parentTodayCount: parentToday.length, bulkTodayMeals,
          mealsTomorrow: parentTmr.length + bulkTmrMeals, parentTmrCount: parentTmr.length, bulkTmrMeals,
          arTotal, overdueCount: overdue.length, overdueTotal, allergyAhead, mrr, topSchools, recent,
      };
  }, [orders, bulkOrders, users]);

  // Jump from a dashboard tile to the relevant admin tab/report sub-view.
  const goTo = (tab: AdminTab, rv?: typeof reportView, fin?: 'overview' | 'receivables' | 'invoicing') => {
      onSetActiveTab?.(tab);
      if (rv) setReportView(rv);
      if (fin) setFinTab(fin);
  };
  const [dashRange, setDashRange] = useState<'7d' | '8wk'>('7d');

  const exportKitchenCSV = () => {
      const rows: string[][] = [['Date', 'School', 'Student', 'Grade', 'Portion', 'Entree', 'Sides', 'Drink', 'Family Tray', 'Birthday Treat', 'Allergies', 'Notes']];
      kitchenData.dates.forEach(date => kitchenData.byDate[date].forEach(c => {
          rows.push([date, c.schoolName, c.studentName, c.grade, c.portion, c.entree, c.sides.join('; '), c.drink, c.tray, c.treat, c.allergies.join('; '), c.notes]);
      }));
      const csv = rows.map(r => r.map(f => `"${String(f).replace(/"/g, '""')}"`).join(',')).join('\n');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `production-${orderStart}_to_${orderEnd}.csv`; a.click();
      URL.revokeObjectURL(url);
  };

  const toggleOrderSort = (key: OrderSortKey) =>
      setOrderSort(prev => ({ key, dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc' }));

  const exportOrdersCSV = () => {
      const esc = (c: string) => `"${String(c ?? '').replace(/"/g, '""')}"`;
      const header = ['Date', 'Student', 'Grade', 'School', 'Entree', 'Sides', 'Drink', 'Portion', 'Allergies', 'Notes', 'Parent', 'Email', 'Phone', 'Status'];
      const lines = sortedOrderRows.map(r => [r.date, r.studentName, r.grade, r.schoolName, r.entree, r.sides, r.drink, r.portion, r.allergies, r.notes, r.parentName, r.parentEmail, r.parentPhone, r.status].map(esc).join(','));
      const csv = [header.map(esc).join(','), ...lines].join('\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `orders-${orderStart}-to-${orderEnd}.csv`;
      a.click();
      URL.revokeObjectURL(url);
  };

  // Plan B for when Zapier is down: print one meal label per order from the browser.
  // Manual fallback labels — printed straight from the browser to the Brother
  // QL-820NWB if the Pi/automation is ever down. Matches the Pi label design:
  // DK-1201 (90mm x 29mm landscape) — mirrors the Pi label design: a branded
  // "Catertots.com" spine on the left, the meal stack in the middle, and a feedback
  // QR + "Scan for nutrition facts" on the right; a school header card tops each run.
  const printOrderLabels = () => {
      const he = (s: string) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
      const dateLabel = (d: string) => new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
      const origin = (typeof window !== 'undefined' && window.location.origin) || '';
      const qrSrc = (id: string) => `https://api.qrserver.com/v1/create-qr-code/?margin=0&size=240x240&data=${encodeURIComponent(`${origin}/?f=${id}`)}`;

      // Group by school + delivery date so each run gets its own header + count.
      const groups = new Map<string, { school: string; date: string; rows: OrderRow[] }>();
      for (const r of sortedOrderRows) {
          const key = `${r.schoolName}__${r.date}`;
          if (!groups.has(key)) groups.set(key, { school: r.schoolName, date: r.date, rows: [] });
          groups.get(key)!.rows.push(r);
      }

      let body = '';
      for (const g of groups.values()) {
          const dateStr = dateLabel(g.date);
          body += `<div class="card header"><div class="school">${he(g.school || 'School')}</div><div class="meta">${he(dateStr)} &bull; ${g.rows.length} lunch${g.rows.length === 1 ? '' : 'es'}</div></div>`;
          for (const r of g.rows) {
              const sub = [r.schoolName, r.grade ? `Grade ${r.grade}` : ''].filter(Boolean).join(' · ');
              const sideParts = [
                  ...(r.sides ? r.sides.split(',').map(s => s.trim()).filter(Boolean) : []),
                  ...(r.drink ? [r.drink] : []),
              ];
              const sidesLine = sideParts.join(' · ');
              body += `<div class="card label">
                  <div class="spine"><span>Catertots.com</span></div>
                  <div class="body">
                      <div class="date">${he(dateStr)}</div>
                      <div class="name">${he(r.studentName)}</div>
                      ${sub ? `<div class="sub">${he(sub)}</div>` : ''}
                      <div class="meal">${he(r.entree)}</div>
                      ${sidesLine ? `<div class="sides">${he(sidesLine)}</div>` : ''}
                      <div class="chip">${he(r.portion || 'Regular')}</div>
                  </div>
                  <div class="qr"><img src="${qrSrc(r.id)}" alt="" /><div class="cap">Scan for nutrition facts</div></div>
              </div>`;
          }
      }

      const win = window.open('', '_blank');
      if (!win) { alert('Please allow pop-ups to print labels.'); return; }
      win.document.write(`<!doctype html><html><head><title>Meal Labels (${sortedOrderRows.length})</title>
          <link href="https://fonts.googleapis.com/css2?family=Outfit:wght@400;600;700;800;900&display=swap" rel="stylesheet">
          <style>
              @page { size: 90mm 29mm; margin: 0; }
              * { box-sizing: border-box; font-family: 'Outfit', -apple-system, Segoe UI, Roboto, sans-serif; }
              html, body { margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
              .card { width: 90mm; height: 29mm; overflow: hidden; page-break-after: always; }
              .card:last-child { page-break-after: auto; }
              /* School header / divider card — inverted, tops each school's run. */
              .header { background: #000; color: #fff; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 1.5mm 4mm; }
              .header .school { font-weight: 900; font-size: 19pt; line-height: 1.02; text-transform: uppercase; }
              .header .meta { font-size: 10pt; font-weight: 600; margin-top: 1.5mm; }
              /* Lunch label: spine | body | QR */
              .label { display: flex; flex-direction: row; align-items: stretch; }
              .spine { width: 6mm; background: #000; color: #fff; display: flex; align-items: center; justify-content: center; flex: none; }
              .spine span { writing-mode: vertical-rl; transform: rotate(180deg); font-weight: 800; font-size: 8.5pt; letter-spacing: .01em; white-space: nowrap; }
              .body { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 1mm 2mm; overflow: hidden; }
              .body .date { font-weight: 800; font-size: 8.5pt; }
              .body .name { font-weight: 900; font-size: 19pt; line-height: 1.0; margin: 0.3mm 0; max-width: 100%; }
              .body .sub { font-size: 8pt; font-weight: 600; }
              .body .meal { font-weight: 800; font-size: 12pt; margin-top: 0.6mm; line-height: 1.0; }
              .body .sides { font-size: 8pt; font-weight: 600; margin-top: 0.5mm; }
              .body .chip { margin-top: 1.4mm; background: #000; color: #fff; font-weight: 900; font-size: 8.5pt; letter-spacing: .04em; text-transform: uppercase; padding: 0.8mm 3mm; border-radius: 4mm; }
              /* QR + caption */
              .qr { flex: none; width: 23mm; display: flex; flex-direction: column; align-items: center; justify-content: center; padding-right: 1.5mm; }
              .qr img { width: 18mm; height: 18mm; display: block; }
              .qr .cap { font-size: 5.5pt; font-weight: 800; text-transform: uppercase; letter-spacing: .02em; text-align: center; line-height: 1.05; margin-top: 0.8mm; }
          </style></head><body>
          ${body || '<p style="padding:12px">No orders match the current filters.</p>'}
          <script>
            window.onload = function(){
              var imgs = Array.prototype.slice.call(document.images);
              var pending = imgs.filter(function(i){ return !i.complete; }).length;
              var done = false;
              function go(){ if (done) return; done = true; setTimeout(function(){ window.print(); }, 200); }
              if (pending === 0) { go(); return; }
              imgs.forEach(function(i){
                i.addEventListener('load', function(){ if (--pending <= 0) go(); });
                i.addEventListener('error', function(){ if (--pending <= 0) go(); });
              });
              setTimeout(go, 3500); // safety net if a QR is slow
            };
          </script>
          </body></html>`);
      win.document.close();
  };

  const toggleOrderMonth = (key: string) => setExpandedOrderMonths(prev => {
      const next = new Set(prev);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
  });

  // Only topItems is consumed (the dashboard "popular items" strip). The old
  // revenue/orders/chart fields were leftovers from a removed Activity report.
  const reportData = useMemo(() => {
      const start = new Date(reportStartDate);
      const end = new Date(reportEndDate);
      end.setHours(23, 59, 59, 999);

      const filteredOrders = orders.filter(o => {
          const d = new Date(o.date);
          return d >= start && d <= end && o.status !== 'cancelled';
      });

      const itemCounts: Record<string, number> = {};
      filteredOrders.forEach(o => {
          if (o.entreeId) itemCounts[o.entreeId] = (itemCounts[o.entreeId] || 0) + 1;
      });

      const topItems = Object.entries(itemCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 5)
          .map(([id, count]) => {
              const item = menuItems.find(i => i.id === id);
              return { name: item?.name || 'Unknown', count, category: item?.category };
          });

      return { topItems };
  }, [orders, reportStartDate, reportEndDate, menuItems]);

  const feedbackData = useMemo(() => {
      // ... (Feedback Logic Unchanged) ...
      const ratedOrders = orders.filter(o => o.rating || (o.itemRatings && Object.keys(o.itemRatings).length > 0));
      const totalRated = ratedOrders.length;
      let totalPositiveRatings = 0;
      let totalRatingsCount = 0;
      const itemRatings: Record<string, { liked: number, neutral: number, disliked: number, total: number }> = {};
      
      ratedOrders.forEach(o => {
          if (o.itemRatings) {
              Object.entries(o.itemRatings).forEach(([itemId, rating]) => {
                  if (!itemRatings[itemId]) itemRatings[itemId] = { liked: 0, neutral: 0, disliked: 0, total: 0 };
                  itemRatings[itemId].total++;
                  totalRatingsCount++;
                  if (rating === 'liked') { itemRatings[itemId].liked++; totalPositiveRatings++; }
                  else if (rating === 'neutral') itemRatings[itemId].neutral++;
                  else if (rating === 'disliked') itemRatings[itemId].disliked++;
              });
          } else if (o.rating) {
              const itemId = o.entreeId;
              if (itemId) {
                  if (!itemRatings[itemId]) itemRatings[itemId] = { liked: 0, neutral: 0, disliked: 0, total: 0 };
                  itemRatings[itemId].total++;
                  totalRatingsCount++;
                  if (o.rating === 'liked') { itemRatings[itemId].liked++; totalPositiveRatings++; }
                  else if (o.rating === 'neutral') itemRatings[itemId].neutral++;
                  else if (o.rating === 'disliked') itemRatings[itemId].disliked++;
              }
          }
      });

      // School feedback lives on bulk orders (keyed by the day's entrée).
      let bulkRatedCount = 0;
      bulkOrders.forEach(o => {
          if (!o.itemRatings || Object.keys(o.itemRatings).length === 0) return;
          bulkRatedCount++;
          Object.entries(o.itemRatings).forEach(([itemId, rating]) => {
              if (!itemRatings[itemId]) itemRatings[itemId] = { liked: 0, neutral: 0, disliked: 0, total: 0 };
              itemRatings[itemId].total++;
              totalRatingsCount++;
              if (rating === 'liked') { itemRatings[itemId].liked++; totalPositiveRatings++; }
              else if (rating === 'neutral') itemRatings[itemId].neutral++;
              else if (rating === 'disliked') itemRatings[itemId].disliked++;
          });
      });

      const happinessScore = totalRatingsCount > 0 ? Math.round((totalPositiveRatings / totalRatingsCount) * 100) : 0;
      const itemPerformance = Object.entries(itemRatings).map(([id, stats]) => {
          const item = menuItems.find(i => i.id === id);
          // Net score: % liked minus % disliked, so a divisive dish ranks below a calmly-liked one.
          const score = stats.total > 0 ? (stats.liked / stats.total) * 100 : 0;
          const net = stats.total > 0 ? ((stats.liked - stats.disliked) / stats.total) * 100 : 0;
          return {
              id,
              name: item?.name || 'Unknown Item',
              image: item?.image,
              category: item?.category || 'other',
              stats,
              score,
              net,
          };
      }).sort((a, b) => b.net - a.net || b.stats.total - a.stats.total);
      const recentFeedback = ratedOrders.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()).slice(0, 20);
      const mostLoved = itemPerformance[0];
      const needsWork = [...itemPerformance].reverse().find(i => i.stats.disliked > 0);
      return { happinessScore, itemPerformance, recentFeedback, totalRated: totalRated + bulkRatedCount, totalRatingsCount, mostLoved, needsWork };
  }, [orders, bulkOrders, menuItems]);

  // Every individual rating left for the selected dish — one row per voter (parent or
  // school) with their contact info, rating and the day they rated — for the detail table.
  const dishVoters = useMemo<DishVoter[]>(() => {
      if (!selectedDish) return [];
      const id = selectedDish.id;
      const rows: DishVoter[] = [];

      // Parent ratings — new per-item ratings, plus the legacy single rating on the entrée.
      orders.forEach(o => {
          const rating = o.itemRatings?.[id] || (o.rating && o.entreeId === id ? o.rating : undefined);
          if (!rating) return;
          const parent = (o.userId && users.find(u => u.id === o.userId)) || users.find(u => u.students?.some(s => s.id === o.studentId));
          const student = parent?.students?.find(s => s.id === o.studentId);
          rows.push({
              name: parent?.name || student?.name || 'Unknown parent',
              category: 'Parent',
              email: parent?.email || '',
              phone: parent?.phone || '',
              rating,
              date: o.date,
          });
      });

      // School ratings — left on bulk orders, keyed by the day's item.
      bulkOrders.forEach(o => {
          const rating = o.itemRatings?.[id];
          if (!rating) return;
          const school = schools.find(s => s.id === o.schoolId);
          const admin = users.find(u => u.role === Role.SCHOOL_ADMIN && (u.schoolCode === school?.code || u.schoolName === school?.name));
          rows.push({
              name: school?.name || 'Unknown school',
              category: 'School',
              email: admin?.email || '',
              phone: school?.phone || admin?.phone || '',
              rating,
              date: o.date,
          });
      });

      return rows;
  }, [selectedDish, orders, bulkOrders, users, schools]);

  const sortedDishVoters = useMemo<DishVoter[]>(() => {
      const rank: Record<MealRating, number> = { disliked: 0, neutral: 1, liked: 2 };
      const { key, dir } = dishSort;
      return [...dishVoters].sort((a, b) => {
          let cmp: number;
          if (key === 'rating') cmp = rank[a.rating] - rank[b.rating];
          else if (key === 'date') cmp = new Date(a.date).getTime() - new Date(b.date).getTime();
          else cmp = String(a[key] || '').localeCompare(String(b[key] || ''));
          return dir === 'asc' ? cmp : -cmp;
      });
  }, [dishVoters, dishSort]);

  const toggleDishSort = (key: typeof dishSort.key) =>
      setDishSort(prev => ({ key, dir: prev.key === key && prev.dir === 'asc' ? 'desc' : 'asc' }));

  // Search + rating filter applied on top of the sort, for the full-page table.
  const visibleDishVoters = useMemo<DishVoter[]>(() => {
      const q = dishVoterSearch.trim().toLowerCase();
      return sortedDishVoters.filter(v =>
          (dishRatingFilter === 'all' || v.rating === dishRatingFilter) &&
          (!q || v.name.toLowerCase().includes(q) || v.email.toLowerCase().includes(q) || v.phone.toLowerCase().includes(q))
      );
  }, [sortedDishVoters, dishVoterSearch, dishRatingFilter]);

  const exportDishVotersCSV = () => {
      const esc = (s: string) => `"${String(s ?? '').replace(/"/g, '""')}"`;
      const header = ['Name', 'Category', 'Email', 'Phone', 'Rating', 'Date'];
      const lines = visibleDishVoters.map(v => [v.name, v.category, v.email, v.phone, v.rating, v.date].map(esc).join(','));
      const csv = [header.map(esc).join(','), ...lines].join('\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8;' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${(selectedDish?.name || 'dish').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-feedback.csv`;
      a.click();
      URL.revokeObjectURL(url);
  };

  const creditLog = useMemo(() => {
      const logs = transactions.map(t => ({
          id: t.id,
          date: new Date(t.date),
          type: t.type,
          description: t.description || 'Balance Adjustment',
          user: t.userName || 'User',
          amount: `${t.amount > 0 ? '+' : ''}$${t.amount.toFixed(2)}`
      }));
      return logs.sort((a, b) => b.date.getTime() - a.date.getTime());
  }, [transactions]);




  const filteredDatabaseItems = useMemo(() => {
      return menuItems.filter(item => {
          const searchLower = databaseSearch.toLowerCase();
          const matchesSearch = (item?.name || '').toLowerCase().includes(searchLower) || 
                                (item?.description || '').toLowerCase().includes(searchLower);
          const matchesCategory = databaseCategory === 'ALL'
              ? true
              : databaseCategory === 'emergency'
                  ? !!item.isEmergency
                  : item.category === databaseCategory;
          return matchesSearch && matchesCategory;
      });
  }, [menuItems, databaseSearch, databaseCategory]);

  const handleSyncMenu = async () => {
      // Safety net: warn if publishing would leave an allergic student without a safe
      // entrée on some day (they'd otherwise have nothing to order).
      const probs = allergyCoverage.problems;
      if (probs.length > 0) {
          const days = probs.length;
          const kids = new Set(probs.flatMap(p => p.students.map(s => s.name))).size;
          const sample = probs.slice(0, 4).map(p => `• ${p.day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })} — ${p.students.length} student${p.students.length > 1 ? 's' : ''}`).join('\n');
          const ok = window.confirm(
              `⚠️ Allergy gap: ${days} day${days > 1 ? 's' : ''} leave ${kids} allergic student${kids > 1 ? 's' : ''} with no safe entrée.\n\n${sample}${probs.length > 4 ? `\n…and ${probs.length - 4} more` : ''}\n\nPublish anyway?`
          );
          if (!ok) return;
      }
      setIsSyncing(true);
      setIsPublished(false);
      await new Promise(r => setTimeout(r, 800));
      setIsSyncing(false);
      setIsPublished(true);

      // Reset published state after 3 seconds
      setTimeout(() => {
          setIsPublished(false);
      }, 3000);
  };

  const handleSaveTemplateAction = async () => {
      const templateDays = plannerDays.map(day => {
          const dateStr = formatDateKey(day);
          const globalItems = (menuSchedule[dateStr] || []) as string[];
          if (menuContext === 'GLOBAL') return { itemIds: globalItems };
          const schoolKey = `${dateStr}::${menuContext}`;
          const specificItems = (menuSchedule[schoolKey] || []) as string[];
          return { itemIds: specificItems.length > 0 ? specificItems : globalItems };
      });
      const itemCount = templateDays.reduce((acc, day) => acc + day.itemIds.length, 0);
      const templateData = {
          name: templateName,
          days: templateDays,
          itemCount: itemCount,
          sourceSchoolName: menuContext === 'GLOBAL' ? 'Global' : schools.find(s => s.id === menuContext)?.name,
          savedAt: new Date().toISOString()
      };
      try {
          await addDoc(collection(db, 'menu_templates'), templateData);
          setShowSaveTemplate(false);
          setTemplateName('');
          setShowTemplateLibrary(true);
      } catch (e) {
          console.error("Error saving template", e);
          alert("Failed to save template. Please check permissions.");
      }
  };

  const deleteTemplate = async (id: string) => {
      if(!window.confirm("Are you sure you want to delete this template?")) return;
      try {
          await deleteDoc(doc(db, 'menu_templates', id));
      } catch (e) {
          console.error("Error deleting template", e);
          alert("Failed to delete template.");
      }
  };

  const initiateRename = (t: MenuTemplate) => {
      setTemplateName(t.name);
      setEditingTemplateId(t.id);
      setShowRenameModal(true);
  };

  const handleRenameAction = async () => {
      if (!editingTemplateId || !templateName.trim()) return;
      try {
          await updateDoc(doc(db, 'menu_templates', editingTemplateId), { name: templateName });
          setShowRenameModal(false);
          setEditingTemplateId(null);
          setTemplateName('');
      } catch (e) {
          console.error("Error renaming", e);
          alert("Failed to rename template");
      }
  };

  const applyTemplate = (template: MenuTemplate) => {
      // Applying a template overwrites each day's menu — warn if paid orders already
      // sit on any of those days so we don't silently change what families bought.
      const schoolScoped = !['GLOBAL', 'FAMILY_TRAY', 'EMERGENCY'].includes(menuContext);
      const targetDates = plannerDays.filter((_, i) => i < template.days.length).map(formatDateKey);
      const affected = orders.filter(o =>
          o.status === 'confirmed' &&
          targetDates.includes(o.date) &&
          (!schoolScoped || o.schoolId === menuContext)
      );
      if (affected.length > 0) {
          const ok = window.confirm(
              `⚠️ ${affected.length} paid order${affected.length > 1 ? 's' : ''} fall on days this template will overwrite.\n\n` +
              `Changing those days' menus won't refund or notify the affected families automatically.\n\nApply the template anyway?`
          );
          if (!ok) return;
      }
      plannerDays.forEach((day, index) => {
          if (index >= template.days.length) return;
          const itemsToApply = template.days[index].itemIds;
          const dateStr = formatDateKey(day);
          const key = menuContext === 'GLOBAL' ? dateStr : `${dateStr}::${menuContext}`;
          if (itemsToApply.length > 0) {
             onUpdateSchedule(key, itemsToApply);
          }
      });
      setShowTemplateLibrary(false);
  };

  const togglePlannerItem = (itemId: string, dayOverride?: Date): boolean => {
      const day = dayOverride || selectedDay;
      if (!day) return false;
      const dateStr = formatDateKey(day);
      const key = menuContext === 'GLOBAL' ? dateStr : `${dateStr}::${menuContext}`;
      let currentItems = menuSchedule[key] || [];
      if (menuContext !== 'GLOBAL' && menuContext !== 'FAMILY_TRAY' && menuContext !== 'EMERGENCY' && !menuSchedule[key]) {
          const globalItems = menuSchedule[dateStr] || [];
          if (currentItems.length === 0 && globalItems.length > 0) {
              currentItems = [...globalItems];
          }
      }
      if (currentItems.includes(itemId)) {
          // REMOVING an item — guard against silently stranding meals parents already
          // paid for (e.g. swapping the day's entrée from cheeseburger to pizza).
          const schoolScoped = !['GLOBAL', 'FAMILY_TRAY', 'EMERGENCY'].includes(menuContext);
          const affected = orders.filter(o =>
              o.status === 'confirmed' &&
              o.date === dateStr &&
              (!schoolScoped || o.schoolId === menuContext) &&
              (o.entreeId === itemId || (o.sideIds || []).includes(itemId) || o.drinkId === itemId || o.familyTrayId === itemId)
          );
          if (affected.length > 0) {
              const itemName = menuItems.find(i => i.id === itemId)?.name || 'this item';
              const when = new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
              const ok = window.confirm(
                  `⚠️ ${affected.length} paid order${affected.length > 1 ? 's' : ''} on ${when} already include "${itemName}".\n\n` +
                  `The affected families will be notified in-app to keep the new dish or cancel for a full credit.\n\nRemove it anyway?`
              );
              if (!ok) return false;
              // Notify each affected parent (they'll see the keep/cancel banner + a bell alert).
              const notified = new Set<string>();
              affected.forEach(o => {
                  if (!o.userId || notified.has(o.userId)) return;
                  notified.add(o.userId);
                  createNotification({
                      userId: o.userId,
                      type: 'menu_change',
                      icon: '🍽️',
                      title: 'Menu change for an upcoming lunch',
                      message: `${when}'s lunch changed. Tap to keep the new dish or cancel for a full credit.`,
                      link: 'planner',
                  });
              });
          }
          currentItems = currentItems.filter(id => id !== itemId);
      } else {
          currentItems = [...currentItems, itemId];
      }
      onUpdateSchedule(key, currentItems);
      return true;
  };

  // --- Drag-and-drop helpers for the planner calendar ---
  // The effective items for a date in the current context, mirroring togglePlannerItem's
  // inheritance (a school day with no override shows the global menu).
  const scheduleKeyFor = (dateStr: string) => menuContext === 'GLOBAL' ? dateStr : `${dateStr}::${menuContext}`;
  const effectiveItemsForDate = (dateStr: string): string[] => {
      const key = scheduleKeyFor(dateStr);
      let currentItems = menuSchedule[key] || [];
      if (menuContext !== 'GLOBAL' && menuContext !== 'FAMILY_TRAY' && menuContext !== 'EMERGENCY' && !menuSchedule[key]) {
          const globalItems = menuSchedule[dateStr] || [];
          if (currentItems.length === 0 && globalItems.length > 0) currentItems = [...globalItems];
      }
      return currentItems;
  };
  // How many times each item is scheduled across the visible planner month (current
  // context) — drives the "Added ×N" badge on library items.
  const scheduledCounts = useMemo(() => {
      const m: Record<string, number> = {};
      plannerDays.forEach(day => { effectiveItemsForDate(formatDateKey(day)).forEach(id => { m[id] = (m[id] || 0) + 1; }); });
      return m;
  }, [plannerDays, menuSchedule, menuContext]);
  const addItemToDay = (itemId: string, day: Date): boolean => {
      const dateStr = formatDateKey(day);
      const items = effectiveItemsForDate(dateStr);
      if (items.includes(itemId)) return false; // already scheduled — no dupes
      onUpdateSchedule(scheduleKeyFor(dateStr), [...items, itemId]);
      return true;
  };
  // Drop onto a calendar day: add a library item, or move a scheduled item from another day.
  const handlePlannerDrop = (e: React.DragEvent, day: Date) => {
      e.preventDefault();
      setDragOverDay(null);
      let payload: any;
      try { payload = JSON.parse(e.dataTransfer.getData('text/plain') || '{}'); } catch { return; }
      if (!payload?.itemId) return;
      if (payload.type === 'move') {
          if (payload.fromDate === formatDateKey(day)) return; // dropped back on the same day
          // Remove from the source day first (this honours the paid-order guard); only add to
          // the target if the removal actually went through, so a cancelled move changes nothing.
          const fromDay = new Date(payload.fromDate + 'T00:00:00');
          if (togglePlannerItem(payload.itemId, fromDay)) addItemToDay(payload.itemId, day);
      } else {
          addItemToDay(payload.itemId, day);
      }
  };

  // Mark/clear a day as a day off (holiday). It's global — parents and schools all see
  // the day as closed with the label shown here.
  const togglePlannerHoliday = (day: Date) => {
      const dateStr = formatDateKey(day);
      const when = day.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
      const existing = holidays[dateStr];
      if (existing) {
          if (window.confirm(`Remove the day off ("${existing}") on ${when}? Lunch ordering reopens for this day.`)) {
              onSetHoliday(dateStr, null);
          }
          return;
      }
      const label = window.prompt(`Mark ${when} as a day off?\n\nEnter the label parents & schools will see (e.g. "Holiday", "Teacher Work Day", "Snow Day").`, 'Holiday');
      if (label && label.trim()) onSetHoliday(dateStr, label.trim());
  };
  
  const openCreditModal = (user: User) => {
      setSelectedUserForCredit(user);
      setCreditAdjustmentAmount('');
      setShowCreditModal(true);
  };

  const handleSaveCreditAdjustment = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!selectedUserForCredit || !creditAdjustmentAmount) return;
      const amount = parseFloat(creditAdjustmentAmount);
      if (isNaN(amount)) return;
      try {
          const newBalance = (selectedUserForCredit.creditBalance || 0) + amount;
          await updateDoc(doc(db, 'users', selectedUserForCredit.id), { creditBalance: newBalance });
          await addDoc(collection(db, 'transactions'), {
              date: new Date().toISOString(), type: 'CREDIT', amount: amount, userId: selectedUserForCredit.id,
              userRole: selectedUserForCredit.role, userName: selectedUserForCredit.name,
              description: amount > 0 ? 'Credit Added by Admin' : 'Credit Deducted by Admin', performedBy: 'Admin'
          });
          setShowCreditModal(false);
          setSelectedUserForCredit(null);
          setCreditAdjustmentAmount('');
      } catch (err) {
          console.error("Failed to update credit", err);
          alert("Error updating credit balance.");
      }
  };

  const handleChangeUserRole = async (userId: string, newRole: Role) => {
      try { await updateDoc(doc(db, 'users', userId), { role: newRole }); } catch (err) { console.error("Failed to update role", err); alert("Failed to update user role."); }
  };

  // --- CUSTOMER LIFECYCLE (archive / reassign / delete) — server-side, admins only ---
  const handleArchiveCustomer = async (u: User) => {
      const archiving = !u.archived;
      if (!window.confirm(`${archiving ? 'Archive' : 'Unarchive'} ${u.name || 'this customer'}?\n\n${archiving ? 'They will be signed out and unable to log in. Their data is kept and this is reversible.' : 'They will be able to log in again.'}`)) return;
      const res = await archiveCustomer(u.id, archiving);
      if (!res.ok) alert(res.error || 'Could not update the customer.');
  };
  const handleReassignAccount = async (u: User) => {
      const email = window.prompt(`New login email for ${u.schoolName || u.name || 'this account'} (e.g. the new representative).\n\nThe account keeps all its history; they'll get a password-set link.`, '');
      if (!email) return;
      const res = await reassignAccount(u.id, email.trim());
      if (!res.ok) { alert(res.error || 'Could not reassign the account.'); return; }
      alert(`Done — the account is now ${email.trim()}.` + (res.resetLink ? `\n\nShare this password setup link with them:\n\n${res.resetLink}` : ''));
  };
  const handleDeleteCustomer = async (u: User) => {
      if (!window.confirm(`Permanently DELETE ${u.name || 'this customer'}?\n\nThis removes their login and profile and cannot be undone. It is blocked if they have any order/billing history (archive instead).`)) return;
      const res = await deleteCustomer(u.id);
      if (!res.ok) alert(res.error || 'Could not delete the customer.');
  };

  // --- DRIVER PAPERWORK: printed run sheets + per-bin packing slips --------
  // Two printouts from the Drivers tab, built from the same confirmed orders the
  // kitchen cooks from: 'runsheets' = one page per driver (their stops + meal
  // counts, with checkboxes); 'binslips' = one page per school that goes INSIDE
  // that school's bin — big school name (so the bin is routable at a glance) and
  // every item in the bin, so the contents can be double-checked against paper.
  const printDriverPaperwork = (kind: 'runsheets' | 'binslips') => {
      const esc = (s: any) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));
      const date = driverDate;
      const dateLabel = new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      const itemName = (id?: string) => (id ? menuItems.find(i => i.id === id)?.name || '' : '');
      const dayOrders = orders.filter(o => o.date === date && (o.status === 'confirmed' || o.status === 'delivered'));
      const dayBulk = bulkOrders.filter(o => o.date === date && o.status === 'confirmed');
      const schoolName = (id: string) => { const u = users.find(x => x.id === id); return u?.schoolName || u?.name || 'School'; };
      const driverName = (schoolId: string) => { const dId = routeAssign.assignments[schoolId]; return routeAssign.drivers.find((d: any) => d.id === dId)?.name || ''; };

      // Group everything by school.
      const bySchool = new Map<string, { orders: typeof dayOrders; bulk: typeof dayBulk }>();
      dayOrders.forEach(o => { const g = bySchool.get(o.schoolId) || { orders: [], bulk: [] }; g.orders.push(o); bySchool.set(o.schoolId, g); });
      dayBulk.forEach(o => { const g = bySchool.get(o.schoolId) || { orders: [], bulk: [] }; g.bulk.push(o); bySchool.set(o.schoolId, g); });
      if (bySchool.size === 0) { alert(`No confirmed orders for ${dateLabel}.`); return; }
      const mealsAt = (sid: string) => { const g = bySchool.get(sid)!; return g.orders.length + g.bulk.reduce((s, b) => s + b.items.reduce((a, i) => a + (menuItems.find(m => m.id === i.itemId)?.category === 'entree' ? i.quantity : 0), 0), 0); };

      let pages = '';
      if (kind === 'runsheets') {
          // One page per driver; schools with no driver land on an "Unassigned" page.
          const byDriver = new Map<string, string[]>();
          Array.from(bySchool.keys()).forEach(sid => {
              const dId = routeAssign.assignments[sid] || '';
              const key = routeAssign.drivers.find((d: any) => d.id === dId)?.name || '⚠ Unassigned';
              byDriver.set(key, [...(byDriver.get(key) || []), sid]);
          });
          byDriver.forEach((sids, drvName) => {
              const rows = sids.map((sid, i) => `<tr><td class="num">${i + 1}</td><td class="school">${esc(schoolName(sid))}</td><td class="meals">${mealsAt(sid)}</td><td class="chk">☐</td></tr>`).join('');
              const total = sids.reduce((s, sid) => s + mealsAt(sid), 0);
              pages += `<div class="page"><p class="kicker">Delivery run · ${esc(dateLabel)}</p><h1>${esc(drvName)}</h1>
                <table><thead><tr><th></th><th>School</th><th>Meals</th><th>Delivered</th></tr></thead><tbody>${rows}</tbody></table>
                <p class="total">${sids.length} stop${sids.length === 1 ? '' : 's'} · ${total} meal${total === 1 ? '' : 's'}</p>
                <p class="sign">Loaded by ______________&emsp;&emsp;Returned at ______________</p></div>`;
          });
      } else {
          // One slip per school — goes inside the bin.
          bySchool.forEach((g, sid) => {
              const drv = driverName(sid);
              let rows = '';
              g.orders.forEach(o => {
                  const opts = itemOptionLabels(menuItems.find(i => i.id === o.entreeId), (o.selectedOptions?.[o.entreeId]) || []);
                  const parent = users.find(u => u.students?.some(s => s.id === o.studentId));
                  const kid = parent?.students?.find(s => s.id === o.studentId);
                  const extras = [
                      ...o.sideIds.map(itemName).filter(Boolean),
                      itemName(o.drinkId),
                      o.familyTrayId ? `FAMILY TRAY: ${itemName(o.familyTrayId)}` : '',
                      o.birthdayTreatId ? `🎂 ${itemName(o.birthdayTreatId)}` : '',
                  ].filter(Boolean).join(' · ');
                  rows += `<tr><td class="who">${esc(kid?.name || 'Student')}${kid?.grade ? ` <span class="sub">(${esc(kid.grade)})</span>` : ''}</td><td><b>${esc(o.entreeName || itemName(o.entreeId) || 'Meal')}</b>${opts.length ? ` · ${esc(opts.join(', '))}` : ''}<span class="sub">${extras ? `<br>${esc(extras)}` : ''}${o.notes ? `<br>✎ ${esc(o.notes)}` : ''}</span></td><td class="portion">${esc(o.portionSize || 'Regular')}</td><td class="chk">☐</td></tr>`;
              });
              g.bulk.forEach(b => {
                  b.items.forEach(it => {
                      rows += `<tr><td class="who">BULK${(b as any).serviceStyle === 'family' ? ' · family-style' : ''}</td><td><b>${esc(itemName(it.itemId) || 'Item')}</b></td><td class="portion">${esc(it.portionSize)} × ${it.quantity}</td><td class="chk">☐</td></tr>`;
                  });
              });
              const total = mealsAt(sid);
              pages += `<div class="page"><p class="kicker">Bin contents · ${esc(dateLabel)}${drv ? ` · Driver: ${esc(drv)}` : ''}</p><h1>${esc(schoolName(sid))}</h1>
                <p class="total top">${total} meal${total === 1 ? '' : 's'}</p>
                <table><thead><tr><th>For</th><th>Contents</th><th>Portion</th><th>✓</th></tr></thead><tbody>${rows}</tbody></table>
                <p class="sign">Packed by ______________&emsp;&emsp;Checked by ______________</p></div>`;
          });
      }

      const win = window.open('', '_blank', 'width=900,height=700');
      if (!win) { alert('Pop-up blocked — allow pop-ups to print.'); return; }
      win.document.write(`<!doctype html><html><head><title>${kind === 'runsheets' ? 'Driver run sheets' : 'Bin packing slips'} — ${esc(date)}</title><style>
          @page { margin: 14mm; }
          * { box-sizing: border-box; } body { font-family: system-ui, -apple-system, sans-serif; color: #111; margin: 0; }
          .page { page-break-after: always; padding: 4mm 0; }
          .kicker { font-size: 10pt; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; color: #666; margin: 0 0 2mm; }
          h1 { font-size: 26pt; font-weight: 900; margin: 0 0 4mm; }
          table { width: 100%; border-collapse: collapse; }
          th { text-align: left; font-size: 8.5pt; text-transform: uppercase; letter-spacing: .05em; color: #666; border-bottom: 2px solid #111; padding: 2mm 2mm; }
          td { border-bottom: 1px solid #ccc; padding: 2.5mm 2mm; font-size: 10.5pt; vertical-align: top; }
          td.num { width: 8mm; font-weight: 800; color: #666; }
          td.school, td.who { font-weight: 800; width: 34%; }
          td.meals, td.portion { font-weight: 700; white-space: nowrap; }
          td.chk { width: 12mm; font-size: 13pt; text-align: center; }
          .sub { font-weight: 500; color: #555; font-size: 9pt; }
          .total { font-weight: 900; font-size: 12pt; margin: 4mm 0 0; } .total.top { margin: 0 0 3mm; }
          .sign { margin-top: 10mm; font-size: 10pt; color: #444; }
      </style></head><body>${pages}<script>window.onload=function(){setTimeout(function(){window.print();},150);};</script></body></html>`);
      win.document.close();
  };

  // --- BULK ACTIONS (multi-select) ---------------------------------------
  // Item database: delete every selected item in one go.
  const handleBulkDeleteItems = () => {
      const ids = Array.from(selectedItemIds);
      if (ids.length === 0) return;
      if (!window.confirm(`Delete ${ids.length} item${ids.length === 1 ? '' : 's'} from the database?\n\nThis cannot be undone.`)) return;
      ids.forEach(id => onDeleteMenuItem(id));
      setSelectedItemIds(new Set());
  };
  // Customers: archive (safe/reversible) or delete (blocked if they have history).
  const handleBulkArchiveCustomers = async () => {
      const targets = users.filter(u => selectedUserIds.has(u.id) && u.id !== currentUser?.id && !u.archived);
      if (targets.length === 0) return;
      if (!window.confirm(`Archive ${targets.length} customer${targets.length === 1 ? '' : 's'}?\n\nThey'll be signed out and unable to log in. Their data is kept and this is reversible.`)) return;
      setBulkBusy(true);
      let failed = 0;
      for (const u of targets) { const res = await archiveCustomer(u.id, true); if (!res.ok) failed++; }
      setBulkBusy(false);
      setSelectedUserIds(new Set());
      if (failed) alert(`${failed} account${failed === 1 ? '' : 's'} could not be archived.`);
  };
  const handleBulkDeleteCustomers = async () => {
      const targets = users.filter(u => selectedUserIds.has(u.id) && u.id !== currentUser?.id);
      if (targets.length === 0) return;
      if (!window.confirm(`Permanently DELETE ${targets.length} customer${targets.length === 1 ? '' : 's'}?\n\nThis cannot be undone. Accounts with any order/billing history are skipped automatically — archive those instead.`)) return;
      setBulkBusy(true);
      let deleted = 0, skipped = 0;
      for (const u of targets) { const res = await deleteCustomer(u.id); if (res.ok) deleted++; else skipped++; }
      setBulkBusy(false);
      setSelectedUserIds(new Set());
      if (skipped) alert(`Deleted ${deleted}. ${skipped} were skipped because they have order/billing history — archive those instead.`);
  };

  // --- SCHOOL ONBOARDING: approve/reject requests + share an invite link ---
  const [schoolInviteCopied, setSchoolInviteCopied] = useState(false);

  const handleApproveSchool = async (u: User) => {
      const base = (u.schoolName || 'SCH').replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'SCH';
      const taken = new Set(users.filter(x => x.role === Role.SCHOOL_ADMIN).map(x => (x.schoolCode || '').toUpperCase()));
      let code = `${base}${Math.floor(100 + Math.random() * 900)}`;
      while (taken.has(code)) code = `${base}${Math.floor(100 + Math.random() * 900)}`;
      if (!window.confirm(`Approve "${u.schoolName || u.name}" as a school?\n\nParent access code will be: ${code}`)) return;
      try {
          await updateDoc(doc(db, 'users', u.id), { role: Role.SCHOOL_ADMIN, schoolCode: code, requestedRole: null });
          setSchools(prev => prev.some(s => s.id === u.id) ? prev : [...prev, { id: u.id, name: u.schoolName || u.name || 'School', code, address: u.address || '', phone: u.phone || '', minOrderRequirement: 0 }]);
          // Fire-and-forget the school.activated webhook.
          try {
              const t = await auth.currentUser?.getIdToken();
              void fetch('/api/school/activated', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ schoolUserId: u.id }) });
          } catch { /* non-blocking */ }
      } catch (e) { console.error('Approve school failed', e); alert('Failed to approve the school.'); }
  };

  const handleRejectSchool = async (u: User) => {
      if (!window.confirm(`Decline the school request from "${u.schoolName || u.name}"?\n\nTheir account stays as a regular parent account.`)) return;
      try { await updateDoc(doc(db, 'users', u.id), { requestedRole: null }); } catch (e) { console.error('Reject school failed', e); alert('Failed to update the request.'); }
  };

  const copySchoolInviteLink = () => {
      try { navigator.clipboard.writeText(`${window.location.origin}/?school_invite=1`); } catch { /* ignore */ }
      setSchoolInviteCopied(true);
      setTimeout(() => setSchoolInviteCopied(false), 1600);
  };

  // Administration (Team) tab: search/filter + private staff-signup link.
  const [teamSearch, setTeamSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<'ALL' | Role>('ALL');
  // Personal email invites (the simple replacement for the shared signup code).
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invEmail, setInvEmail] = useState('');
  const [invRole, setInvRole] = useState<'SUPER_ADMIN' | 'ADMIN' | 'STAFF' | 'DRIVER'>('STAFF');
  const [invBusy, setInvBusy] = useState(false);
  const [invMsg, setInvMsg] = useState('');
  const [invList, setInvList] = useState<any[]>([]);
  const teamInviteApi = async (body: Record<string, any>) => {
      const token = await auth.currentUser?.getIdToken();
      const r = await fetch('/api/team/invite', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
      return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const loadInvites = async () => { const d = await teamInviteApi({ action: 'list' }); if (d.ok) setInvList(d.invites || []); };
  const sendTeamInvite = async () => {
      if (!invEmail.trim()) { setInvMsg('Enter their email.'); return; }
      setInvBusy(true); setInvMsg('');
      const d = await teamInviteApi({ action: 'create', email: invEmail.trim(), role: invRole });
      setInvBusy(false);
      if (!d.ok) { setInvMsg(d.error || 'Could not send the invite.'); return; }
      try { await navigator.clipboard.writeText(d.link); } catch { /* clipboard optional */ }
      const whyNoEmail: Record<string, string> = {
          not_configured: 'email isn’t configured — set ZEPTOMAIL_TOKEN and EMAIL_FROM in Vercel, then redeploy',
          kill_switch: 'Outbound email is switched OFF — turn it on in Integrations',
          send_failed: 'the email service rejected the send — check the EMAIL_FROM address/domain is verified in ZeptoMail',
      };
      setInvMsg(d.emailed
          ? '✓ Invite emailed (link also copied to your clipboard).'
          : `✓ Invite created — link copied to your clipboard. Email didn’t send: ${whyNoEmail[d.emailReason] || 'unknown error'}.`);
      setInvEmail('');
      loadInvites();
  };
  const revokeInvite = async (id: string) => {
      if (!window.confirm('Revoke this invite? The link will stop working.')) return;
      const d = await teamInviteApi({ action: 'revoke', id });
      if (d.ok) loadInvites(); else alert(d.error || 'Could not revoke.');
  };
  const [staffLinkCopied, setStaffLinkCopied] = useState(false);
  const copyStaffSignupLink = () => {
      const code = window.prompt('Enter the staff signup code (set as STAFF_SIGNUP_CODE on the server). This goes in the private link.');
      if (!code) return;
      try { navigator.clipboard.writeText(`${window.location.origin}/?staff=${encodeURIComponent(code.trim())}`); } catch { /* ignore */ }
      setStaffLinkCopied(true);
      setTimeout(() => setStaffLinkCopied(false), 1600);
  };
  // Set the shared front-desk time-clock kiosk code (server-side via Admin SDK).
  const setKioskCode = async () => {
      const code = window.prompt('Set the time-clock kiosk code (entered once on the tablet to unlock it):');
      if (!code || !code.trim()) return;
      try {
          const token = await auth.currentUser?.getIdToken();
          const r = await fetch('/api/time/kiosk', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ action: 'set-code', code: code.trim() }) });
          const d = await r.json().catch(() => ({}));
          if (r.ok && d.ok) alert('Kiosk code saved. Open the kiosk at /timeclock and enter it once.');
          else alert(d.error || 'Could not save the kiosk code.');
      } catch { alert('Could not save the kiosk code.'); }
  };
  // Assign a staff member's personal clock-in number (used at the kiosk).
  const setClockNumber = async (u: User) => {
      const cur = u.clockPin || '';
      const input = window.prompt(`Clock-in number for ${u.name || 'this person'} (digits they tap at the kiosk):`, cur);
      if (input == null) return;
      const num = input.trim();
      if (num && users.some(x => x.id !== u.id && x.clockPin === num)) { alert('That number is already used by another team member.'); return; }
      try { await updateDoc(doc(db, 'users', u.id), { clockPin: num || null }); }
      catch { alert('Could not save the number.'); }
  };

  const handleEditSchoolCode = async (u: User) => {
      const input = window.prompt(`Parent access code for "${u.schoolName || u.name}":`, u.schoolCode || '');
      if (input == null) return;
      const code = input.trim().toUpperCase();
      if (!code) { alert('The code cannot be empty.'); return; }
      if (code === (u.schoolCode || '').toUpperCase()) return;
      if (users.some(x => x.id !== u.id && x.role === Role.SCHOOL_ADMIN && (x.schoolCode || '').toUpperCase() === code)) {
          alert('That code is already used by another school.');
          return;
      }
      try {
          await updateDoc(doc(db, 'users', u.id), { schoolCode: code });
          setSchools(prev => prev.map(s => s.id === u.id ? { ...s, code } : s));
      } catch (e) { console.error('Edit school code failed', e); alert('Failed to update the code.'); }
  };

  // --- SCHOOL MEAL STANDARD (Halal / Kosher certification) ---
  const [dietSchool, setDietSchool] = useState<User | null>(null);
  const [dietSel, setDietSel] = useState<string[]>([]);
  const [dietFlatPrice, setDietFlatPrice] = useState<string>('');
  const [dietRebate, setDietRebate] = useState<string>('');
  const openDietModal = (u: User) => { setDietSel(u.dietaryCertifications || []); setDietFlatPrice(u.flatMealPrice && u.flatMealPrice > 0 ? String(u.flatMealPrice) : ''); setDietRebate(u.rebatePercent && u.rebatePercent > 0 ? String(u.rebatePercent) : ''); setDietSchool(u); };
  const saveDietStandard = async () => {
      if (!dietSchool) return;
      const flat = parseFloat(dietFlatPrice);
      const flatMealPrice = dietFlatPrice.trim() !== '' && !Number.isNaN(flat) && flat > 0 ? Math.round(flat * 100) / 100 : 0;
      const reb = parseFloat(dietRebate);
      const rebatePercent = dietRebate.trim() !== '' && !Number.isNaN(reb) && reb > 0 ? Math.min(100, Math.round(reb * 100) / 100) : 0;
      try {
          await updateDoc(doc(db, 'users', dietSchool.id), { dietaryCertifications: dietSel, flatMealPrice, rebatePercent });
          setDietSchool(null);
      } catch (e) { console.error('Save meal standard failed', e); alert('Failed to save the meal standard.'); }
  };

  // --- SCHOOL BILLING METHOD (how they pay at checkout: card / bank ACH / both) ---
  const [billingSchool, setBillingSchool] = useState<User | null>(null);
  const [billingSel, setBillingSel] = useState<'card' | 'bank' | 'both'>('both');
  const [billingAllowCheck, setBillingAllowCheck] = useState(false);
  const [billingAutoCharge, setBillingAutoCharge] = useState(false);
  const [cardInfo, setCardInfo] = useState<{ cardOnFile?: boolean; cardBrand?: string; cardLast4?: string } | null>(null);
  const [cardBusy, setCardBusy] = useState<string | null>(null);
  const [cardMsg, setCardMsg] = useState<string | null>(null);
  const openBillingModal = (u: User) => { setBillingSel((u.billingMethod as any) || 'both'); setBillingAllowCheck(!!u.allowCheck); setBillingAutoCharge(!!u.autoChargeMonthly); setCardInfo({ cardOnFile: u.cardOnFile, cardBrand: u.cardBrand, cardLast4: u.cardLast4 }); setCardMsg(null); setBillingSchool(u); };
  const cardFetch = async (action: string) => { const t = await auth.currentUser?.getIdToken(); const r = await fetch('/api/school/card-on-file', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, body: JSON.stringify({ action, schoolId: billingSchool?.id }) }); return r.json(); };
  const getCardLink = async () => { setCardBusy('link'); setCardMsg(null); try { const d = await cardFetch('setup-link'); if (d?.url) { window.open(d.url, '_blank'); setCardMsg('Opened a secure card-entry page. After the school saves a card there, click “Refresh card”.'); } else setCardMsg(d?.error || 'Could not create a setup link.'); } catch { setCardMsg('Could not create a setup link.'); } setCardBusy(null); };
  const syncCard = async () => { setCardBusy('sync'); setCardMsg(null); try { const d = await cardFetch('sync'); if (d?.ok) { setCardInfo({ cardOnFile: d.cardOnFile, cardBrand: d.brand, cardLast4: d.last4 }); setCardMsg(d.cardOnFile ? '✓ Card on file.' : 'No card saved yet.'); if (!d.cardOnFile) setBillingAutoCharge(false); } else setCardMsg(d?.error || 'Refresh failed.'); } catch { setCardMsg('Refresh failed.'); } setCardBusy(null); };
  const removeCard = async () => { if (!confirm('Remove the saved card and stop auto-charging?')) return; setCardBusy('remove'); setCardMsg(null); try { await cardFetch('remove'); setCardInfo({ cardOnFile: false }); setBillingAutoCharge(false); setCardMsg('Card removed.'); } catch { setCardMsg('Remove failed.'); } setCardBusy(null); };
  const saveBilling = async () => {
      if (!billingSchool) return;
      try {
          await updateDoc(doc(db, 'users', billingSchool.id), { billingMethod: billingSel, allowCheck: billingAllowCheck, autoChargeMonthly: billingAutoCharge && !!cardInfo?.cardOnFile });
          setBillingSchool(null);
      } catch (e) { console.error('Save billing method failed', e); alert('Failed to save the billing method.'); }
  };

  // Record a pay-by-check invoice as paid (check received). Staff-only Firestore write.
  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);
  const markInvoicePaid = async (o: BulkOrder) => {
      const checkNumber = (prompt(`Mark this invoice as paid — record the check number (optional):`) ?? '').trim();
      setMarkingPaidId(o.id);
      try {
          // If this invoice was issued through Stripe Invoicing, settle it there too
          // (paid_out_of_band) so Stripe's records match — then mirror to Firestore.
          if ((o as any).stripeInvoiceId) {
              const token = await auth.currentUser?.getIdToken();
              const resp = await fetch('/api/school/stripe-invoice', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
                  body: JSON.stringify({ action: 'pay', ...(o.invoiceNumber ? { invoiceNumber: o.invoiceNumber } : { orderId: o.id }) }),
              });
              const data = await resp.json().catch(() => ({}));
              if (!(resp.ok && data.ok)) { alert(data.error || 'Could not mark the Stripe invoice paid.'); return; }
          }
          await updateDoc(doc(db, 'bulk_orders', o.id), {
              paymentStatus: 'paid',
              paidAt: new Date().toISOString(),
              ...(checkNumber ? { checkNumber } : {}),
          });
      } catch (e) { console.error('Mark invoice paid failed', e); alert('Could not mark the invoice paid.'); }
      finally { setMarkingPaidId(null); }
  };

  // SPIKE: issue this invoice through Stripe Invoicing (hosted invoice + PDF, emailed).
  const [stripeInvoicingId, setStripeInvoicingId] = useState<string | null>(null);
  const createStripeInvoice = async (o: BulkOrder) => {
      setStripeInvoicingId(o.id);
      try {
          const token = await auth.currentUser?.getIdToken();
          const resp = await fetch('/api/school/stripe-invoice', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
              body: JSON.stringify({ action: 'create', ...(o.invoiceNumber ? { invoiceNumber: o.invoiceNumber } : { orderId: o.id }) }),
          });
          const data = await resp.json().catch(() => ({}));
          if (data.configured === false) { alert(data.error || 'Stripe isn’t configured on the server yet.'); return; }
          if (resp.ok && data.ok) {
              if (data.hostedUrl) window.open(data.hostedUrl, '_blank', 'noopener');
              if (!data.already) alert(`Stripe invoice ${data.number || ''} created & emailed to the school.`);
          } else alert(data.error || 'Could not create the Stripe invoice.');
      } catch { alert('Could not create the Stripe invoice.'); }
      finally { setStripeInvoicingId(null); }
  };

  // SPIKE: per-school flag — flip a school onto (or off) the Stripe Invoicing path.
  const toggleStripeInvoicing = async (schoolId: string, on: boolean) => {
      try { await updateDoc(doc(db, 'users', schoolId), { useStripeInvoicing: on }); }
      catch (e) { console.error('toggle stripe invoicing failed', e); alert('Could not update the school setting.'); }
  };

  // Export every confirmed order (parent + school) with its money fields for the bookkeeper.
  const exportFinanceCSV = () => {
      const schoolNm = (id: string) => users.find(u => u.id === id)?.schoolName || users.find(u => u.id === id)?.name || 'School';
      const rows: string[][] = [['Type', 'Date', 'Account', 'Amount', 'Method', 'Status', 'Invoice', 'PO', 'Due', 'Paid', 'Stripe Payment ID', 'Stripe Session ID']];
      orders.filter(o => o.status === 'confirmed').forEach(o => rows.push(['Parent', o.date || '', (o as any).studentName || '', (o.totalPrice || 0).toFixed(2), (o as any).paymentMethod || ((o as any).subscription ? 'membership' : 'card'), 'collected', '', '', '', (o as any).paidAt || '', (o as any).stripePaymentIntentId || '', (o as any).stripeSessionId || '']));
      bulkOrders.filter(o => o.status === 'confirmed').forEach(o => {
          const owed = o.paymentStatus === 'invoiced';
          rows.push(['School', o.date || '', schoolNm(o.schoolId), (o.totalPrice || 0).toFixed(2), o.paymentMethod || (owed ? 'check' : '—'), owed ? 'owed' : 'collected', o.invoiceNumber || '', o.poNumber || '', o.dueDate || '', o.paidAt || '', (o as any).stripePaymentIntentId || '', (o as any).stripeSessionId || '']);
      });
      const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
      const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
      const a = document.createElement('a'); a.href = url; a.download = `catertots-finance-${new Date().toISOString().slice(0, 10)}.csv`; a.click();
      URL.revokeObjectURL(url);
  };

  // Email a pay-by-check invoice to the school (server renders + sends via SES).
  const [emailingInvoiceId, setEmailingInvoiceId] = useState<string | null>(null);
  const emailInvoice = async (o: BulkOrder) => {
      setEmailingInvoiceId(o.id);
      try {
          const token = await auth.currentUser?.getIdToken();
          const resp = await fetch('/api/school/invoice-email', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
              body: JSON.stringify(o.invoiceNumber ? { invoiceNumber: o.invoiceNumber } : { orderId: o.id }),
          });
          const data = await resp.json().catch(() => ({}));
          if (data.configured === false) alert('Email isn’t configured on the server yet.');
          else if (resp.ok && data.ok) alert(`Invoice emailed to ${data.to}.`);
          else alert(data.error || 'Could not email the invoice.');
      } catch { alert('Could not email the invoice.'); }
      finally { setEmailingInvoiceId(null); }
  };

  // --- FREE (comped) MEMBERSHIP ---
  const [membershipUser, setMembershipUser] = useState<User | null>(null);

  const setStudentMembership = async (u: User, studentId: string, grant: boolean) => {
      const renews = new Date();
      renews.setFullYear(renews.getFullYear() + 1);
      const updated = (u.students || []).map(s => {
          if (s.id !== studentId) return s;
          if (grant) return { ...s, subscription: { status: 'active', plan: 'annual', renewsAt: renews.toISOString() } };
          const { subscription, ...rest } = s; // remove the membership
          return rest as typeof s;
      });
      try {
          await updateDoc(doc(db, 'users', u.id), { students: updated });
      } catch (e) { console.error('Membership update failed', e); alert('Failed to update membership.'); }
  };

  const pendingSchools = users.filter(u => u.requestedRole === 'SCHOOL_ADMIN' && u.role !== Role.SCHOOL_ADMIN);

  const openCreateModal = () => {
      const newId = Math.random().toString(36).substr(2, 9);
      setEditingItem({
          id: newId, name: '', description: '', category: 'entree', price: 0, juniorPrice: 0, tags: [],
          image: 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c', nutrition: { calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] }
      });
      setWizardStep(1);
      setShowItemModal(true);
  };

  const openEditModal = (item: MenuItem) => {
      setEditingItem({
          id: item.id, name: item.name, description: item.description || '', category: item.category,
          price: Number(item.price) || 0, juniorPrice: item.juniorPrice == null ? null : Number(item.juniorPrice), superPrice: item.superPrice == null ? null : Number(item.superPrice), tags: Array.isArray(item.tags) ? [...item.tags] : [],
          image: item.image || '',
          // Carry these through so reopening the editor doesn't silently wipe them on save.
          isEmergency: !!item.isEmergency,
          isBirthdayTreat: !!item.isBirthdayTreat,
          kitchenNotes: item.kitchenNotes || '',
          parLevel: item.parLevel,
          prePacked: item.prePacked,
          packStyle: item.packStyle,
          portion: item.portion || '',
          options: Array.isArray(item.options) ? item.options.map(o => ({
              id: o.id, label: o.label, priceDelta: Number(o.priceDelta) || 0,
              ...(Array.isArray(o.excludeStandards) && o.excludeStandards.length ? { excludeStandards: [...o.excludeStandards] } : {}),
              ...(o.image ? { image: o.image } : {})
          })) : [],
          nutrition: item.nutrition ? {
              ...item.nutrition, // keep structured numeric fields (proteinG, fiberG, …)
              calories: Number(item.nutrition.calories) || 0, protein: item.nutrition.protein || '0g', carbs: item.nutrition.carbs || '0g',
              fat: item.nutrition.fat || '0g', allergens: Array.isArray(item.nutrition.allergens) ? [...item.nutrition.allergens] : []
          } : { calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] }
      });
      setWizardStep(1);
      setShowItemModal(true);
  };

  const saveItem = (e: React.FormEvent) => {
      e.preventDefault();
      if (wizardStep < 3) {
          stepAdvancedAtRef.current = Date.now();
          setWizardStep(prev => prev + 1);
          return;
      }
      // Ignore a save that fires immediately after advancing to this step. The Next Step
      // button turns into Finish & Save in the same spot, so a double-tap/ghost-click can
      // otherwise submit the form before the user has touched the pricing fields.
      if (Date.now() - stepAdvancedAtRef.current < 700) return;
      if (!editingItem.name || !editingItem.id) return;
      const allergensSel = editingItem.nutrition?.allergens || [];
      // Normalize upgrades so Firestore never sees `undefined` (it rejects it) — omit
      // excludeStandards entirely when empty rather than writing undefined.
      const cleanOptions = (editingItem.options || [])
          .filter(o => o && o.id && o.label)
          .map(o => {
              const base: { id: string; label: string; priceDelta: number; excludeStandards?: string[]; image?: string } =
                  { id: o.id, label: o.label, priceDelta: Number(o.priceDelta) || 0 };
              if (Array.isArray(o.excludeStandards) && o.excludeStandards.length) base.excludeStandards = o.excludeStandards;
              if (o.image) base.image = o.image;
              return base;
          });
      // Build a clean nutrition object — Firestore rejects `undefined`, so only write
      // numeric fields that actually have a value.
      const rawN = editingItem.nutrition || { calories: 0, protein: '0g', carbs: '0g', fat: '0g', allergens: [] };
      const cleanNutrition: any = {
          calories: Number(rawN.calories) || 0,
          protein: rawN.protein || '0g', carbs: rawN.carbs || '0g', fat: rawN.fat || '0g',
          allergens: Array.isArray(rawN.allergens) ? rawN.allergens : [],
      };
      (['proteinG','carbsG','fatG','fiberG','sugarG','sodiumMg'] as const).forEach(k => {
          const v = (rawN as any)[k];
          if (typeof v === 'number' && isFinite(v)) cleanNutrition[k] = v;
      });
      const finalItem = {
          // A blank size price is stored as null = "size not offered" (hidden in the bulk
          // builder). 0 is kept as 0 = "offered, same price as Regular". Number-coerce the rest.
          ...editingItem, price: Number(editingItem.price) || 0,
          juniorPrice: editingItem.juniorPrice == null || Number.isNaN(Number(editingItem.juniorPrice)) ? null : Number(editingItem.juniorPrice),
          superPrice: editingItem.superPrice == null || Number.isNaN(Number(editingItem.superPrice)) ? null : Number(editingItem.superPrice),
          // Kitchen-only aids (cook plan). Trim notes; coerce par to a positive int or drop it.
          // Non-cooked categories (drinks/sides/snacks/condiments) are always pre-packed and
          // carry no cook notes/par; cooked items keep whatever was set.
          portion: (editingItem.portion || '').trim() || undefined,
          kitchenNotes: ['entree', 'family_tray'].includes(editingItem.category || '') ? ((editingItem.kitchenNotes || '').trim() || undefined) : undefined,
          parLevel: ['entree', 'family_tray'].includes(editingItem.category || '') ? (editingItem.parLevel != null && Number(editingItem.parLevel) > 0 ? Math.round(Number(editingItem.parLevel)) : undefined) : undefined,
          prePacked: ['entree', 'family_tray'].includes(editingItem.category || '') ? editingItem.prePacked : true,
          // Persist whatever the editor set (incl. an explicit 'cup' so merge-saves can
          // switch a special item back to cups); untouched stays undefined → unchanged.
          packStyle: ['entree', 'family_tray'].includes(editingItem.category || '') ? (editingItem.packStyle || undefined) : undefined,
          options: cleanOptions,
          // Safety-first: an allergen always wins over a contradicting dietary claim,
          // so drop any tag that conflicts with a selected allergen (e.g. Nut Free + Peanuts).
          tags: (editingItem.tags || []).filter(t => !tagConflictsWithAllergens(t, allergensSel)),
          nutrition: cleanNutrition,
      } as MenuItem;
      const exists = menuItems.find(i => i.id === finalItem.id);
      if (exists) { onUpdateMenuItem(finalItem); } else { onAddMenuItem(finalItem); }
      setShowItemModal(false);
  };

  // --- PAID ITEM UPGRADES (Halal/Organic/…) ---
  const [newOptionLabel, setNewOptionLabel] = useState('');
  const addItemOption = (label: string) => {
      const id = slugifyOption(label);
      if (!id) return;
      setEditingItem(prev => {
          const opts = prev.options || [];
          if (opts.some(o => o.id === id)) return prev;
          return { ...prev, options: [...opts, { id, label: label.trim(), priceDelta: 0 }] };
      });
      setNewOptionLabel('');
  };
  const removeItemOption = (id: string) => setEditingItem(prev => ({ ...prev, options: (prev.options || []).filter(o => o.id !== id) }));
  const setItemOptionPrice = (id: string, price: number) =>
      setEditingItem(prev => ({ ...prev, options: (prev.options || []).map(o => o.id === id ? { ...o, priceDelta: price } : o) }));
  // Optional product photo for a standard upgrade (e.g. the organic carton) — shown in place
  // of the base image at schools certified to that standard.
  const setItemOptionImage = (id: string, image: string) =>
      setEditingItem(prev => ({ ...prev, options: (prev.options || []).map(o => o.id === id ? { ...o, image: image || undefined } : o) }));
  // Mark an upgrade as unavailable at schools certified to a given standard (e.g. hide
  // 'Organic Grass Fed' from Halal schools where it can't be sourced).
  const toggleItemOptionExclude = (id: string, standard: string) =>
      setEditingItem(prev => ({ ...prev, options: (prev.options || []).map(o => {
          if (o.id !== id) return o;
          const ex = o.excludeStandards || [];
          return { ...o, excludeStandards: ex.includes(standard) ? ex.filter(s => s !== standard) : [...ex, standard] };
      }) }));

  const toggleTag = (tag: string) => {
      const normalizedTag = tag.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
      setEditingItem(prev => {
          const currentTags = prev.tags || [];
          if (currentTags.includes(normalizedTag)) { return { ...prev, tags: currentTags.filter(t => t !== normalizedTag) }; } else { return { ...prev, tags: [...currentTags, normalizedTag] }; }
      });
  };

  const getItemColor = (category: string) => {
      switch(category) {
          case 'entree': return 'bg-orange-100 text-orange-600';
          case 'side': return 'bg-lime-100 text-lime-600';
          case 'drink': return 'bg-sky-100 text-sky-600';
          case 'snack': return 'bg-purple-100 text-purple-600';
          case 'condiment': return 'bg-amber-100 text-amber-600';
          case 'family_tray': return 'bg-violet-100 text-violet-600';
          default: return 'bg-stone-100 text-stone-600';
      }
  };


  const renderTemplateLibrary = () => (
      <div className="flex-1 bg-white rounded-[3rem] shadow-xl shadow-stone-200/50 border border-stone-100 overflow-hidden flex flex-col p-8 relative">
          <button 
              onClick={() => setShowTemplateLibrary(false)}
              className="absolute top-8 left-8 w-10 h-10 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-500 flex items-center justify-center transition-colors"
          >
              ←
          </button>
          <div className="flex justify-between items-center mb-8 pl-14">
              <h2 className="text-3xl font-black text-stone-800 font-display">Template Library</h2>
              <div className="flex gap-2 p-1 bg-stone-100 rounded-xl">
                  <button onClick={() => setLibraryViewMode('grid')} className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all ${libraryViewMode === 'grid' ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>Grid</button>
                  <button onClick={() => setLibraryViewMode('list')} className={`px-4 py-2 rounded-lg text-xs font-bold uppercase tracking-widest transition-all ${libraryViewMode === 'list' ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>List</button>
              </div>
          </div>
          
          <div className="overflow-y-auto pr-2 flex-1 custom-scrollbar">
            <div className={`grid gap-6 ${libraryViewMode === 'grid' ? 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3' : 'grid-cols-1'}`}>
                {templates.map(template => (
                    <div key={template.id} className="border border-stone-200 rounded-[2rem] p-6 hover:border-orange-200 hover:shadow-md transition-all group relative bg-stone-50/30">
                        <div className="flex justify-between items-start mb-4">
                            <div className="w-12 h-12 bg-white rounded-2xl flex items-center justify-center text-2xl shadow-sm border border-stone-100">
                                📋
                            </div>
                            <div className="opacity-0 group-hover:opacity-100 transition-opacity flex gap-2">
                                <button onClick={() => initiateRename(template)} className="p-2 bg-white rounded-lg text-stone-400 hover:text-stone-800 border border-stone-100 shadow-sm transition-colors">✎</button>
                                <button onClick={() => deleteTemplate(template.id)} className="p-2 bg-white rounded-lg text-stone-400 hover:text-rose-500 border border-stone-100 shadow-sm transition-colors">✕</button>
                            </div>
                        </div>
                        <h3 className="font-bold text-stone-800 text-lg mb-1 truncate">{template.name}</h3>
                        {template.sourceSchoolName && <p className="text-[10px] font-bold text-stone-400 uppercase tracking-widest mb-3">{template.sourceSchoolName}</p>}
                        <div className="flex gap-4 text-xs font-medium text-stone-500 mb-6">
                            <span>{template.days.length} Days</span>
                            <span>•</span>
                            <span>{template.itemCount} Items</span>
                        </div>
                        <button 
                            onClick={() => applyTemplate(template)}
                            className="w-full py-3 bg-stone-900 text-white font-bold rounded-xl text-xs uppercase tracking-widest hover:bg-black transition-colors shadow-lg shadow-stone-900/10"
                        >
                            Apply to Calendar
                        </button>
                    </div>
                ))}
                {templates.length === 0 && (
                    <div className="col-span-full text-center py-20 text-stone-400 font-bold">
                        No templates saved yet.
                    </div>
                )}
            </div>
          </div>
      </div>
  );

  // One Customers-table row — shared by the active and archived tables.
  const renderUserRow = (u: User) => {
    const selectable = isSupportAdmin && u.id !== currentUser?.id;
    const checked = selectedUserIds.has(u.id);
    return (
    <tr key={u.id} className={`transition-colors group ${u.archived ? 'opacity-60' : ''} ${checked ? 'bg-rose-50/50' : 'hover:bg-stone-50'}`}><td className="pl-6 pr-2 py-4 w-0">{selectable ? <input type="checkbox" checked={checked} onChange={() => setSelectedUserIds(prev => { const n = new Set(prev); n.has(u.id) ? n.delete(u.id) : n.add(u.id); return n; })} className="w-4 h-4 rounded border-stone-300 text-brand-red focus:ring-brand-red cursor-pointer align-middle" /> : null}</td><td className="px-6 py-4"><div className="font-bold text-stone-800 flex items-center gap-1.5"><button onClick={() => openCustomer(u)} title="View profile" className="hover:text-brand-green hover:underline decoration-dotted underline-offset-2 transition-colors text-left">{u.name || 'Unknown'}</button>{(u.students || []).some(s => s.subscription?.status === 'active') && <span title="Tots Club member" className="text-amber-500">★</span>}{u.archived && <span className="text-[9px] font-black uppercase tracking-wide bg-stone-200 text-stone-500 px-1.5 py-0.5 rounded">Archived</span>}</div><div className="text-xs text-stone-400 font-medium">{u.email || 'No Email'}</div></td><td className="px-6 py-4"><span className={`px-2 py-1 rounded text-[10px] font-black uppercase tracking-wide ${roleStyle(u.role).cls}`}>{roleStyle(u.role).label}</span></td><td className="px-6 py-4 font-mono font-bold text-stone-700">${(u.creditBalance || 0).toFixed(2)}</td><td className="px-6 py-4"><div className="flex flex-col gap-1">{u.role === Role.SCHOOL_ADMIN ? (<><span className="font-bold text-xs text-stone-600">{u.schoolName} ({u.schoolCode})</span>{(u.dietaryCertifications || []).length > 0 && <span className="text-[9px] font-black uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-0.5 rounded w-fit">🛡️ {u.dietaryCertifications!.join(' · ')}</span>}</>) : (u.students?.map(s =><span key={s.id} className="text-xs font-bold text-stone-500 bg-white border border-stone-100 px-2 py-0.5 rounded w-fit flex items-center gap-1">{s.subscription?.status === 'active' && <span title="Tots Club" className="text-amber-500">★</span>}{s.name || 'Unknown'} ({s.grade})</span>))}</div></td><td className="px-6 py-4 text-right"><div className="flex justify-end items-center gap-1">{(u.role === Role.PARENT || u.role === Role.SCHOOL_ADMIN) && u.email && (<button onClick={() => composeEmailTo(u.email!, u.name)} title="Email this customer" className="p-2 rounded-lg text-stone-400 hover:text-brand-green hover:bg-emerald-50 transition-colors"><svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg></button>)}{(() => {
                        const acts: RowAction[] = [];
                        if (u.role === Role.SCHOOL_ADMIN) { acts.push({ label: 'Edit access code', icon: riIcon(RA_ICON.accessCode), onClick: () => handleEditSchoolCode(u) }); acts.push({ label: 'Meal standard', icon: riIcon(RA_ICON.standard), onClick: () => openDietModal(u) }); acts.push({ label: 'Billing method', icon: riIcon(RA_ICON.billing), onClick: () => openBillingModal(u) }); acts.push({ label: 'Service agreement', icon: '📝', onClick: () => openAgreementAdmin(u) }); acts.push({ label: 'Manage team', icon: riIcon(RA_ICON.team), onClick: () => setTeamSchoolId(u.id) }); }
                        const isCustomer = u.role === Role.PARENT || u.role === Role.SCHOOL_ADMIN;
                        const isInternal = u.role === Role.ADMIN || u.role === Role.SUPER_ADMIN || u.role === Role.STAFF || u.role === Role.DRIVER;
                        if (isCustomer) acts.push({ label: 'View orders', icon: riIcon(RA_ICON.orders), onClick: () => { setExpandedOrderMonths(new Set()); setViewingOrdersUser(u); } });
                        if (u.role === Role.PARENT) acts.push({ label: 'Membership', icon: riIcon(RA_ICON.membership), onClick: () => setMembershipUser(u) });
                        if (isCustomer) acts.push({ label: 'Adjust credit', icon: riIcon(RA_ICON.credit), onClick: () => openCreditModal(u) });
                        if (isInternal && (u.role === Role.STAFF || u.role === Role.DRIVER)) acts.push({ label: u.clockPin ? `Clock number · ${u.clockPin}` : 'Set clock number', icon: '🕐', onClick: () => setClockNumber(u) });
                        acts.push({ label: 'View as user', icon: riIcon(RA_ICON.view), onClick: () => onImpersonate(u.id) });
                        // Role changes only between internal team roles (Super Admin / Staff / Kitchen / Driver).
                        if (isSupportAdmin && u.id !== currentUser?.id && isInternal) {
                            ([[Role.SUPER_ADMIN, 'Make Super Admin'], [Role.ADMIN, 'Make Staff'], [Role.STAFF, 'Make Kitchen'], [Role.DRIVER, 'Make Driver']] as [Role, string][])
                                .filter(([r]) => r !== u.role)
                                .forEach(([r, label], idx) => acts.push({ label, icon: riIcon(RA_ICON.role), divider: idx === 0, onClick: () => { if (window.confirm(`Change ${u.name || 'this user'}'s role to ${r}?`)) handleChangeUserRole(u.id, r); } }));
                        }
                        if (isSupportAdmin && u.id !== currentUser?.id) {
                            acts.push({ label: u.archived ? 'Unarchive' : 'Archive', icon: riIcon(RA_ICON.archive), divider: true, onClick: () => handleArchiveCustomer(u) });
                            if (u.role === Role.SCHOOL_ADMIN || u.role === Role.PARENT) acts.push({ label: 'Change login email', icon: riIcon(RA_ICON.email), onClick: () => handleReassignAccount(u) });
                            acts.push({ label: 'Delete…', icon: riIcon(RA_ICON.trash), danger: true, onClick: () => handleDeleteCustomer(u) });
                        }
                        return <RowActionsMenu items={acts} />;
                    })()}</div></td></tr>
  );
  };

  return (
    <div className="h-full">
        {/* ... (Dashboard, Menu Tabs preserved) ... */}
        {activeTab === 'dashboard' && (() => {
            // Anchor the greeting to Pacific (the business timezone) so it's correct
            // regardless of where this renders — getHours() would otherwise read the
            // runtime's zone (often UTC in hosted/preview environments).
            const hr = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hour: '2-digit', hour12: false }).formatToParts(new Date()).find(p => p.type === 'hour')?.value || '0') % 24;
            const greeting = hr < 5 ? 'Good night' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : hr < 22 ? 'Good evening' : 'Good night';
            const unreadSupport = conversations.filter(c => hasUnreadForStaff(c)).length;
            const fundBalance = Math.max(0, lunchFund.totalRaised - lunchFund.totalGranted);
            const tones: Record<string, string> = {
                amber: 'bg-amber-50 border-amber-200 text-amber-700 hover:border-amber-300',
                rose: 'bg-rose-50 border-rose-200 text-rose-700 hover:border-rose-300',
                orange: 'bg-orange-50 border-orange-200 text-orange-700 hover:border-orange-300',
                sky: 'bg-sky-50 border-sky-200 text-sky-700 hover:border-sky-300',
            };
            const attention = [
                pendingSchools.length > 0 && { key: 'schools', icon: '🏫', label: `${pendingSchools.length} school request${pendingSchools.length === 1 ? '' : 's'}`, hint: 'Awaiting approval', tone: 'amber', onClick: () => goTo('customers') },
                cmd.overdueCount > 0 && { key: 'overdue', icon: '⏰', label: `${cmd.overdueCount} overdue invoice${cmd.overdueCount === 1 ? '' : 's'}`, hint: `$${cmd.overdueTotal.toFixed(2)} past due`, tone: 'rose', onClick: () => goTo('admin', 'finance', 'receivables') },
                cmd.allergyAhead > 0 && { key: 'allergy', icon: '⚠️', label: `${cmd.allergyAhead} allergy-safe meal${cmd.allergyAhead === 1 ? '' : 's'}`, hint: 'Kitchen prep needed', tone: 'orange', onClick: () => goTo('kitchen', 'orders') },
                unreadSupport > 0 && { key: 'support', icon: '💬', label: `${unreadSupport} unread chat${unreadSupport === 1 ? '' : 's'}`, hint: 'Customers waiting', tone: 'sky', onClick: () => goTo('support') },
            ].filter(Boolean) as { key: string; icon: string; label: string; hint: string; tone: string; onClick: () => void }[];
            const chartData = dashRange === '7d'
                ? dashboardStats.chartData.map(d => ({ label: d.name, revenue: d.revenue }))
                : businessStats.weekly;
            const trendUp = cmd.revTrend >= 0;
            return (
            <div className="animate-in fade-in slide-in-from-bottom-4 space-y-6 pb-20">
                {/* Header */}
                <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-4">
                    <div>
                        <h1 className="text-4xl font-black text-stone-800 font-display">{greeting}, {currentUser?.name?.split(' ')[0] || 'Admin'}</h1>
                        <p className="text-stone-500 font-medium">Here's what's happening with your lunch programs today.</p>
                    </div>
                    <span className="bg-white px-4 py-2 rounded-xl text-xs font-bold text-stone-400 border border-stone-100 shadow-sm uppercase tracking-widest">
                        {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                    </span>
                </div>

                {/* Needs attention */}
                {attention.length > 0 ? (
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {attention.map(a => (
                            <button key={a.key} onClick={a.onClick} className={`text-left rounded-2xl border p-4 transition-all ${tones[a.tone]}`}>
                                <div className="flex items-center gap-2">
                                    <span className="text-lg">{a.icon}</span>
                                    <span className="font-black text-sm">{a.label}</span>
                                </div>
                                <p className="text-[11px] font-bold opacity-70 mt-1">{a.hint} →</p>
                            </button>
                        ))}
                    </div>
                ) : (
                    <div className="rounded-2xl border border-emerald-100 bg-emerald-50 px-5 py-3.5 flex items-center gap-2.5">
                        <span className="text-lg">✅</span>
                        <p className="font-black text-emerald-700 text-sm">All clear — nothing needs your attention right now.</p>
                    </div>
                )}

                {/* Hero KPIs */}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
                    {/* Revenue this month + trend */}
                    <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-stone-100 h-40 flex flex-col justify-between relative overflow-hidden group hover:border-emerald-200 transition-all">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-emerald-50 rounded-full -translate-y-1/2 translate-x-1/2 group-hover:scale-110 transition-transform"></div>
                        <div className="relative z-10">
                            <p className="text-xs font-black text-stone-400 uppercase tracking-widest mb-2">Revenue (this month)</p>
                            <p className="text-4xl font-black text-stone-800 font-display">${cmd.revMonth.toFixed(2)}</p>
                        </div>
                        <div className="relative z-10 mt-auto flex items-center gap-2">
                            <span className={`text-[10px] font-black px-2 py-1 rounded-lg ${trendUp ? 'text-emerald-600 bg-emerald-50' : 'text-rose-600 bg-rose-50'}`}>{trendUp ? '▲' : '▼'} {Math.abs(cmd.revTrend).toFixed(0)}%</span>
                            <span className="text-[10px] font-bold text-stone-400">vs last month · confirmed</span>
                        </div>
                    </div>

                    {/* Meals today */}
                    <button onClick={() => goTo('kitchen', 'production')} className="text-left bg-white p-6 rounded-[2rem] shadow-sm border border-stone-100 h-40 flex flex-col justify-between relative overflow-hidden group hover:border-sky-200 transition-all">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-sky-50 rounded-full -translate-y-1/2 translate-x-1/2 group-hover:scale-110 transition-transform"></div>
                        <div className="relative z-10">
                            <p className="text-xs font-black text-stone-400 uppercase tracking-widest mb-2">Meals today</p>
                            <p className="text-4xl font-black text-stone-800 font-display">{cmd.mealsToday}</p>
                        </div>
                        <div className="relative z-10 mt-auto">
                            <span className="text-[10px] font-bold text-sky-600 bg-sky-50 px-2 py-1 rounded-lg">{cmd.mealsTomorrow} tomorrow · view kitchen →</span>
                        </div>
                    </button>

                    {/* Active members + MRR */}
                    <div className="bg-white p-6 rounded-[2rem] shadow-sm border border-stone-100 h-40 flex flex-col justify-between relative overflow-hidden group hover:border-amber-200 transition-all">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-amber-50 rounded-full -translate-y-1/2 translate-x-1/2 group-hover:scale-110 transition-transform"></div>
                        <div className="relative z-10">
                            <p className="text-xs font-black text-stone-400 uppercase tracking-widest mb-2">Active members</p>
                            <p className="text-4xl font-black text-stone-800 font-display">{businessStats.activeMembers}</p>
                        </div>
                        <div className="relative z-10 mt-auto">
                            <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-2 py-1 rounded-lg">★ ${cmd.mrr.toFixed(2)}/mo recurring</span>
                        </div>
                    </div>

                    {/* Outstanding A/R */}
                    <button onClick={() => goTo('admin', 'finance', 'receivables')} className="text-left bg-white p-6 rounded-[2rem] shadow-sm border border-stone-100 h-40 flex flex-col justify-between relative overflow-hidden group hover:border-rose-200 transition-all">
                        <div className="absolute top-0 right-0 w-24 h-24 bg-rose-50 rounded-full -translate-y-1/2 translate-x-1/2 group-hover:scale-110 transition-transform"></div>
                        <div className="relative z-10">
                            <p className="text-xs font-black text-stone-400 uppercase tracking-widest mb-2">Outstanding A/R</p>
                            <p className="text-4xl font-black text-stone-800 font-display">${cmd.arTotal.toFixed(2)}</p>
                        </div>
                        <div className="relative z-10 mt-auto">
                            <span className={`text-[10px] font-bold px-2 py-1 rounded-lg ${cmd.overdueCount > 0 ? 'text-rose-600 bg-rose-50' : 'text-stone-400 bg-stone-50'}`}>{cmd.overdueCount > 0 ? `${cmd.overdueCount} overdue · $${cmd.overdueTotal.toFixed(2)}` : 'all current'} →</span>
                        </div>
                    </button>
                </div>

                {/* Operations + insights strip */}
                <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                    <div className="bg-white rounded-2xl border border-stone-100 p-4 shadow-sm col-span-2 lg:col-span-2">
                        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2">Service load</p>
                        <div className="grid grid-cols-2 gap-3">
                            <div><p className="text-2xl font-black font-display text-stone-800">{cmd.mealsToday}</p><p className="text-[11px] font-bold text-stone-400">today · {cmd.parentTodayCount} parent / {cmd.bulkTodayMeals} school</p></div>
                            <div><p className="text-2xl font-black font-display text-stone-800">{cmd.mealsTomorrow}</p><p className="text-[11px] font-bold text-stone-400">tomorrow · {cmd.parentTmrCount} parent / {cmd.bulkTmrMeals} school</p></div>
                        </div>
                    </div>
                    {[
                        { label: 'Orders (month)', value: cmd.ordersMonth.toLocaleString(), color: 'text-stone-800' },
                        { label: 'Avg order value', value: `$${cmd.aov.toFixed(2)}`, color: 'text-stone-800' },
                        { label: 'Active schools', value: dashboardStats.activeSchoolCount.toLocaleString(), color: 'text-stone-800' },
                    ].map(s => (
                        <div key={s.label} className="bg-white rounded-2xl border border-stone-100 p-4 shadow-sm">
                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{s.label}</p>
                            <p className={`text-2xl font-black font-display mt-1 ${s.color}`}>{s.value}</p>
                        </div>
                    ))}
                </div>

                {/* Who's working right now */}
                <OnTheClockCard onOpen={() => goTo('admin', 'timesheets')} />

                {/* Chart + top schools */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 lg:h-[420px]">
                    <div className="lg:col-span-2 bg-white rounded-[2.5rem] p-8 shadow-xl shadow-stone-200/50 border border-stone-100 flex flex-col">
                        <div className="flex justify-between items-center mb-6">
                            <h3 className="text-xl font-black text-stone-800 font-display">Revenue overview</h3>
                            <div className="inline-flex bg-stone-100 rounded-xl p-1">
                                {(['7d', '8wk'] as const).map(r => (
                                    <button key={r} onClick={() => setDashRange(r)} className={`px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-widest transition-colors ${dashRange === r ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>{r === '7d' ? 'Last 7 days' : '8 weeks'}</button>
                                ))}
                            </div>
                        </div>
                        <div className="flex-1 w-full min-h-0">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f5f5f4" />
                                    <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'bold', fill: '#a8a29e' }} dy={10} />
                                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fontWeight: 'bold', fill: '#a8a29e' }} />
                                    <Tooltip cursor={{ fill: '#f5f5f4', radius: 8 }} formatter={(v: any) => `$${Number(v).toFixed(2)}`} contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0, 0, 0, 0.1)' }} />
                                    <Bar dataKey="revenue" name="Revenue" fill="#2F8F4F" radius={[6, 6, 0, 0]} maxBarSize={48} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>

                    <div className="lg:col-span-1 bg-white rounded-[2.5rem] p-8 shadow-xl shadow-stone-200/50 border border-stone-100 flex flex-col min-h-0">
                        <h3 className="text-xl font-black text-stone-800 font-display mb-6">Top schools</h3>
                        <div className="space-y-4 overflow-y-auto custom-scrollbar">
                            {cmd.topSchools.map((s, idx) => (
                                <div key={s.id} className="flex items-center justify-between gap-3">
                                    <div className="flex items-center gap-3 min-w-0">
                                        <div className="w-8 h-8 rounded-full bg-stone-100 flex items-center justify-center font-black text-stone-500 text-xs shrink-0">{idx + 1}</div>
                                        <p className="font-bold text-sm text-stone-800 truncate">{s.name}</p>
                                    </div>
                                    <span className="font-black text-stone-800 shrink-0 text-sm">${s.rev.toFixed(0)}</span>
                                </div>
                            ))}
                            {cmd.topSchools.length === 0 && <p className="text-stone-400 text-xs italic">No school revenue yet.</p>}
                        </div>
                        {reportData.topItems.length > 0 && (
                            <div className="mt-6 pt-5 border-t border-stone-100">
                                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-3">Top entrées</p>
                                <div className="space-y-2">
                                    {reportData.topItems.slice(0, 3).map((item, idx) => (
                                        <div key={idx} className="flex items-center justify-between gap-3">
                                            <p className="font-bold text-xs text-stone-600 truncate">{item.name}</p>
                                            <span className="font-black text-stone-700 text-xs shrink-0">{item.count}</span>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Liabilities */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    {[
                        { label: 'Wallet credit outstanding', value: `$${businessStats.walletLiability.toFixed(2)}`, hint: 'credit parents can still spend', color: 'text-rose-600' },
                        { label: 'Loyalty points outstanding', value: businessStats.pointsOutstanding.toLocaleString(), hint: `≈ $${(businessStats.pointsOutstanding / 100).toFixed(2)} in rewards`, color: 'text-violet-600' },
                        { label: 'Lunch Fund balance', value: `$${fundBalance.toFixed(2)}`, hint: `$${lunchFund.totalRaised.toFixed(2)} raised`, color: 'text-pink-600' },
                    ].map(s => (
                        <div key={s.label} className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{s.label}</p>
                            <p className={`text-2xl font-black font-display mt-1 ${s.color}`}>{s.value}</p>
                            <p className="text-[11px] font-bold text-stone-400 mt-0.5">{s.hint}</p>
                        </div>
                    ))}
                </div>

                {/* Recent activity (confirmed orders + school invoices) */}
                <div className="bg-white rounded-[2.5rem] p-8 shadow-xl shadow-stone-200/50 border border-stone-100">
                    <div className="flex items-center justify-between mb-6">
                        <h3 className="text-xl font-black text-stone-800 font-display">Recent activity</h3>
                        <button onClick={() => goTo('admin', 'finance')} className="text-[10px] font-black uppercase tracking-widest text-stone-400 hover:text-stone-600 transition-colors">Full ledger →</button>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-left">
                            <thead className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b border-stone-100">
                                <tr>
                                    <th className="pb-4 pl-4">Ref</th>
                                    <th className="pb-4">Date</th>
                                    <th className="pb-4">Type</th>
                                    <th className="pb-4 text-right">Amount</th>
                                    <th className="pb-4 text-right pr-4">Status</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-stone-100">
                                {cmd.recent.map(r => (
                                    <tr key={r.id} className="group hover:bg-stone-50 transition-colors">
                                        <td className="py-4 pl-4 font-mono text-xs font-bold text-stone-500">#{r.id.slice(-6).toUpperCase()}</td>
                                        <td className="py-4 text-sm font-bold text-stone-800">{r.date ? new Date(r.date + 'T00:00:00').toLocaleDateString() : '—'}</td>
                                        <td className="py-4">
                                            <span className={`px-2 py-1 rounded text-[10px] font-black uppercase tracking-wide ${r.kind === 'school' ? 'bg-indigo-50 text-indigo-600' : 'bg-orange-50 text-orange-600'}`}>
                                                {r.kind === 'school' ? 'School' : 'Parent'}
                                            </span>
                                        </td>
                                        <td className="py-4 text-right font-black text-stone-800">${r.amount.toFixed(2)}</td>
                                        <td className="py-4 text-right pr-4">
                                            <span className={`px-2 py-1 rounded text-[10px] font-black uppercase tracking-wide ${r.status === 'invoiced' ? 'bg-amber-50 text-amber-600' : 'bg-emerald-50 text-emerald-600'}`}>
                                                {r.status}
                                            </span>
                                        </td>
                                    </tr>
                                ))}
                                {cmd.recent.length === 0 && (
                                    <tr>
                                        <td colSpan={5} className="py-8 text-center text-stone-400 font-bold text-sm italic">No recent activity yet.</td>
                                    </tr>
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
            );
        })()}

        {/* ... (Menu Tab Preserved) ... */}
        {activeTab === 'menu' && (
             <div className="h-full flex flex-col animate-in fade-in slide-in-from-bottom-4">
                 {/* ... (Standard Menu Rendering Logic) ... */}
                 {!showItemModal && (
                     <>
                        <div className="flex justify-between items-center mb-8">
                            <div className="flex gap-2 p-1 bg-stone-100 rounded-2xl">
                                <button onClick={() => setMenuViewMode('planner')} className={`px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${menuViewMode === 'planner' ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>Planner</button>
                                {currentUser?.role !== Role.STAFF && <button onClick={() => setMenuViewMode('builder')} className={`px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${menuViewMode === 'builder' ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>Order Builder</button>}
                                <button onClick={() => setMenuViewMode('database')} className={`px-6 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${menuViewMode === 'database' ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>Database</button>
                            </div>
                            <div className="flex gap-2">
                                {menuViewMode === 'database' && (
                                    <button onClick={() => setShowImportChooser(true)} className="bg-brand-green text-white px-4 py-2 rounded-xl font-bold text-xs uppercase tracking-widest hover:bg-brand-greenDark transition-colors inline-flex items-center gap-1.5"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 7.5 12 3m0 0L7.5 7.5M12 3v13.5" /></svg>Import</button>
                                )}
                                {menuViewMode === 'database' && (
                                    <button onClick={openCreateModal} className="bg-brand-red text-white px-6 py-2 rounded-xl font-bold text-xs uppercase tracking-widest hover:brightness-95 shadow-lg shadow-brand-red/20 transition-all flex items-center gap-2">
                                        Add Item
                                    </button>
                                )}
                            </div>
                        </div>
                        {menuViewMode === 'builder' && currentUser?.role !== Role.STAFF ? (
                            <OrderBuilder users={users} menuItems={menuItems} currentUser={currentUser} />
                        ) : menuViewMode === 'planner' ? (
                            showTemplateLibrary ? renderTemplateLibrary() : (
                                <div className="flex-1 flex gap-8 min-h-0">
                                {/* ... (Planner UI) ... */}
                                {/* Item Library Sidebar */}
                                <div className="w-80 flex flex-col border-r border-stone-100 pr-8 h-full relative">
                                    <div className="mb-4">
                                        <div className="flex items-center justify-between mb-2">
                                            <h3 className="font-black text-stone-800 text-lg uppercase tracking-tight font-display">Item Library</h3>
                                            <div className="flex gap-2">
                                                <button 
                                                    onClick={() => setShowTemplateLibrary(true)} 
                                                    className="w-10 h-10 rounded-xl bg-stone-50 text-stone-400 hover:bg-stone-100 hover:text-stone-600 flex items-center justify-center transition-colors"
                                                    title="Template Library"
                                                >
                                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
                                                    </svg>
                                                </button>
                                                <button 
                                                    onClick={() => setShowSaveTemplate(true)} 
                                                    className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 hover:bg-emerald-100 flex items-center justify-center transition-colors"
                                                    title="Save Current Menu as Template"
                                                >
                                                    <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2">
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M8 7H5a2 2 0 00-2 2v9a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-3m-1 4l-3 3m0 0l-3-3m3 3V4" />
                                                    </svg>
                                                </button>
                                            </div>
                                        </div>
                                        <div className="relative flex items-center gap-2">
                                            <input placeholder="Search..." value={plannerSearch} onChange={(e) => { setPlannerSearch(e.target.value); setLibraryPage(0); }} className="flex-1 bg-stone-100 border-none rounded-xl py-2 px-4 font-bold text-xs" />
                                            <button
                                                onClick={() => setShowLibraryFilter(s => !s)}
                                                title="Filter by type"
                                                className={`w-9 h-9 shrink-0 rounded-xl flex items-center justify-center transition-colors relative ${libraryFilter !== 'none' ? 'bg-stone-900 text-white' : 'bg-stone-100 text-stone-400 hover:text-stone-600'}`}
                                            >
                                                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2.5"><path strokeLinecap="round" strokeLinejoin="round" d="M3 4h18M6 10h12M10 16h4" /></svg>
                                                {libraryFilter !== 'none' && <span className="absolute -top-1 -right-1 w-2.5 h-2.5 bg-brand-red rounded-full border-2 border-white"></span>}
                                            </button>
                                            {showLibraryFilter && (
                                                <>
                                                    <div className="fixed inset-0 z-20" onClick={() => setShowLibraryFilter(false)} />
                                                    <div className="absolute right-0 top-11 z-30 w-48 bg-white rounded-2xl shadow-xl border border-stone-100 p-2 animate-in fade-in zoom-in-95">
                                                        {([
                                                            { v: 'none', label: 'All items', emoji: '📋' },
                                                            { v: 'emergency', label: 'Emergency', emoji: '🚨' },
                                                            { v: 'family_tray', label: 'Family Tray', emoji: '🍱' },
                                                        ] as const).map(opt => (
                                                            <button
                                                                key={opt.v}
                                                                onClick={() => { setLibraryFilter(opt.v); setLibraryPage(0); setShowLibraryFilter(false); }}
                                                                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold transition-colors ${libraryFilter === opt.v ? 'bg-stone-900 text-white' : 'text-stone-600 hover:bg-stone-50'}`}
                                                            >
                                                                <span>{opt.emoji}</span>{opt.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                    {/* List of items — category tabs unless a type filter / planner is active */}
                                    {(() => {
                                        // The Emergency/Family-Tray planners (and the search filter) override the
                                        // normal category tabs and show that type of item across all categories.
                                        const filterMode: 'none' | 'emergency' | 'family_tray' =
                                            menuContext === 'EMERGENCY' ? 'emergency'
                                            : menuContext === 'FAMILY_TRAY' ? 'family_tray'
                                            : libraryFilter;
                                        const showTabs = filterMode === 'none';
                                        const filteredItems = menuItems.filter(i => {
                                            if (!(i?.name || '').toLowerCase().includes(plannerSearch.toLowerCase())) return false;
                                            if (filterMode === 'emergency') return !!i.isEmergency;
                                            if (filterMode === 'family_tray') return i.category === 'family_tray';
                                            return i.category === libraryCategory;
                                        });
                                        const totalPages = Math.ceil(filteredItems.length / ITEMS_PER_PAGE);
                                        const currentItems = filteredItems.slice(libraryPage * ITEMS_PER_PAGE, (libraryPage + 1) * ITEMS_PER_PAGE);
                                        return (
                                            <>
                                                {showTabs ? (
                                                    <div className="flex gap-1 mb-4 p-1 bg-stone-100 rounded-xl overflow-x-auto">
                                                        {['entree', 'side', 'drink', 'family_tray'].map(c => (
                                                            <button key={c} onClick={() => { setLibraryCategory(c as any); setLibraryPage(0); }} className={`flex-1 py-1.5 px-2 rounded-lg text-[9px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${libraryCategory === c ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>{c.replace('_', ' ')}</button>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div className="mb-4 flex items-center gap-2 px-1">
                                                        <span className={`text-[10px] font-black uppercase tracking-widest px-2.5 py-1 rounded-full ${filterMode === 'emergency' ? 'bg-rose-100 text-brand-red' : 'bg-violet-100 text-violet-600'}`}>
                                                            {filterMode === 'emergency' ? '🚨 Emergency items' : '🍱 Family Tray items'}
                                                        </span>
                                                    </div>
                                                )}
                                                <div className="flex-1 overflow-hidden space-y-2 pr-2">
                                                    {currentItems.length === 0 && <p className="text-xs text-stone-400 font-medium text-center py-6">No items found.</p>}
                                                    {currentItems.map(item => (
                                                        <div key={item.id} draggable onDragStart={(e) => { e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'lib', itemId: item.id })); e.dataTransfer.effectAllowed = 'all'; }} onClick={() => togglePlannerItem(item.id)} title="Drag onto a day, or click to add to the selected day" className={`p-2 rounded-xl border flex items-center gap-3 cursor-grab active:cursor-grabbing transition-all hover:scale-[1.02] ${item.isEmergency ? 'bg-rose-50 border-rose-200 hover:border-brand-red' : item.category === 'family_tray' ? 'bg-violet-50 border-violet-200 hover:border-violet-400' : 'bg-white border-stone-100 hover:border-stone-300'}`}>
                                                            <span className="text-stone-300 text-base leading-none select-none shrink-0" aria-hidden title="Drag me">⠿</span>
                                                            <img src={item.image} className="w-10 h-10 rounded-lg object-cover bg-stone-100" />
                                                            <div className="min-w-0">
                                                                <p className="font-bold text-xs truncate text-stone-800">{item.name}</p>
                                                                {item.isEmergency
                                                                    ? <p className="text-[8px] font-black uppercase tracking-wider text-brand-red leading-none mt-0.5">🚨 Emergency</p>
                                                                    : item.category === 'family_tray'
                                                                        ? <p className="text-[8px] font-black uppercase tracking-wider text-violet-600 leading-none mt-0.5">Family Tray</p>
                                                                        : null}
                                                            </div>
                                                            {(scheduledCounts[item.id] || 0) > 0 && (
                                                                <span title={`Scheduled on ${scheduledCounts[item.id]} day${scheduledCounts[item.id] > 1 ? 's' : ''} this month`} className="ml-auto shrink-0 text-[8px] font-black uppercase tracking-wide bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded-full">✓ Added{scheduledCounts[item.id] > 1 ? ` ×${scheduledCounts[item.id]}` : ''}</span>
                                                            )}
                                                        </div>
                                                    ))}
                                                </div>
                                                {totalPages > 1 && (<div className="mt-4 pt-4 border-t border-stone-100 flex justify-between items-center"><button onClick={() => setLibraryPage(p => Math.max(0, p - 1))} disabled={libraryPage === 0} className="w-8 h-8 rounded-full bg-stone-50 flex items-center justify-center text-stone-400 hover:text-stone-800 disabled:opacity-50">←</button><span className="text-[10px] font-bold text-stone-400">Page {libraryPage + 1}</span><button onClick={() => setLibraryPage(p => (p + 1) * ITEMS_PER_PAGE < filteredItems.length ? p + 1 : p)} disabled={(libraryPage + 1) * ITEMS_PER_PAGE >= filteredItems.length} className="w-8 h-8 rounded-full bg-stone-50 flex items-center justify-center text-stone-400 hover:text-stone-800 disabled:opacity-50">→</button></div>)}
                                            </>
                                        );
                                    })()}
                                </div>
                                {/* Main Calendar Area */}
                                {/* ... (Same as before) ... */}
                                <div className="flex-1 flex flex-col min-h-0 bg-white rounded-[2.5rem] border border-stone-100 shadow-xl shadow-stone-200/50 overflow-hidden relative">
                                    {/* ... Calendar Header & Grid ... */}
                                    <div className="p-6 flex items-center justify-between border-b border-stone-100 bg-stone-50/50">
                                        <div className="flex items-center gap-4">
                                            <h3 className="font-black text-stone-800 text-lg uppercase tracking-tight font-display">{currentPlannerMonth.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</h3>
                                            <div className="flex gap-2">
                                                <button onClick={() => setCurrentPlannerMonth(new Date(currentPlannerMonth.getFullYear(), currentPlannerMonth.getMonth() - 1, 1))} className="w-8 h-8 rounded-full bg-white shadow-sm flex items-center justify-center text-stone-500 hover:text-stone-800">←</button>
                                                <button onClick={() => setCurrentPlannerMonth(new Date(currentPlannerMonth.getFullYear(), currentPlannerMonth.getMonth() + 1, 1))} className="w-8 h-8 rounded-full bg-white shadow-sm flex items-center justify-center text-stone-500 hover:text-stone-800">→</button>
                                            </div>
                                        </div>
                                        <div className="flex items-center gap-3">
                                            <select value={menuContext} onChange={(e) => { setMenuContext(e.target.value); if (libraryCategory === 'family_tray') setLibraryCategory('entree'); setLibraryFilter('none'); setLibraryPage(0); }} className="bg-white border border-stone-200 text-stone-700 text-xs font-bold rounded-xl py-2 px-4 shadow-sm">
                                                <option value="GLOBAL">Global Menu (Default)</option>
                                                {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                            </select>
                                            <button onClick={() => setShowCalendarImport(true)} title="Import a menu PDF and auto-fill this calendar" className="px-4 py-2 rounded-xl font-bold text-xs uppercase tracking-widest transition-all bg-white border border-stone-200 text-stone-600 hover:border-brand-green hover:text-brand-green shadow-sm inline-flex items-center gap-1.5">📄 Import PDF</button>
                                            <button onClick={handleSyncMenu} disabled={isSyncing || isPublished} className={`px-4 py-2 rounded-xl font-bold text-xs uppercase tracking-widest transition-all shadow-lg flex items-center gap-2 ${isPublished ? 'bg-emerald-100 text-emerald-700 shadow-none' : 'bg-stone-900 text-white hover:bg-black shadow-stone-900/20'}`}>{isSyncing ? 'Publishing...' : isPublished ? <>Published <span className="text-lg">✓</span></> : 'Publish Changes'}</button>
                                        </div>
                                    </div>
                                    <div className="flex-1 overflow-y-auto custom-scrollbar p-6">
                                        {/* Colour key so each category is easy to spot before publishing */}
                                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 mb-5">
                                            <span className="text-[9px] font-black uppercase tracking-widest text-stone-300">Key</span>
                                            {([['Entrée', 'bg-white border border-stone-300'], ['Side', 'bg-lime-300'], ['Drink', 'bg-sky-300'], ['Snack', 'bg-purple-300'], ['Condiment', 'bg-amber-300'], ['Family Tray', 'bg-violet-500'], ['Emergency', 'bg-brand-red']] as [string, string][]).map(([label, dot]) => (
                                                <span key={label} className="flex items-center gap-1.5 text-[10px] font-bold text-stone-500"><span className={`w-2.5 h-2.5 rounded-full ${dot}`} />{label}</span>
                                            ))}
                                        </div>

                                        {/* Allergy coverage — flags days an allergic student would have no safe entrée */}
                                        {allergyCoverage.checkedKids > 0 && (
                                            allergyCoverage.problems.length === 0 ? (
                                                <div className="mb-5 flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-emerald-50 border border-emerald-100">
                                                    <span className="text-base">🛡️</span>
                                                    <p className="text-xs font-bold text-emerald-700">Allergy-safe — every allergic student ({allergyCoverage.checkedKids}) has a safe entrée on each menu day{menuContext === 'GLOBAL' ? ' (global menu)' : ''}.</p>
                                                </div>
                                            ) : (
                                                <details className="mb-5 rounded-2xl border-2 border-brand-red/30 bg-rose-50 overflow-hidden">
                                                    <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3">
                                                        <span className="text-base">⚠️</span>
                                                        <p className="text-xs font-black text-brand-red flex-1">{allergyCoverage.problems.length} day{allergyCoverage.problems.length > 1 ? 's' : ''} leave allergic students with no safe entrée</p>
                                                        <span className="text-[10px] font-black uppercase tracking-wide text-brand-red/70">Review</span>
                                                    </summary>
                                                    <div className="px-4 pb-3 space-y-2">
                                                        {allergyCoverage.problems.map(p => (
                                                            <button key={p.dateStr} onClick={() => setSelectedDay(p.day)} className="w-full text-left bg-white rounded-xl border border-rose-100 px-3 py-2 hover:border-brand-red transition-colors">
                                                                <div className="flex items-center justify-between gap-2">
                                                                    <span className="text-xs font-black text-stone-700">{p.day.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</span>
                                                                    <span className="text-[10px] font-black uppercase tracking-wide text-brand-red bg-rose-100 px-2 py-0.5 rounded-full shrink-0">{p.students.length} at risk</span>
                                                                </div>
                                                                <p className="text-[11px] text-stone-500 font-medium mt-0.5 truncate">{p.students.map(s => `${s.name} (${s.allergies.join(', ')})`).join(' · ')}</p>
                                                            </button>
                                                        ))}
                                                    </div>
                                                </details>
                                            )
                                        )}
                                        <p className="text-[11px] font-bold text-stone-400 mb-3 flex items-center gap-1.5"><span className="text-stone-300 text-sm">⠿</span> Drag items from the library onto a day — or drag a scheduled item to another day to move it.</p>
                                        <div className="grid grid-cols-5 gap-4">
                                            {['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map(d => <div key={d} className="text-center text-xs font-black text-stone-300 uppercase tracking-widest mb-2">{d}</div>)}
                                            {plannerDays.map(day => {
                                                const dateStr = formatDateKey(day);
                                                const globalItems = (menuSchedule[dateStr] || []) as string[];
                                                const schoolKey = `${dateStr}::${menuContext}`;
                                                const specificItems = (menuSchedule[schoolKey] || []) as string[];
                                                const displayItems = menuContext === 'GLOBAL' ? globalItems : (menuContext === 'FAMILY_TRAY' || menuContext === 'EMERGENCY') ? specificItems : (specificItems.length > 0 ? specificItems : globalItems);
                                                const isSelected = selectedDay && selectedDay.getTime() === day.getTime();
                                                // Allergy coverage: warn if some allergic kid at THIS school has no safe
                                                // entrée scheduled this day (school-specific contexts only).
                                                const schoolScoped = !['GLOBAL', 'FAMILY_TRAY', 'EMERGENCY'].includes(menuContext);
                                                let allergyGap = 0;
                                                if (schoolScoped) {
                                                    const dayEntrees = displayItems.map(id => menuItems.find(i => i.id === id)).filter(i => i && i.category === 'entree') as MenuItem[];
                                                    if (dayEntrees.length > 0) {
                                                        const kids = users.flatMap(u => u.students || []).filter(s => s.schoolId === menuContext && (s.allergies || []).length > 0);
                                                        allergyGap = kids.filter(s => !dayEntrees.some(e => isItemSafe(s.allergies, e))).length;
                                                    }
                                                }
                                                const holidayLabel = holidays[dateStr];
                                                return (
                                                    <div key={dateStr} onClick={() => setSelectedDay(day)} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; if (dragOverDay !== dateStr) setDragOverDay(dateStr); }} onDragLeave={() => setDragOverDay(d => d === dateStr ? null : d)} onDrop={(e) => handlePlannerDrop(e, day)} className={`min-h-[120px] rounded-2xl p-3 border-2 transition-all cursor-pointer flex flex-col gap-2 ${dragOverDay === dateStr ? 'border-brand-green bg-green-50 ring-2 ring-brand-green/30' : holidayLabel ? 'border-rose-200 bg-rose-50/40' : isSelected ? 'border-orange-400 bg-orange-50/30' : 'border-stone-100 bg-stone-50 hover:border-stone-200'}`}>
                                                        <div className="flex justify-between items-start gap-1">
                                                            <span className={`text-sm font-black ${holidayLabel ? 'text-brand-red' : isSelected ? 'text-orange-600' : 'text-stone-400'}`}>{day.getDate()}</span>
                                                            <div className="flex items-center gap-1 shrink-0">
                                                                {allergyGap > 0 && <span title={`${allergyGap} allergic ${allergyGap > 1 ? 'kids have' : 'kid has'} no safe entrée this day`} className="text-[8px] font-black uppercase tracking-wide bg-brand-red text-white px-1.5 py-0.5 rounded-full">⚠ {allergyGap}</span>}
                                                                {/* Pen: mark this day as a day off / holiday */}
                                                                <button
                                                                    onClick={(e) => { e.stopPropagation(); togglePlannerHoliday(day); }}
                                                                    title={holidayLabel ? `Day off: ${holidayLabel} — click to change` : 'Mark as a day off / holiday'}
                                                                    aria-label="Mark as day off"
                                                                    className={`w-5 h-5 rounded-full flex items-center justify-center transition-colors ${holidayLabel ? 'bg-brand-red text-white' : 'text-stone-300 hover:text-white hover:bg-stone-400'}`}
                                                                >
                                                                    <svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                                                                </button>
                                                            </div>
                                                        </div>
                                                        {holidayLabel && (
                                                            <div className="flex items-center gap-1 text-[10px] font-black uppercase tracking-wide text-brand-red bg-rose-100 px-2 py-1 rounded-lg">
                                                                <span>🚫</span><span className="truncate">{holidayLabel}</span>
                                                            </div>
                                                        )}
                                                        <div className="flex-1 space-y-1">{displayItems.map(id => { const item = menuItems.find(i => i.id === id); if (!item) return null; return <div key={id} draggable onDragStart={(e) => { e.stopPropagation(); e.dataTransfer.setData('text/plain', JSON.stringify({ type: 'move', itemId: id, fromDate: dateStr })); e.dataTransfer.effectAllowed = 'all'; }} title="Drag to another day to move" className={`text-[9px] font-bold px-1.5 py-1 rounded flex items-center gap-1 cursor-grab active:cursor-grabbing ${item.isEmergency ? 'bg-brand-red text-white shadow-sm' : item.category === 'family_tray' ? 'bg-violet-500 text-white shadow-sm' : item.category === 'entree' ? 'bg-white text-stone-800 shadow-sm' : item.category === 'side' ? 'bg-lime-100 text-lime-700 shadow-sm' : item.category === 'drink' ? 'bg-sky-100 text-sky-700 shadow-sm' : item.category === 'snack' ? 'bg-purple-100 text-purple-700 shadow-sm' : item.category === 'condiment' ? 'bg-amber-100 text-amber-700 shadow-sm' : 'bg-stone-200/50 text-stone-500'}`}><span className="opacity-40 select-none shrink-0 text-[8px]" aria-hidden>⠿</span><span onClick={isSelected ? (e) => { e.stopPropagation(); openEditModal(item); } : undefined} title={isSelected ? `Edit ${item.name}` : undefined} className={`truncate flex-1 ${isSelected ? 'cursor-pointer hover:underline' : ''}`}>{item.isEmergency ? `🚨 ${item.name}` : item.name}</span>{isSelected && (<button onClick={(e) => { e.stopPropagation(); togglePlannerItem(id); }} title={`Remove ${item.name} from this day`} aria-label="Remove item" className="shrink-0 w-4 h-4 -mr-0.5 rounded-full bg-black/10 hover:bg-brand-red hover:text-white flex items-center justify-center transition-colors"><svg className="w-2.5 h-2.5" fill="none" stroke="currentColor" strokeWidth="3" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg></button>)}</div> })}</div>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            )
                        ) : (() => {
                            /* DATABASE VIEW */
                            const allDbSelected = filteredDatabaseItems.length > 0 && filteredDatabaseItems.every(i => selectedItemIds.has(i.id));
                            const someDbSelected = filteredDatabaseItems.some(i => selectedItemIds.has(i.id));
                            const toggleAllDb = () => setSelectedItemIds(prev => {
                                const next = new Set(prev);
                                if (filteredDatabaseItems.every(i => prev.has(i.id))) filteredDatabaseItems.forEach(i => next.delete(i.id));
                                else filteredDatabaseItems.forEach(i => next.add(i.id));
                                return next;
                            });
                            return (
                            <div className="flex-1 bg-white rounded-[3rem] shadow-xl shadow-stone-200/50 border border-stone-100 overflow-hidden flex flex-col">
                                <div className="p-6 border-b border-stone-100 flex items-center gap-4">
                                    <button onClick={() => setShowMediaLibrary(true)} title="Media & nutrition — manage item photos and nutrition" className="shrink-0 w-11 h-11 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center transition-colors"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-5 h-5"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12.75V12A2.25 2.25 0 014.5 9.75h15A2.25 2.25 0 0121.75 12v.75m-8.69-6.44l-2.12-2.12a1.5 1.5 0 00-1.061-.44H4.5A2.25 2.25 0 002.25 6v12a2.25 2.25 0 002.25 2.25h15A2.25 2.25 0 0021.75 18V9a2.25 2.25 0 00-2.25-2.25h-5.379a1.5 1.5 0 01-1.06-.44z" /></svg></button>
                                    <input value={databaseSearch} onChange={e => setDatabaseSearch(e.target.value)} placeholder="Search items..." className="flex-1 bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800" />
                                    <div className="flex bg-stone-100 p-1 rounded-xl overflow-x-auto">
                                        {['ALL', 'entree', 'side', 'drink', 'snack', 'condiment', 'family_tray', 'emergency'].map(cat => (
                                            <button key={cat} onClick={() => setDatabaseCategory(cat as any)} className={`px-4 py-2 rounded-lg text-[10px] font-black uppercase tracking-widest transition-all whitespace-nowrap ${databaseCategory === cat ? (cat === 'emergency' ? 'bg-brand-red text-white shadow-sm' : 'bg-white shadow-sm text-stone-800') : (cat === 'emergency' ? 'text-brand-red hover:text-red-600' : 'text-stone-400 hover:text-stone-600')}`}>{cat === 'emergency' ? '🚨 Emergency' : cat.replace('_', ' ')}</button>
                                        ))}
                                    </div>
                                </div>
                                {/* Bulk action bar — appears when items are selected */}
                                {selectedItemIds.size > 0 && (
                                    <div className="px-6 py-3 bg-rose-50 border-b border-rose-100 flex items-center gap-3 animate-in fade-in slide-in-from-top-1">
                                        <span className="text-xs font-black uppercase tracking-widest text-brand-red">{selectedItemIds.size} selected</span>
                                        <button onClick={handleBulkDeleteItems} className="ml-auto px-4 py-2 bg-brand-red text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-red-600 transition-colors shadow-sm">🗑 Delete selected</button>
                                        <button onClick={() => setSelectedItemIds(new Set())} className="px-3 py-2 bg-white border border-stone-200 text-stone-500 rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-stone-50 transition-colors">Clear</button>
                                    </div>
                                )}
                                <div className="flex-1 overflow-y-auto">
                                    <table className="w-full text-left">
                                        <thead className="bg-stone-50 text-stone-400 text-[10px] font-black uppercase tracking-widest sticky top-0 z-10">
                                            <tr><th className="pl-6 pr-2 py-4 w-0"><input type="checkbox" checked={allDbSelected} ref={el => { if (el) el.indeterminate = !allDbSelected && someDbSelected; }} onChange={toggleAllDb} title="Select all" className="w-4 h-4 rounded border-stone-300 text-brand-red focus:ring-brand-red cursor-pointer align-middle" /></th><th className="px-6 py-4">Item Name</th><th className="px-6 py-4">Category</th><th className="px-6 py-4">Price / Jr</th><th className="px-6 py-4">Tags</th><th className="px-6 py-4 text-right">Actions</th></tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-50">
                                            {filteredDatabaseItems.map(item => { const checked = selectedItemIds.has(item.id); return (
                                                <tr key={item.id} className={`transition-colors group ${checked ? 'bg-rose-50/50' : 'hover:bg-stone-50'}`}>
                                                    <td className="pl-6 pr-2 py-4"><input type="checkbox" checked={checked} onChange={() => setSelectedItemIds(prev => { const n = new Set(prev); n.has(item.id) ? n.delete(item.id) : n.add(item.id); return n; })} className="w-4 h-4 rounded border-stone-300 text-brand-red focus:ring-brand-red cursor-pointer align-middle" /></td>
                                                    <td className="px-6 py-4"><div className="flex items-center gap-3"><img src={item.image} className="w-10 h-10 rounded-lg object-cover bg-stone-100" /><div><p className="font-bold text-stone-800 text-sm">{item?.name || 'Unknown'}</p><p className="text-[10px] text-stone-400 line-clamp-1">{item.description}</p></div></div></td>
                                                    <td className="px-6 py-4"><div className="flex flex-wrap items-center gap-1.5"><span className={`px-2 py-1 rounded text-[10px] font-black uppercase tracking-wide ${getItemColor(item.category)}`}>{item.category === 'family_tray' ? 'family tray' : item.category}</span>{item.isEmergency && <span className="px-2 py-1 rounded text-[10px] font-black uppercase tracking-wide bg-rose-100 text-brand-red">🚨 Emergency</span>}{item.isBirthdayTreat && <span className="px-2 py-1 rounded text-[10px] font-black uppercase tracking-wide bg-pink-100 text-pink-600">🎂 Birthday</span>}</div></td>
                                                    <td className="px-6 py-4"><span className="font-bold text-stone-800">${(Number(item.price) || 0).toFixed(2)}</span>{typeof item.juniorPrice === 'number' ? <span className="text-stone-400 text-xs ml-1">Jr ${item.juniorPrice.toFixed(2)}</span> : null}{typeof item.superPrice === 'number' ? <span className="text-stone-400 text-xs ml-1">Sup ${item.superPrice.toFixed(2)}</span> : null}</td>
                                                    <td className="px-6 py-4"><div className="flex flex-wrap gap-1">{(Array.isArray(item.tags) ? item.tags : []).map(t => <span key={t} className="px-1.5 py-0.5 bg-stone-100 text-stone-500 rounded text-[9px] font-bold border border-stone-200">{t}</span>)}</div></td>
                                                    <td className="px-6 py-4 text-right"><div className="flex items-center justify-end gap-2 opacity-70 group-hover:opacity-100 transition-opacity"><button onClick={() => openEditModal(item)} title="Edit" className="p-2 bg-white border border-stone-200 rounded-lg text-stone-600 hover:border-orange-200 hover:text-orange-600 shadow-sm transition-colors">✎</button><button onClick={() => { if (window.confirm(`Delete "${item.name}" from the database?\n\nThis cannot be undone.`)) onDeleteMenuItem(item.id); }} title="Delete" className="p-2 bg-white border border-stone-200 rounded-lg text-stone-400 hover:border-rose-200 hover:text-rose-500 shadow-sm transition-colors">✕</button></div></td>
                                                </tr>
                                            ); })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                            );
                        })()}
                     </>
                 )}
                 {/* ... (Full Page Item Modal) ... */}
                 {showItemModal && (
                  <div className="fixed inset-0 z-50 bg-stone-900/40 backdrop-blur-sm flex items-stretch md:items-center justify-center md:p-6 animate-in fade-in">
                    <div className="bg-white w-full h-full md:h-auto md:max-w-5xl md:max-h-[90vh] md:rounded-[3rem] shadow-2xl border border-stone-100 flex flex-col md:flex-row overflow-hidden relative animate-in zoom-in-95">
                        <button onClick={() => setShowItemModal(false)} className="absolute top-6 right-6 z-50 w-10 h-10 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-500 flex items-center justify-center transition-colors">✕</button>
                        {/* LEFT PANEL: Preview (hidden on mobile so the form stays front & center) */}
                        <div className="hidden md:flex w-full md:w-5/12 bg-stone-50 p-8 md:p-12 flex-col border-r border-stone-100 overflow-y-auto custom-scrollbar">
                            <h3 className="text-stone-400 font-black uppercase tracking-widest text-xs mb-6">Live Preview</h3>
                            <div className="bg-white rounded-[2.5rem] p-6 shadow-xl shadow-stone-200/50 border border-stone-100 mb-8 relative group">
                                <div className="aspect-square rounded-[2rem] bg-stone-100 mb-6 overflow-hidden relative">
                                    <img src={editingItem.image || 'https://via.placeholder.com/150'} className="w-full h-full object-cover" />
                                    <button type="button" onClick={() => setCropTarget({ src: editingItem.image || '', apply: (url) => setEditingItem(prev => prev ? { ...prev, image: url } : prev) })} title="Edit photo — crop, center or replace" className="absolute top-4 left-4 w-9 h-9 rounded-full bg-white/90 backdrop-blur-md shadow-sm border border-white flex items-center justify-center text-stone-700 hover:text-brand-green transition-colors">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} className="w-4 h-4"><path strokeLinecap="round" strokeLinejoin="round" d="M16.862 4.487l1.687-1.688a1.875 1.875 0 112.652 2.652L10.582 16.07a4.5 4.5 0 01-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 011.13-1.897l8.932-8.931zM19.5 7.125L16.875 4.5" /></svg>
                                    </button>
                                    <div className="absolute top-4 right-4 bg-white/90 backdrop-blur-md px-3 py-1 rounded-full text-[10px] font-black uppercase tracking-widest shadow-sm border border-white">
                                        {editingItem.category || 'Category'}
                                    </div>
                                </div>
                                <div>
                                    <h2 className="text-2xl font-black text-stone-800 leading-tight mb-1">{editingItem.name || 'New Item'}</h2>
                                    <p className="text-stone-400 text-xs font-bold line-clamp-2 mb-4">{editingItem.description || 'Description text will appear here...'}</p>
                                    <div className="flex items-center justify-between">
                                        <div className="flex gap-2">{(editingItem.tags || []).map(t => <span key={t} className="px-2 py-1 bg-stone-50 text-stone-400 text-[9px] font-bold uppercase rounded-lg border border-stone-100">{t}</span>)}</div>
                                        <span className="text-xl font-black text-stone-800">${(Number(editingItem.price) || 0).toFixed(2)}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                        {/* RIGHT PANEL: Wizard Form */}
                        <div className="w-full md:w-7/12 bg-white p-6 md:p-12 flex flex-col min-h-0 overflow-hidden">
                            <div className="flex justify-between items-center mb-8 shrink-0">
                                <div>
                                    <h2 className="text-3xl font-black text-stone-800 font-display mb-1">{wizardStep === 1 && "The Dish"}{wizardStep === 2 && "The Business"}{wizardStep === 3 && "The Kitchen"}</h2>
                                    <p className="text-stone-400 text-sm font-medium">{wizardStep === 1 && "Describe the item for the menu."}{wizardStep === 2 && "Set price and dietary rules."}{wizardStep === 3 && "Prep, serve temperature & nutrition."}</p>
                                </div>
                                <div className="flex gap-2">{[1, 2, 3].map(step => <div key={step} className={`w-3 h-3 rounded-full transition-all duration-300 ${wizardStep === step ? 'bg-stone-800 scale-125' : wizardStep > step ? 'bg-stone-800' : 'bg-stone-200'}`}></div>)}</div>
                            </div>
                            <form onSubmit={saveItem} className="flex-1 flex flex-col min-h-0">
                                <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar pr-2">
                                    {wizardStep === 1 && (
                                        <div className="space-y-6 animate-in slide-in-from-right-4">
                                            {/* Basic Details Section */}
                                            <div className="bg-stone-50 p-5 rounded-[2rem] border border-stone-100">
                                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-4 block">Basic Details</label>
                                                <div className="grid grid-cols-2 gap-4 mb-4">
                                                    <div className="col-span-2">
                                                        <label className="text-[9px] font-bold text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Item Name</label>
                                                        <input required placeholder="e.g. Cheese Pizza" value={editingItem.name} onChange={e => setEditingItem({...editingItem, name: e.target.value})} className="w-full bg-white border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 text-lg focus:ring-2 focus:ring-stone-200" />
                                                    </div>
                                                    <div>
                                                        <label className="text-[9px] font-bold text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Category</label>
                                                        <select value={editingItem.category} onChange={e => setEditingItem({...editingItem, category: e.target.value as any})} className="w-full bg-white border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-stone-200">
                                                            <option value="entree">Entree</option>
                                                            <option value="side">Side</option>
                                                            <option value="drink">Drink</option>
                                                            <option value="snack">Snack</option>
                                                            <option value="condiment">Condiment</option>
                                                            <option value="family_tray">Family Tray</option>
                                                        </select>
                                                    </div>
                                                    <div>
                                                        <div className="flex items-center justify-between ml-1 mb-1">
                                                            <label className="text-[9px] font-bold text-stone-400 uppercase tracking-widest block">Image URL</label>
                                                            <button type="button" onClick={generateItemPhoto} disabled={!!itemAiBusy} title="Generate a photo from the dish name with AI" className="text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-md bg-purple-100 text-purple-700 hover:bg-purple-200 disabled:opacity-50">{itemAiBusy === 'photo' ? '✨ Generating…' : '✨ AI'}</button>
                                                        </div>
                                                        <input placeholder="https://..." value={editingItem.image} onChange={e => setEditingItem({...editingItem, image: e.target.value})} className="w-full bg-white border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 text-sm focus:ring-2 focus:ring-stone-200" />
                                                    </div>
                                                </div>
                                                <div>
                                                    <div className="flex items-center justify-between ml-1 mb-1">
                                                        <label className="text-[9px] font-bold text-stone-400 uppercase tracking-widest block">Description</label>
                                                        <button type="button" onClick={generateItemDescription} disabled={!!itemAiBusy} title="Write a description from the dish name with AI" className="text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 hover:bg-emerald-200 disabled:opacity-50">{itemAiBusy === 'desc' ? '✨ Writing…' : '✨ AI'}</button>
                                                    </div>
                                                    <textarea placeholder="Describe the meal..." value={editingItem.description} onChange={e => setEditingItem({...editingItem, description: e.target.value})} className="w-full h-20 bg-white border border-stone-200 rounded-xl py-3 px-4 font-medium text-stone-600 resize-none focus:ring-2 focus:ring-stone-200" />
                                                </div>
                                                {/* Quick flags — the team knows what these are, so just a checkbox each */}
                                                <div className="flex flex-wrap gap-4 mt-4">
                                                    <label className="flex items-center gap-2 cursor-pointer select-none">
                                                        <input type="checkbox" checked={!!editingItem.isEmergency} onChange={e => setEditingItem({ ...editingItem, isEmergency: e.target.checked })} className="w-4 h-4 accent-rose-500" />
                                                        <span className="text-xs font-bold text-stone-700">🚨 Emergency meal</span>
                                                    </label>
                                                    <label className="flex items-center gap-2 cursor-pointer select-none">
                                                        <input type="checkbox" checked={!!editingItem.isBirthdayTreat} onChange={e => setEditingItem({ ...editingItem, isBirthdayTreat: e.target.checked })} className="w-4 h-4 accent-pink-500" />
                                                        <span className="text-xs font-bold text-stone-700">🎂 Birthday treat</span>
                                                    </label>
                                                </div>
                                            </div>
                                            
                                            {/* Tags */}
                                            <div className="bg-orange-50 p-5 rounded-[2rem] border border-orange-100">
                                                <label className="text-[10px] font-black text-orange-400 uppercase tracking-widest mb-4 block">Dietary Tags</label>
                                                <div className="flex flex-wrap gap-2">
                                                    {DIETARY_TAGS.map(tag => {
                                                        const normTag = tag.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join(' ');
                                                        const selected = editingItem.tags?.includes(normTag);
                                                        // Can't claim a diet tag that contradicts a selected allergen (e.g. Nut Free + Peanuts).
                                                        const blocked = !selected && tagConflictsWithAllergens(normTag, editingItem.nutrition?.allergens || []);
                                                        return (
                                                        <button
                                                            key={tag}
                                                            type="button"
                                                            disabled={blocked}
                                                            title={blocked ? "Conflicts with a selected allergen" : undefined}
                                                            onClick={() => toggleTag(tag)}
                                                            className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase border transition-all ${selected ? 'bg-orange-500 text-white border-orange-500 shadow-md shadow-orange-500/30' : blocked ? 'bg-stone-50 text-stone-300 border-stone-100 cursor-not-allowed line-through' : 'bg-white text-orange-300 border-orange-100 hover:border-orange-200 hover:text-orange-500'}`}
                                                        >
                                                            {tag}
                                                        </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>

                                        </div>
                                    )}
                                    {wizardStep === 2 && (
                                        <div className="space-y-8 animate-in slide-in-from-right-4">
                                            <div className="grid grid-cols-3 gap-4">
                                                <div>
                                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-2 block">Regular Price</label>
                                                    <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-stone-400 text-lg">$</span><input type="number" step="0.01" value={editingItem.price} onChange={e => setEditingItem({...editingItem, price: parseFloat(e.target.value)})} className="w-full bg-white border-2 border-stone-100 rounded-2xl py-4 pl-7 pr-2 font-black text-stone-800 text-xl focus:border-stone-800 focus:ring-0 outline-none" /></div>
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-2 block">Junior Price</label>
                                                    <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-stone-400 text-lg">$</span><input type="number" step="0.01" placeholder="—" value={editingItem.juniorPrice ?? ''} onChange={e => setEditingItem({...editingItem, juniorPrice: e.target.value === '' ? null : parseFloat(e.target.value)})} className="w-full bg-white border-2 border-stone-100 rounded-2xl py-4 pl-7 pr-2 font-black text-stone-800 text-xl focus:border-stone-800 focus:ring-0 outline-none" /></div>
                                                </div>
                                                <div>
                                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-2 block">Super Price</label>
                                                    <div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-stone-400 text-lg">$</span><input type="number" step="0.01" placeholder="—" value={editingItem.superPrice ?? ''} onChange={e => setEditingItem({...editingItem, superPrice: e.target.value === '' ? null : parseFloat(e.target.value)})} className="w-full bg-white border-2 border-stone-100 rounded-2xl py-4 pl-7 pr-2 font-black text-stone-800 text-xl focus:border-stone-800 focus:ring-0 outline-none" /></div>
                                                </div>
                                            </div>
                                            <p className="-mt-4 text-[11px] text-stone-400 font-medium ml-1">Leave a size <b>blank</b> to hide it (not offered — e.g. one-size milk). Enter <b>0</b> to offer it at the Regular price.</p>
                                            {/* Paid upgrades (Halal / Organic / …) — sits right under the prices */}
                                            <div className="p-5 rounded-2xl bg-emerald-50 border border-emerald-100">
                                                <label className="text-[10px] font-black text-emerald-600 uppercase tracking-widest mb-1 block">Paid Upgrades</label>
                                                <p className="text-emerald-700/70 text-xs mb-3">Optional add-ons a parent can choose for this item (e.g. Halal, Organic). Each adds its price on top.</p>
                                                <div className="space-y-2 mb-3">
                                                    {(editingItem.options || []).map(o => (
                                                        <div key={o.id} className="bg-white rounded-xl border border-emerald-100 p-2">
                                                            <div className="flex items-center gap-2">
                                                                <span className="flex-1 font-bold text-stone-700 text-sm pl-1">{o.label}</span>
                                                                <div className="relative w-28">
                                                                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-stone-400 font-bold text-sm">+$</span>
                                                                    <input type="number" step="0.25" min="0" value={o.priceDelta} onChange={e => setItemOptionPrice(o.id, parseFloat(e.target.value) || 0)} className="w-full bg-stone-50 rounded-lg py-1.5 pl-7 pr-2 font-bold text-stone-800 text-sm border border-stone-100 outline-none focus:ring-2 focus:ring-emerald-200" />
                                                                </div>
                                                                <button type="button" onClick={() => removeItemOption(o.id)} className="w-7 h-7 rounded-lg bg-stone-50 hover:bg-rose-50 text-stone-400 hover:text-brand-red flex items-center justify-center shrink-0">✕</button>
                                                            </div>
                                                            {/* A standard-named upgrade (e.g. 'Halal') auto-hides at that standard's
                                                                schools; this lets you hide OTHER upgrades (e.g. Organic Grass Fed)
                                                                where they can't be sourced for a standard. */}
                                                            {!MEAL_STANDARDS.some(s => slugifyOption(s) === slugifyOption(o.label)) ? (
                                                                <div className="flex items-center flex-wrap gap-1.5 mt-2 pl-1">
                                                                    <span className="text-[9px] font-black text-stone-400 uppercase tracking-wide">Hide at:</span>
                                                                    {MEAL_STANDARDS.map(std => {
                                                                        const on = (o.excludeStandards || []).includes(std);
                                                                        return (
                                                                            <button key={std} type="button" onClick={() => toggleItemOptionExclude(o.id, std)} className={`px-2 py-0.5 rounded-md text-[9px] font-black uppercase tracking-wide border transition-colors ${on ? 'bg-rose-50 border-rose-200 text-brand-red' : 'bg-white border-stone-200 text-stone-400 hover:border-stone-300'}`}>{std} schools</button>
                                                                        );
                                                                    })}
                                                                </div>
                                                            ) : (
                                                                /* For a standard upgrade (e.g. Organic) the photo replaces the base
                                                                   image at certified schools — parents recognize the real organic
                                                                   product, so a branded carton beats a stamped conventional one. */
                                                                <div className="flex items-center gap-2 mt-2 pl-1">
                                                                    <span className="text-[9px] font-black text-stone-400 uppercase tracking-wide shrink-0">{o.label} photo</span>
                                                                    <input placeholder="https://… (shown at certified schools)" value={o.image || ''} onChange={e => setItemOptionImage(o.id, e.target.value)} className="flex-1 min-w-0 bg-stone-50 rounded-lg py-1.5 px-2 text-xs font-bold border border-stone-100 outline-none focus:ring-2 focus:ring-emerald-200" />
                                                                    {o.image && <img src={o.image} className="w-7 h-7 rounded-md object-cover border border-stone-200 shrink-0" />}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ))}
                                                    {(editingItem.options || []).length === 0 && <p className="text-xs text-stone-400 italic">No upgrades yet.</p>}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    {UPGRADE_PRESETS.filter(p => !(editingItem.options || []).some(o => o.id === slugifyOption(p))).map(p => (
                                                        <button key={p} type="button" onClick={() => addItemOption(p)} className="px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide bg-white border border-emerald-200 text-emerald-600 hover:bg-emerald-100 transition-colors">+ {p}</button>
                                                    ))}
                                                    <div className="flex items-center gap-1">
                                                        <input value={newOptionLabel} onChange={e => setNewOptionLabel(e.target.value)} placeholder="Custom…" className="w-28 bg-white rounded-lg py-1.5 px-2 text-xs font-bold border border-emerald-100 outline-none focus:ring-2 focus:ring-emerald-200" />
                                                        <button type="button" onClick={() => addItemOption(newOptionLabel)} disabled={!newOptionLabel.trim()} className="px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase bg-emerald-500 text-white disabled:opacity-40">Add</button>
                                                    </div>
                                                </div>
                                            </div>

                                        </div>
                                    )}
                                    {/* STEP 3 — The Kitchen: prep, serve temperature & nutrition together */}
                                    {wizardStep === 3 && (
                                        <div className="space-y-6 animate-in slide-in-from-right-4">
                                            {/* Kitchen prep — cooks-only, never shown to parents */}
                                            <div className="bg-stone-50 p-5 rounded-[2rem] border border-stone-100">
                                                <label className="text-[10px] font-black text-stone-500 uppercase tracking-widest mb-3 block">🍳 Kitchen prep <span className="text-stone-400 normal-case font-bold tracking-normal">· cooks only, not shown to parents</span></label>
                                                <div className="mb-3">
                                                    <label className="text-[9px] font-bold text-stone-400 uppercase tracking-widest ml-1 mb-1 block">Serving size / portion</label>
                                                    <input value={editingItem.portion || ''} onChange={e => setEditingItem({ ...editingItem, portion: e.target.value })} placeholder="e.g. 1 cup · 1/2 cup · 8 oz" className="w-full bg-white border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-700 text-sm focus:ring-2 focus:ring-stone-200 outline-none" />
                                                    <p className="text-[11px] text-stone-400 font-medium mt-1 ml-1">How much per order — guides the chef's prep, and makes the AI nutrition estimate match this portion.</p>
                                                </div>
                                                {['entree', 'family_tray'].includes(editingItem.category || '') ? (
                                                    <>
                                                        <textarea placeholder="Recipe / prep notes for the cook plan (e.g. bake 20 min at 375°)…" value={editingItem.kitchenNotes || ''} onChange={e => setEditingItem({ ...editingItem, kitchenNotes: e.target.value })} className="w-full h-20 bg-white border border-stone-200 rounded-xl py-3 px-4 font-medium text-stone-600 resize-none focus:ring-2 focus:ring-stone-200 mb-3" />
                                                        <div className="flex items-center gap-2 mb-4">
                                                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Par level</label>
                                                            <input type="number" min="0" placeholder="—" value={editingItem.parLevel ?? ''} onChange={e => setEditingItem({ ...editingItem, parLevel: e.target.value === '' ? undefined : Math.max(0, parseInt(e.target.value) || 0) })} className="w-24 bg-white border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-center focus:ring-2 focus:ring-stone-200 outline-none" />
                                                            <span className="text-[11px] text-stone-400 font-medium">min count to keep ready — the board flags days that run below it</span>
                                                        </div>
                                                        {(() => {
                                                            const cat = editingItem.category || '';
                                                            const effPacked = typeof editingItem.prePacked === 'boolean' ? editingItem.prePacked : !['entree', 'family_tray'].includes(cat);
                                                            return (
                                                                <label className="flex items-center gap-3 cursor-pointer select-none">
                                                                    <button type="button" onClick={() => setEditingItem({ ...editingItem, prePacked: !effPacked })} className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${effPacked ? 'bg-brand-green' : 'bg-stone-300'}`}>
                                                                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-transform ${effPacked ? 'translate-x-5' : ''}`} />
                                                                    </button>
                                                                    <span className="text-xs font-bold text-stone-600">📦 Pre-packed — no cooking <span className="text-stone-400 font-medium">(shows under “Grab &amp; pack” on the board)</span></span>
                                                                </label>
                                                            );
                                                        })()}
                                                        <div className="flex items-center gap-2 mt-4">
                                                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Packing</label>
                                                            <select value={editingItem.packStyle || 'cup'} onChange={e => setEditingItem({ ...editingItem, packStyle: e.target.value })} className="bg-white border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-sm focus:ring-2 focus:ring-stone-200 outline-none">
                                                                <option value="cup">Portion cups (default)</option>
                                                                <option value="hotdog">Hot dogs — 36/pan</option>
                                                                <option value="hamburger">Hamburgers — 30/pan</option>
                                                                <option value="burrito">Burritos — 28/pan</option>
                                                                <option value="potato">Baked potatoes — 28/pan</option>
                                                                <option value="rectangle">Rectangle (chx legs) — 14/pan</option>
                                                            </select>
                                                            <span className="text-[11px] text-stone-400 font-medium">how it packs into pans on the kitchen board</span>
                                                        </div>
                                                    </>
                                                ) : (
                                                    <div className="bg-white p-3 rounded-xl border border-stone-100 flex items-center gap-2">
                                                        <span className="text-lg">📦</span>
                                                        <span className="text-xs font-bold text-stone-600">Pre-packed — drinks, sides &amp; snacks are grab &amp; pack <span className="text-stone-400 font-medium">(no cooking)</span></span>
                                                    </div>
                                                )}
                                            </div>

                                            {/* Serve temperature — entrées only (hot vs cold dish), exclusive */}
                                            {editingItem.category === 'entree' && (
                                                <div className="bg-orange-50 p-5 rounded-[2rem] border border-orange-100">
                                                    <label className="text-[10px] font-black text-orange-400 uppercase tracking-widest mb-2 block">Serve temperature</label>
                                                    <div className="flex gap-2">
                                                        {(['Hot', 'Cold'] as const).map(tmp => {
                                                            const on = editingItem.tags?.includes(tmp);
                                                            return (
                                                                <button key={tmp} type="button"
                                                                    onClick={() => setEditingItem(prev => { const base = (prev.tags || []).filter(x => x !== 'Hot' && x !== 'Cold'); return { ...prev, tags: on ? base : [...base, tmp] }; })}
                                                                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-all ${on ? (tmp === 'Hot' ? 'bg-rose-500 text-white border-rose-500 shadow-md shadow-rose-500/30' : 'bg-sky-500 text-white border-sky-500 shadow-md shadow-sky-500/30') : 'bg-white text-stone-400 border-stone-200 hover:border-stone-300'}`}>
                                                                    {tmp === 'Hot' ? '🔥 Hot' : '❄️ Cold'}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Nutrition Facts */}
                                            <div className="bg-emerald-50 p-5 rounded-[2rem] border border-emerald-100">
                                                <div className="flex items-center justify-between mb-4">
                                                    <label className="text-[10px] font-black text-emerald-600 uppercase tracking-widest block">Nutrition Facts</label>
                                                    <button type="button" onClick={generateItemNutrition} disabled={!!itemAiBusy} title="Estimate nutrition from the dish name with AI" className="text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-700 hover:bg-emerald-200 disabled:opacity-50">{itemAiBusy === 'nutrition' ? '✨ Filling…' : '✨ AI'}</button>
                                                </div>
                                                {(() => {
                                                    const n = editingItem.nutrition;
                                                    const macro = (key: 'proteinG'|'carbsG'|'fatG'|'fiberG'|'sugarG'|'sodiumMg', legacy: 'protein'|'carbs'|'fat'|null, label: string, unit: string) => {
                                                        const numVal = (n as any)?.[key];
                                                        const display = (numVal ?? (legacy && (n as any)?.[legacy] ? parseNutrientNumber((n as any)[legacy]) : '')) as number | '';
                                                        return (
                                                            <div className="text-center">
                                                                <input
                                                                    type="number" step="0.1" min="0" placeholder="0"
                                                                    value={display}
                                                                    onChange={e => {
                                                                        const v = e.target.value === '' ? undefined : (parseFloat(e.target.value) || 0);
                                                                        const next: any = { ...editingItem.nutrition!, [key]: v };
                                                                        if (legacy) next[legacy] = v == null ? '' : `${v}${unit}`;
                                                                        setEditingItem({ ...editingItem, nutrition: next });
                                                                    }}
                                                                    className="w-full bg-white rounded-xl p-2 text-xs font-bold text-center border border-emerald-100 text-emerald-800 mb-1 focus:ring-2 focus:ring-emerald-200 outline-none"
                                                                />
                                                                <span className="text-[9px] font-bold text-emerald-400 uppercase">{label}</span>
                                                            </div>
                                                        );
                                                    };
                                                    return (
                                                        <div className="grid grid-cols-4 gap-2 mb-4">
                                                            <div className="text-center">
                                                                <input placeholder="0" type="number" min="0" value={n?.calories ?? ''} onChange={e => setEditingItem({...editingItem, nutrition: {...editingItem.nutrition!, calories: parseInt(e.target.value) || 0}})} className="w-full bg-white rounded-xl p-2 text-xs font-bold text-center border border-emerald-100 text-emerald-800 mb-1 focus:ring-2 focus:ring-emerald-200 outline-none" />
                                                                <span className="text-[9px] font-bold text-emerald-400 uppercase">Cal</span>
                                                            </div>
                                                            {macro('proteinG', 'protein', 'Prot (g)', 'g')}
                                                            {macro('carbsG', 'carbs', 'Carb (g)', 'g')}
                                                            {macro('fatG', 'fat', 'Fat (g)', 'g')}
                                                            {macro('fiberG', null, 'Fiber (g)', 'g')}
                                                            {macro('sugarG', null, 'Sugar (g)', 'g')}
                                                            {macro('sodiumMg', null, 'Sodium (mg)', 'mg')}
                                                        </div>
                                                    );
                                                })()}
                                                <div className="flex flex-wrap gap-2">
                                                    {ALLERGEN_LIST.map(a => {
                                                        const selected = editingItem.nutrition?.allergens?.includes(a);
                                                        const blocked = !selected && allergenConflictsWithTags(a, editingItem.tags || []);
                                                        return (
                                                        <button
                                                            key={a}
                                                            type="button"
                                                            disabled={blocked}
                                                            title={blocked ? "Remove the conflicting dietary tag first" : undefined}
                                                            onClick={() => {
                                                                const current = editingItem.nutrition?.allergens || [];
                                                                const next = current.includes(a) ? current.filter(x => x !== a) : [...current, a];
                                                                setEditingItem({...editingItem, nutrition: {...editingItem.nutrition!, allergens: next}});
                                                            }}
                                                            className={`px-3 py-1.5 rounded-lg text-[10px] font-bold uppercase transition-all border ${selected ? 'bg-rose-50 border-rose-200 text-rose-600' : blocked ? 'bg-stone-50 border-stone-100 text-stone-300 cursor-not-allowed line-through' : 'bg-white border-emerald-100 text-emerald-600/60 hover:text-emerald-600'}`}
                                                        >
                                                            {a}
                                                        </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                                <div className="pt-6 mt-4 border-t border-stone-100 flex justify-between gap-4 shrink-0">
                                    {wizardStep > 1 ? <button type="button" onClick={() => setWizardStep(prev => prev - 1)} className="px-8 py-4 bg-stone-100 text-stone-600 font-bold rounded-2xl uppercase text-xs hover:bg-stone-200 transition-colors">Back</button> : <button type="button" onClick={() => setShowItemModal(false)} className="px-8 py-4 bg-stone-100 text-stone-500 font-bold rounded-2xl uppercase text-xs hover:bg-stone-200 transition-colors">Cancel</button>}
                                    {wizardStep < 3 ? <button type="button" onClick={() => { stepAdvancedAtRef.current = Date.now(); setWizardStep(prev => prev + 1); }} className="flex-1 py-4 bg-stone-900 text-white font-black rounded-2xl uppercase text-xs hover:bg-black shadow-xl transition-all">Next Step</button> : <button type="submit" className="flex-1 py-4 bg-emerald-500 text-white font-black rounded-2xl uppercase text-xs hover:bg-emerald-600 shadow-xl shadow-emerald-200 transition-all">Finish & Save</button>}
                                </div>
                            </form>
                        </div>
                    </div>
                  </div>
                 )}
             </div>
        )}



        {activeTab === 'leads' && (() => {
            const customerEmails = new Set(users.map(u => String(u.email || '').toLowerCase()).filter(Boolean));
            const statusPill: Record<string, string> = { new: 'bg-sky-50 text-sky-600', contacted: 'bg-amber-50 text-amber-600', won: 'bg-emerald-50 text-emerald-600', lost: 'bg-stone-100 text-stone-400' };
            const StatusSelect = ({ k, value }: { k: string; value: string }) => (
                <select value={value} onChange={e => setLeadStatus(k, e.target.value)} onClick={e => e.stopPropagation()} className={`text-[10px] font-black uppercase tracking-wide rounded-lg px-2 py-1 outline-none cursor-pointer border-0 ${statusPill[value] || statusPill.new}`}>
                    {['new', 'contacted', 'won', 'lost'].map(s => <option key={s} value={s}>{s}</option>)}
                </select>
            );
            const demand = leadsData?.demand || [];
            const inquiries = leadsData?.inquiries || [];
            return (
                <div className="h-full animate-in fade-in slide-in-from-bottom-4 space-y-6 pb-20">
                    <div>
                        <p className="text-stone-500 font-medium text-sm">Schools and parents who aren't customers yet. They move to Customers automatically once they sign up.</p>
                    </div>

                    {leadsLoading && !leadsData ? (
                        <p className="text-center text-stone-400 font-bold py-10">Loading…</p>
                    ) : (
                    <>
                        {/* Pending applications — compact rows */}
                        {pendingSchools.length > 0 && (
                            <div>
                                <h3 className="text-[11px] font-black text-stone-400 uppercase tracking-widest mb-2">Pending applications · {pendingSchools.length}</h3>
                                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm overflow-hidden divide-y divide-stone-50">
                                    {pendingSchools.map(u => (
                                        <div key={u.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50/50">
                                            <p className="font-bold text-stone-800 text-sm truncate flex-1 min-w-0">{u.schoolName || u.name}</p>
                                            <a href={`mailto:${u.email}`} className="text-[12px] text-stone-400 hover:text-brand-green truncate hidden sm:block w-48">{u.email}</a>
                                            <span className="text-[12px] text-stone-400 truncate hidden md:block w-28">{u.city || '—'}</span>
                                            <div className="flex gap-1.5 shrink-0">
                                                <button onClick={() => handleApproveSchool(u)} className="px-3 py-1 bg-brand-green text-white rounded-lg text-[10px] font-black uppercase tracking-wide hover:bg-brand-greenDark transition-colors">Approve</button>
                                                <button onClick={() => handleRejectSchool(u)} className="px-2.5 py-1 bg-stone-100 text-stone-500 rounded-lg text-[10px] font-black uppercase tracking-wide hover:bg-stone-200 transition-colors">Decline</button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* School demand — airtable-style rows, expand to see parents */}
                        <div>
                            <h3 className="text-[11px] font-black text-stone-400 uppercase tracking-widest mb-2">School demand · parents waiting for their school</h3>
                            {demand.length === 0 ? (
                                <div className="bg-white rounded-2xl border border-stone-100 px-4 py-6 text-center shadow-sm text-sm font-medium text-stone-400">No school requests yet — they appear when a parent's school isn't listed.</div>
                            ) : (
                                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm overflow-hidden">
                                    <div className="hidden sm:flex items-center gap-3 px-4 py-2 bg-stone-50 text-[10px] font-black text-stone-400 uppercase tracking-widest">
                                        <span className="flex-1">School</span><span className="w-32">Location</span><span className="w-16 text-right">Waiting</span><span className="w-20 text-right">Students</span><span className="w-16 text-right">Joined</span><span className="w-24 text-center">Status</span>
                                    </div>
                                    <div className="divide-y divide-stone-50">
                                        {demand.map(g => {
                                            const joined = g.parents.filter((p: any) => customerEmails.has(String(p.email || '').toLowerCase())).length;
                                            const open = expandedLead === g.key;
                                            return (
                                                <div key={g.key}>
                                                    <div className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50/50 cursor-pointer" onClick={() => setExpandedLead(open ? null : g.key)}>
                                                        <div className="flex-1 min-w-0 flex items-center gap-1.5">
                                                            <svg className={`w-3.5 h-3.5 text-stone-300 shrink-0 transition-transform ${open ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth={3} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5l7 7-7 7" /></svg>
                                                            <span className="font-bold text-stone-800 text-sm truncate">{g.schoolName}</span>
                                                            {g.website && <a href={/^https?:\/\//.test(g.website) ? g.website : `https://${g.website}`} target="_blank" rel="noopener noreferrer" onClick={e => e.stopPropagation()} className="text-brand-green hover:underline text-[11px] shrink-0">↗</a>}
                                                        </div>
                                                        <span className="text-[12px] text-stone-400 truncate w-32 hidden sm:block">{[g.city, g.state].filter(Boolean).join(', ') || '—'}</span>
                                                        <span className="w-16 text-right"><span className="text-[10px] font-black bg-brand-green/10 text-brand-green px-2 py-0.5 rounded-full">{g.count}</span></span>
                                                        <span className="w-20 text-right text-[12px] font-bold text-stone-500 hidden sm:block">{g.estStudents > 0 ? `~${g.estStudents}` : '—'}</span>
                                                        <span className="w-16 text-right text-[12px] font-bold text-emerald-600 hidden sm:block">{joined || '—'}</span>
                                                        <span className="w-24 flex justify-center" onClick={e => e.stopPropagation()}><StatusSelect k={g.key} value={g.status} /></span>
                                                        <button type="button" onClick={e => { e.stopPropagation(); deleteLead(g.key, g.schoolName); }} title="Delete this lead" aria-label="Delete this lead" className="shrink-0 p-1.5 rounded-lg text-stone-300 hover:text-brand-red hover:bg-rose-50 transition-colors"><svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button>
                                                    </div>
                                                    {open && (
                                                        <div className="px-4 pb-3 pt-1 bg-stone-50/40 flex flex-wrap gap-1.5">
                                                            {g.parents.map((p: any, i: number) => {
                                                                const isJoined = customerEmails.has(String(p.email || '').toLowerCase());
                                                                return p.email
                                                                    ? <button key={i} type="button" onClick={() => composeEmailTo(p.email, p.name)} title={`Email ${p.name || p.email}${p.phone ? ` · ${p.phone}` : ''}`} className={`text-[11px] font-bold px-2 py-1 rounded-lg inline-flex items-center gap-1 ${isJoined ? 'bg-emerald-50 text-emerald-600' : 'bg-white border border-stone-100 text-stone-500 hover:bg-emerald-50 hover:text-brand-green'}`}><svg className="w-3 h-3 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>{p.name || p.email}{isJoined ? ' ✓' : ''}</button>
                                                                    : <span key={i} className="text-[11px] font-bold px-2 py-1 rounded-lg bg-white border border-stone-100 text-stone-400">{p.name || 'No email'}</span>;
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>

                        {/* School inquiries — compact rows */}
                        <div>
                            <h3 className="text-[11px] font-black text-stone-400 uppercase tracking-widest mb-2">School inquiries · from the sales page</h3>
                            {inquiries.length === 0 ? (
                                <div className="bg-white rounded-2xl border border-stone-100 px-4 py-6 text-center shadow-sm text-sm font-medium text-stone-400">No inquiries yet — “Book a call” submissions from /for-schools land here.</div>
                            ) : (
                                <div className="bg-white rounded-2xl border border-stone-100 shadow-sm overflow-hidden divide-y divide-stone-50">
                                    {inquiries.map(l => (
                                        <div key={l.key} className="flex items-center gap-3 px-4 py-2.5 hover:bg-stone-50/50">
                                            <span className="font-bold text-stone-800 text-sm truncate flex-1 min-w-0" title={l.message || ''}>{l.school || l.name}</span>
                                            <a href={`mailto:${l.email}`} className="text-[12px] text-stone-400 hover:text-brand-green truncate hidden sm:block w-48">{l.email}</a>
                                            <span className="text-[12px] text-stone-400 w-20 hidden md:block">{l.phone || '—'}</span>
                                            <span className="text-[12px] text-stone-400 w-20 hidden md:block">{l.createdAt ? new Date(l.createdAt).toLocaleDateString() : ''}</span>
                                            {l.email && (
                                                <button type="button" onClick={() => composeEmailTo(l.email, l.school || l.name)} title="Email this lead" aria-label="Email this lead" className="shrink-0 p-1.5 rounded-lg text-stone-400 hover:text-brand-green hover:bg-emerald-50 transition-colors">
                                                    <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /></svg>
                                                </button>
                                            )}
                                            <span className="shrink-0"><StatusSelect k={l.key} value={l.status} /></span>
                                            <button type="button" onClick={() => deleteLead(l.key, l.school || l.name)} title="Delete this lead" aria-label="Delete this lead" className="shrink-0 p-1.5 rounded-lg text-stone-300 hover:text-brand-red hover:bg-rose-50 transition-colors"><svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg></button>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </>
                    )}
                </div>
            );
        })()}

        {activeTab === 'customers' && (
            <div className="h-full bg-white rounded-[3rem] p-8 shadow-xl shadow-stone-200/50 border border-stone-100 flex flex-col animate-in fade-in slide-in-from-bottom-4">
                <div className="flex justify-between items-center mb-8">
                    <div><h2 className="text-2xl font-black text-stone-800 font-display">Customer Management</h2><p className="text-stone-500 font-medium text-sm">{users.filter(u => u.role === Role.PARENT).length} Parents • {users.filter(u => u.role === Role.SCHOOL_ADMIN).length} Schools</p></div>
                    <div className="flex gap-4 items-center"><button onClick={copySchoolInviteLink} title="Copy a signup link to send a school" className="bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-xl py-3 px-4 font-black uppercase text-[11px] tracking-widest transition-colors whitespace-nowrap">{schoolInviteCopied ? 'Link copied!' : '🏫 Invite a school'}</button><input placeholder="Search users..." value={userSearch} onChange={(e) => setUserSearch(e.target.value)} className="bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800 w-64" /><select value={filterRole} onChange={(e) => setFilterRole(e.target.value as any)} className="bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800"><option value="ALL">All</option><option value={Role.PARENT}>Parents</option><option value={Role.SCHOOL_ADMIN}>Schools</option></select></div>
                </div>
                {pendingSchools.length > 0 && (
                    <div className="mb-6 bg-amber-50 border border-amber-200 rounded-2xl p-5">
                        <div className="flex items-center gap-2 mb-3">
                            <span className="text-lg">🏫</span>
                            <h3 className="font-black text-stone-800 font-display">School requests</h3>
                            <span className="text-[10px] font-black uppercase tracking-widest text-amber-700 bg-amber-100 px-2 py-0.5 rounded-full">{pendingSchools.length} pending</span>
                        </div>
                        <div className="space-y-2">
                            {pendingSchools.map(u => (
                                <div key={u.id} className="flex items-center justify-between gap-3 bg-white rounded-xl border border-amber-100 p-3">
                                    <div className="min-w-0">
                                        <p className="font-black text-stone-800 text-sm truncate">{u.schoolName || u.name || 'Unnamed school'}</p>
                                        <p className="text-[11px] text-stone-500 font-medium truncate">{[u.name, u.email, u.phone].filter(Boolean).join(' · ') || 'No contact on file'}</p>
                                    </div>
                                    <div className="flex gap-2 shrink-0">
                                        <button onClick={() => handleApproveSchool(u)} className="px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-[10px] font-black uppercase tracking-wide hover:bg-emerald-600 transition-colors">Approve</button>
                                        <button onClick={() => handleRejectSchool(u)} className="px-3 py-1.5 bg-white border border-stone-200 text-stone-500 rounded-lg text-[10px] font-black uppercase tracking-wide hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-colors">Decline</button>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
                {selectedUserIds.size > 0 && (
                    <div className="mb-4 px-5 py-3 bg-rose-50 border border-rose-100 rounded-2xl flex items-center gap-3 animate-in fade-in slide-in-from-top-1">
                        <span className="text-xs font-black uppercase tracking-widest text-brand-red">{selectedUserIds.size} selected</span>
                        <button onClick={handleBulkArchiveCustomers} disabled={bulkBusy} className="ml-auto px-4 py-2 bg-stone-900 text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-black transition-colors shadow-sm disabled:opacity-40">🗄️ Archive selected</button>
                        <button onClick={handleBulkDeleteCustomers} disabled={bulkBusy} className="px-4 py-2 bg-brand-red text-white rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-red-600 transition-colors shadow-sm disabled:opacity-40">🗑 Delete selected</button>
                        <button onClick={() => setSelectedUserIds(new Set())} disabled={bulkBusy} className="px-3 py-2 bg-white border border-stone-200 text-stone-500 rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-stone-50 transition-colors disabled:opacity-40">Clear</button>
                    </div>
                )}
                <div className="flex-1 overflow-y-auto custom-scrollbar pr-2">
                    {(() => {
                        const matched = users.filter(u => (u.role === Role.PARENT || u.role === Role.SCHOOL_ADMIN) && (filterRole === 'ALL' || u.role === filterRole) && ((u.name || '').toLowerCase().includes(userSearch.toLowerCase()) || (u.email || '').toLowerCase().includes(userSearch.toLowerCase())));
                        const activeRows = matched.filter(u => !u.archived);
                        const archivedRows = matched.filter(u => u.archived);
                        const eligible = matched.filter(u => isSupportAdmin && u.id !== currentUser?.id);
                        const allUsersSelected = eligible.length > 0 && eligible.every(u => selectedUserIds.has(u.id));
                        const someUsersSelected = eligible.some(u => selectedUserIds.has(u.id));
                        const toggleAllUsers = () => setSelectedUserIds(prev => {
                            const n = new Set(prev);
                            if (eligible.every(u => prev.has(u.id))) eligible.forEach(u => n.delete(u.id));
                            else eligible.forEach(u => n.add(u.id));
                            return n;
                        });
                        const head = (<thead className="bg-stone-50 text-stone-400 text-[10px] font-black uppercase tracking-widest sticky top-0 z-10"><tr><th className="pl-6 pr-2 py-4 rounded-tl-2xl w-0">{isSupportAdmin && <input type="checkbox" checked={allUsersSelected} ref={el => { if (el) el.indeterminate = !allUsersSelected && someUsersSelected; }} onChange={toggleAllUsers} title="Select all" className="w-4 h-4 rounded border-stone-300 text-brand-red focus:ring-brand-red cursor-pointer align-middle" />}</th><th className="px-6 py-4">Name / Email</th><th className="px-6 py-4">Role</th><th className="px-6 py-4">Balance</th><th className="px-6 py-4">Students/School</th><th className="px-6 py-4 text-right rounded-tr-2xl">Actions</th></tr></thead>);
                        return (
                          <>
                            <table className="w-full text-left border-collapse">{head}<tbody className="divide-y divide-stone-50">{activeRows.map(renderUserRow)}</tbody></table>
                            {activeRows.length === 0 && <p className="text-center text-stone-400 font-bold text-sm py-10">No active accounts match.</p>}
                            {archivedRows.length > 0 && (
                              <details className="mt-6 group/arch">
                                <summary className="cursor-pointer list-none flex items-center gap-2 px-4 py-3 rounded-2xl bg-stone-50 hover:bg-stone-100 transition-colors">
                                  <span className="text-base">🗄️</span>
                                  <span className="text-xs font-black uppercase tracking-widest text-stone-500">Archived accounts</span>
                                  <span className="text-[10px] font-black bg-stone-200 text-stone-500 px-2 py-0.5 rounded-full">{archivedRows.length}</span>
                                  <span className="ml-auto text-[10px] font-bold text-stone-400 group-open/arch:hidden">Tap to view</span>
                                </summary>
                                <table className="w-full text-left border-collapse mt-2">{head}<tbody className="divide-y divide-stone-50">{archivedRows.map(renderUserRow)}</tbody></table>
                              </details>
                            )}
                          </>
                        );
                    })()}
                </div>
            </div>
        )}

        {/* ADMINISTRATION — internal team (admins, kitchen staff, drivers) */}
        {activeTab === 'administration' && (
            <div className="h-full bg-white rounded-[3rem] p-8 shadow-xl shadow-stone-200/50 border border-stone-100 flex flex-col animate-in fade-in slide-in-from-bottom-4">
                <div className="flex flex-col sm:flex-row sm:justify-between sm:items-center gap-4 mb-8">
                    <div>
                        <h2 className="text-2xl font-black text-stone-800 font-display">Team</h2>
                        <p className="text-stone-500 font-medium text-sm">{users.filter(u => [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.DRIVER].includes(u.role)).length} internal accounts — Super Admins, Staff, Kitchen &amp; Drivers.</p>
                    </div>
                    <div className="flex gap-3 items-center flex-wrap">
                        <button onClick={() => { setInviteOpen(v => !v); if (!inviteOpen) loadInvites(); }} title="Invite a teammate by email — they get a one-time link with their role already set" className="bg-brand-green text-white hover:bg-brand-greenDark rounded-xl py-3 px-4 font-black uppercase text-[11px] tracking-widest transition-colors whitespace-nowrap shadow-md shadow-brand-green/20">＋ Invite teammate</button>
                        <button onClick={() => window.open('/timeclock', '_blank')} title="Open the front-desk time-clock kiosk" className="bg-sky-50 text-sky-700 hover:bg-sky-100 rounded-xl py-3 px-4 font-black uppercase text-[11px] tracking-widest transition-colors whitespace-nowrap">🕐 Time-clock kiosk</button>
                        <button onClick={setKioskCode} title="Set the code that unlocks the kiosk tablet" className="bg-stone-100 text-stone-600 hover:bg-stone-200 rounded-xl py-3 px-4 font-black uppercase text-[11px] tracking-widest transition-colors whitespace-nowrap">⚙️ Kiosk code</button>
                        <input placeholder="Search team..." value={teamSearch} onChange={(e) => setTeamSearch(e.target.value)} className="bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800 w-56" />
                        <select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value as any)} className="bg-stone-50 border-none rounded-xl py-3 px-4 font-bold text-stone-800">
                            <option value="ALL">All</option><option value={Role.SUPER_ADMIN}>Super Admin</option><option value={Role.ADMIN}>Staff</option><option value={Role.STAFF}>Kitchen</option><option value={Role.DRIVER}>Drivers</option>
                        </select>
                    </div>
                </div>

                {/* Invite panel — email + role; the invite carries the role so there's no promote-after step */}
                {inviteOpen && (
                    <div className="mb-6 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-4">
                        <div className="flex flex-wrap items-center gap-2">
                            <input type="email" value={invEmail} onChange={e => { setInvEmail(e.target.value); setInvMsg(''); }} onKeyDown={e => { if (e.key === 'Enter') sendTeamInvite(); }} placeholder="teammate@email.com" className="flex-1 min-w-[220px] bg-white border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-emerald-200" />
                            <select value={invRole} onChange={e => setInvRole(e.target.value as any)} className="bg-white border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-700 text-sm outline-none">
                                <option value="STAFF">Kitchen</option>
                                <option value="DRIVER">Driver</option>
                                {currentUser?.role === Role.SUPER_ADMIN && <option value="ADMIN">Staff (office)</option>}
                                {currentUser?.role === Role.SUPER_ADMIN && <option value="SUPER_ADMIN">Super Admin</option>}
                            </select>
                            <button onClick={sendTeamInvite} disabled={invBusy} className="px-5 py-2.5 bg-brand-green text-white rounded-xl font-black uppercase text-[11px] tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-50">{invBusy ? 'Sending…' : 'Send invite'}</button>
                        </div>
                        {invMsg && <p className="text-[12px] font-bold text-stone-600 mt-2">{invMsg}</p>}
                        {invList.length > 0 && (
                            <div className="mt-3 space-y-1.5">
                                {invList.map(iv => (
                                    <div key={iv.id} className="flex items-center gap-3 bg-white rounded-xl border border-stone-100 px-3 py-2">
                                        <span className="font-bold text-stone-700 text-sm flex-1 min-w-0 truncate">{iv.email}</span>
                                        <span className="text-[10px] font-black uppercase tracking-wide bg-stone-100 text-stone-500 px-2 py-0.5 rounded">{iv.roleLabel}</span>
                                        <span className={`text-[10px] font-black uppercase tracking-wide px-2 py-0.5 rounded ${iv.status === 'pending' ? 'bg-amber-50 text-amber-600' : 'bg-stone-100 text-stone-400'}`}>{iv.status}</span>
                                        {iv.status === 'pending' && (
                                            <button onClick={() => { try { navigator.clipboard.writeText(`${window.location.origin}/?invite=${iv.id}`); setInvMsg('✓ Link copied.'); } catch { /* noop */ } }} className="text-[11px] font-black text-stone-400 hover:text-stone-700 uppercase tracking-wide">Copy link</button>
                                        )}
                                        <button onClick={() => revokeInvite(iv.id)} className="text-[11px] font-black text-rose-400 hover:text-rose-600 uppercase tracking-wide">{iv.status === 'pending' ? 'Revoke' : 'Remove'}</button>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
                <div className="flex-1 overflow-y-auto custom-scrollbar pr-2">
                    {(() => {
                        const internal = [Role.ADMIN, Role.SUPER_ADMIN, Role.STAFF, Role.DRIVER];
                        const q = teamSearch.toLowerCase();
                        const rows = users.filter(u => internal.includes(u.role) && (teamFilter === 'ALL' || u.role === teamFilter) && ((u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q)));
                        const active = rows.filter(u => !u.archived);
                        const head = (<thead className="bg-stone-50 text-stone-400 text-[10px] font-black uppercase tracking-widest sticky top-0 z-10"><tr><th className="pl-6 pr-2 py-4 rounded-tl-2xl w-0"></th><th className="px-6 py-4">Name / Email</th><th className="px-6 py-4">Role</th><th className="px-6 py-4">Balance</th><th className="px-6 py-4">Students/School</th><th className="px-6 py-4 text-right rounded-tr-2xl">Actions</th></tr></thead>);
                        return (
                            <>
                                <table className="w-full text-left border-collapse">{head}<tbody className="divide-y divide-stone-50">{active.map(renderUserRow)}</tbody></table>
                                {active.length === 0 && <p className="text-center text-stone-400 font-bold text-sm py-10">No team accounts match. Share the staff signup link to add kitchen staff or drivers.</p>}
                            </>
                        );
                    })()}
                </div>
            </div>
        )}

        {/* MY TIME — clock in/out + personal shift history (kitchen staff) */}
        {activeTab === 'mytime' && (() => {
            const fmtDur = (m: number) => `${Math.floor(m / 60)}h ${m % 60}m`;
            const fmtDay = (s: string) => new Date(s + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
            const fmtT = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—';
            const closed = myShifts.filter(e => e.clockOutAt);
            const total = closed.reduce((s, e) => s + (e.durationMins || 0), 0);
            const onClock = !!myClock?.open;
            const openSinceMins = onClock && myClock?.open?.clockInAt ? Math.max(0, Math.round((Date.now() - new Date(myClock.open.clockInAt).getTime()) / 60000)) : 0;
            const todayLive = (myClock?.todayMins || 0) + openSinceMins;
            return (
                <div className="h-full animate-in fade-in slide-in-from-bottom-4 max-w-2xl mx-auto">
                    <p className="text-stone-500 font-medium text-sm mb-5">Clock in and out at the front-desk time-clock tablet using your number. Your hours show here.</p>

                    {/* Live clock status */}
                    <div className={`rounded-[2rem] p-6 shadow-sm mb-4 border ${onClock ? 'bg-emerald-50 border-emerald-100' : 'bg-white border-stone-100'}`}>
                        <div className="flex items-center justify-between gap-4">
                            <div className="flex items-center gap-3 min-w-0">
                                <span className={`w-3 h-3 rounded-full shrink-0 ${onClock ? 'bg-emerald-500 animate-pulse' : 'bg-stone-300'}`} />
                                <div className="min-w-0">
                                    <p className={`font-black font-display text-lg leading-tight ${onClock ? 'text-emerald-700' : 'text-stone-800'}`}>{onClock ? "You're clocked in" : "You're clocked out"}</p>
                                    <p className="text-[11px] font-bold text-stone-400">{onClock ? `Since ${fmtT(myClock?.open?.clockInAt)} · ${fmtDur(openSinceMins)} on this shift` : 'Clock in at the front-desk tablet to start a shift.'}</p>
                                </div>
                            </div>
                            <div className="text-right shrink-0">
                                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Today</p>
                                <p className={`text-2xl font-black font-display ${onClock ? 'text-emerald-700' : 'text-stone-800'}`}>{fmtDur(todayLive)}</p>
                            </div>
                        </div>
                    </div>

                    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                        <div className="flex items-center justify-between mb-4">
                            <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Recent shifts</h3>
                            <span className="text-sm font-bold text-stone-400">{fmtDur(total)} total</span>
                        </div>
                        {closed.length === 0 ? (
                            <p className="text-sm text-stone-400 font-bold py-6 text-center">No shifts yet — they'll show here once you clock in and out.</p>
                        ) : (
                            <div className="divide-y divide-stone-50">
                                {closed.map(e => (
                                    <div key={e.id} className="flex items-center justify-between gap-3 py-3">
                                        <div><p className="font-black text-stone-800 text-sm">{fmtDay(e.date)}</p><p className="text-[11px] font-bold text-stone-400">{fmtT(e.clockInAt)} → {fmtT(e.clockOutAt)}</p></div>
                                        <span className="font-black text-stone-800">{fmtDur(e.durationMins)}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                </div>
            );
        })()}

        {activeTab === 'integrations' && (() => {
            const s = integStatus;
            const pill = (tone: string) => (({ ok: 'bg-emerald-50 text-emerald-600', warn: 'bg-amber-50 text-amber-600', off: 'bg-stone-100 text-stone-400', neutral: 'bg-sky-50 text-sky-600' } as any)[tone] || 'bg-stone-100 text-stone-400');
            const BRAND: Record<string, { bg: string; mark: string; white?: boolean }> = {
                quickbooks: { bg: 'bg-[#2CA01C]', mark: 'qb', white: true },
                ai: { bg: 'bg-gradient-to-br from-violet-500 to-fuchsia-500', mark: '🤖', white: true },
                webhooks: { bg: 'bg-stone-100', mark: '🪝' },
                payments: { bg: 'bg-[#635BFF]', mark: 'S', white: true },
                email: { bg: 'bg-stone-100', mark: '✉️' },
                gps: { bg: 'bg-stone-100', mark: '🛰️' },
                maps: { bg: 'bg-[#1A73E8]', mark: 'G', white: true },
                status: { bg: 'bg-stone-100', mark: '📊' },
            };
            const tile = (id: string, big?: boolean) => {
                const b = BRAND[id] || BRAND.status;
                return <span className={`${big ? 'w-14 h-14 text-2xl' : 'w-11 h-11 text-lg'} ${b.bg} ${b.white ? 'text-white font-black' : ''} rounded-2xl flex items-center justify-center shrink-0`}>{b.mark}</span>;
            };
            const INTEGRATIONS: { id: string; name: string; desc: string; kind: 'panel' | 'info' | 'external'; href?: string }[] = [
                { id: 'ai', name: 'AI', desc: 'API keys for OpenAI, Claude, OpenRouter & Gemini — powers menu PDF reading, nutrition & photos.', kind: 'panel' },
                { id: 'quickbooks', name: 'QuickBooks', desc: 'Sync staff timesheets to QuickBooks Online.', kind: 'panel' },
                { id: 'webhooks', name: 'Webhooks', desc: 'Send new parent & school contacts to your tools.', kind: 'panel' },
                { id: 'payments', name: 'Payments', desc: 'Card payments, subscriptions & invoicing (Stripe).', kind: 'info' },
                { id: 'email', name: 'Email', desc: 'Transactional & blast email (ZeptoMail).', kind: 'info' },
                { id: 'gps', name: 'GPS tracking', desc: 'Live van tracking & route history (Tuqiang) + van names.', kind: 'panel' },
                { id: 'maps', name: 'Google Maps', desc: 'Address autocomplete & the live van map.', kind: 'info' },
                { id: 'status', name: 'Status page', desc: 'Public uptime & incident history.', kind: 'external', href: 'https://status.catertots.com/' },
            ];
            const statusOf = (id: string): { label: string; tone: string } => {
                switch (id) {
                    case 'ai': { const n = aiCfgStatus ? Object.values(aiCfgStatus.providers || {}).filter((p: any) => p?.set).length : 0; return n ? { label: `${n} key${n === 1 ? '' : 's'} set`, tone: 'ok' } : { label: 'Not set', tone: 'off' }; }
                    case 'quickbooks': return s?.quickbooks?.connected ? { label: 'Connected', tone: 'ok' } : { label: 'Not connected', tone: 'off' };
                    case 'webhooks': return webhooks.length ? { label: `${webhooks.length} endpoint${webhooks.length === 1 ? '' : 's'}`, tone: 'ok' } : { label: 'None yet', tone: 'off' };
                    case 'payments': return s?.stripe?.configured ? { label: 'Configured', tone: 'ok' } : { label: 'Not set', tone: 'off' };
                    case 'email': return s?.email?.configured ? { label: 'Configured', tone: 'ok' } : { label: 'Not set', tone: 'off' };
                    case 'gps': return s?.tuqiang?.configured ? { label: 'Configured', tone: 'ok' } : { label: 'Not set', tone: 'off' };
                    case 'maps': return s?.maps?.configured ? { label: 'Configured', tone: 'ok' } : { label: 'Not set', tone: 'off' };
                    case 'status': return { label: 'External', tone: 'neutral' };
                    default: return { label: '', tone: 'off' };
                }
            };
            const INFO_META: Record<string, { provider: string; env: string[]; blurb: string; extra?: string | null }> = {
                payments: { provider: 'Stripe', env: ['STRIPE_SECRET_KEY'], blurb: 'Card payments, the billing portal, subscriptions and invoicing all run on Stripe.' },
                email: { provider: s?.email?.provider || 'ZeptoMail', env: ['ZEPTOMAIL_TOKEN', 'EMAIL_FROM'], blurb: 'All transactional email — receipts, reminders, digests and email blasts — sends through this provider.', extra: s?.email?.from ? `From: ${s.email.from}` : null },
                gps: { provider: 'Tuqiang', env: ['TUQIANG_ACCESS_KEY', 'TUQIANG_ACCESS_SECRET'], blurb: 'Powers live van tracking and route-history replay on the Drivers map.' },
                maps: { provider: 'Google Maps', env: ['VITE_GOOGLE_MAPS_API_KEY'], blurb: 'Address autocomplete on signup and the live van map.' },
            };
            const openCfg = integDetail ? INTEGRATIONS.find(i => i.id === integDetail) : null;
            return (
                <div className="h-full animate-in fade-in slide-in-from-bottom-4 space-y-6 pb-20">
                    {/* Header — shows a back button + the open integration when drilled in */}
                    <div className="flex items-center gap-3">
                        {openCfg && (
                            <button onClick={() => setIntegDetail(null)} className="w-10 h-10 rounded-xl bg-stone-100 hover:bg-stone-200 text-stone-600 flex items-center justify-center transition-colors shrink-0 text-lg" title="All integrations">←</button>
                        )}
                        {openCfg && tile(openCfg.id)}
                        <div className="min-w-0">
                            <h1 className="text-3xl font-black text-stone-800 font-display truncate">{openCfg ? openCfg.name : 'All Integrations'}</h1>
                            <p className="text-stone-500 font-medium text-sm mt-0.5">{openCfg ? openCfg.desc : 'Connect CaterTots to the tools you already use.'}</p>
                        </div>
                    </div>

                    {/* GRID — default view: one uniform card per integration */}
                    {!integDetail && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
                            {INTEGRATIONS.map(it => {
                                const st = statusOf(it.id);
                                const cta = it.kind === 'external' ? 'Open ↗' : it.kind === 'panel' ? 'Manage' : 'View';
                                const go = () => it.kind === 'external' ? window.open(it.href, '_blank', 'noopener') : setIntegDetail(it.id);
                                return (
                                    <button key={it.id} onClick={go} className="text-left bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm hover:shadow-md hover:border-stone-200 transition-all flex flex-col gap-4">
                                        <div className="flex items-start justify-between gap-2">
                                            {tile(it.id)}
                                            <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide ${pill(st.tone)}`}>{st.label}</span>
                                        </div>
                                        <div className="min-w-0">
                                            <h3 className="font-black text-stone-800">{it.name}</h3>
                                            <p className="text-[13px] font-medium text-stone-500 mt-0.5 leading-snug">{it.desc}</p>
                                        </div>
                                        <span className="mt-auto inline-flex items-center gap-1 text-[11px] font-black uppercase tracking-widest text-brand-green">{cta}</span>
                                    </button>
                                );
                            })}

                            {/* SYSTEM CONTROLS — communications kill switch, sized to match the integration tiles */}
                            {(() => {
                                const rows: { key: 'emailEnabled' | 'notificationsEnabled'; icon: string; name: string }[] = [
                                    { key: 'emailEnabled', icon: '✉️', name: 'Outbound email' },
                                    { key: 'notificationsEnabled', icon: '🔔', name: 'Notifications' },
                                ];
                                const anyOff = commsCfg && (!commsCfg.emailEnabled || !commsCfg.notificationsEnabled);
                                return (
                                    <div className={`rounded-[2rem] border p-6 shadow-sm flex flex-col gap-4 ${anyOff ? 'bg-rose-50 border-rose-200' : 'bg-white border-stone-100'}`}>
                                        <div className="flex items-start justify-between gap-2">
                                            <span className="w-11 h-11 rounded-2xl bg-stone-100 flex items-center justify-center text-lg shrink-0">🛑</span>
                                            <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide ${pill(anyOff ? 'warn' : 'ok')}`}>{anyOff ? 'A channel off' : 'All on'}</span>
                                        </div>
                                        <div className="min-w-0">
                                            <h3 className="font-black text-stone-800">Communications</h3>
                                            <p className="text-[13px] font-medium text-stone-500 mt-0.5 leading-snug">Emergency kill switch — turn a channel off to halt all outgoing messages on it.</p>
                                        </div>
                                        <div className="mt-auto space-y-1">
                                            {rows.map(r => {
                                                const on = commsCfg ? (commsCfg as any)[r.key] : true;
                                                const busy = commsSaving === r.key;
                                                return (
                                                    <div key={r.key} className="flex items-center justify-between gap-2">
                                                        <span className="text-[13px] font-bold text-stone-700 truncate">{r.icon} {r.name}</span>
                                                        <button
                                                            disabled={busy || !commsCfg}
                                                            onClick={() => toggleComms(r.key, !on)}
                                                            aria-label={`Toggle ${r.name}`}
                                                            className={`relative w-11 h-6 rounded-full shrink-0 transition-colors disabled:opacity-50 ${on ? 'bg-brand-green' : 'bg-stone-300'}`}>
                                                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${on ? 'translate-x-5' : ''} ${busy ? 'animate-pulse' : ''}`} />
                                                        </button>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                );
                            })()}
                        </div>
                    )}

                    {/* AI — detail view */}
                    {integDetail === 'ai' && (
                        <AiSettingsPanel onSaved={(d) => setAiCfgStatus(d)} />
                    )}

                    {/* GPS tracking — detail view (van-name mapping + delivery geofence zones) */}
                    {integDetail === 'gps' && (
                        <div className="space-y-6">
                            <GpsSettingsPanel />
                            <DeliveryZonesPanel />
                        </div>
                    )}

                    {/* Webhooks — detail view */}
                    {integDetail === 'webhooks' && (
                    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                        <div className="flex items-start justify-between gap-3">
                            <div>
                                <h3 className="font-black text-stone-800 flex items-center gap-2">🪝 Webhooks</h3>
                                <p className="text-[13px] font-medium text-stone-500 mt-0.5">Get a POST whenever a new parent or school signs up — point it at Zapier/Make (or any URL) to auto-add contacts to Mailchimp, Brevo, a CRM, a sheet… Add as many endpoints as you need.</p>
                            </div>
                            <span className="text-[10px] font-black uppercase tracking-wide bg-stone-100 text-stone-400 px-2.5 py-1 rounded-lg shrink-0">{webhooks.length} endpoint{webhooks.length === 1 ? '' : 's'}</span>
                        </div>

                        {/* Add new */}
                        <div className="mt-4 grid sm:grid-cols-[minmax(0,1fr)_10rem_auto] gap-2">
                            <input value={newWebhookUrl} onChange={e => setNewWebhookUrl(e.target.value)} placeholder="https://hooks.zapier.com/…" className="bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
                            <input value={newWebhookLabel} onChange={e => setNewWebhookLabel(e.target.value)} placeholder="Label (optional)" className="bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-brand-green" />
                            <button onClick={createWebhook} disabled={webhookBusy === 'create'} className="px-5 py-3 bg-brand-green text-white rounded-xl font-black uppercase text-[11px] tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-40 whitespace-nowrap">{webhookBusy === 'create' ? 'Adding…' : '+ Add'}</button>
                        </div>
                        {webhookMsg && <p className="text-[12px] font-bold text-stone-500 mt-2">{webhookMsg}</p>}

                        {/* Events every endpoint receives */}
                        {webhookEvents.length > 0 && (
                            <div className="mt-4 rounded-2xl bg-stone-50 border border-stone-100 p-4">
                                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2">Events delivered <span className="normal-case tracking-normal text-stone-300">· {webhookEvents.length} types</span></p>
                                <div className="flex flex-wrap gap-1.5">
                                    {webhookEvents.map(ev => <code key={ev} className="text-[11px] font-mono text-stone-600 bg-white border border-stone-200 rounded-lg px-2 py-1">{ev}</code>)}
                                </div>
                            </div>
                        )}

                        {/* List */}
                        <div className="mt-4 space-y-2.5">
                            {webhooks.length === 0 ? (
                                <p className="text-sm text-stone-400 font-medium text-center py-6">No webhooks yet. Add a URL above to start receiving new-contact events.</p>
                            ) : webhooks.map(w => {
                                const ok = typeof w.lastStatus === 'number' && w.lastStatus >= 200 && w.lastStatus < 300;
                                const failed = (w.failureCount || 0) > 0;
                                const revealed = !!revealedSecrets[w.id];
                                return (
                                    <div key={w.id} className={`rounded-2xl border p-4 ${w.active ? 'bg-stone-50 border-stone-100' : 'bg-stone-50/60 border-stone-100 opacity-70'}`}>
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    {w.label && <span className="font-black text-stone-800 text-sm">{w.label}</span>}
                                                    <span className={`text-[9px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded ${w.active ? 'bg-emerald-50 text-emerald-600' : 'bg-stone-200 text-stone-500'}`}>{w.active ? 'Active' : 'Paused'}</span>
                                                    {!w.active && w.autoDisabledAt && <span className="text-[9px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded bg-rose-100 text-rose-600" title={w.autoDisabledReason || ''}>Auto-paused</span>}
                                                    {w.lastStatus != null && <span className={`text-[9px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded ${ok ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'}`}>last: {String(w.lastStatus)}</span>}
                                                </div>
                                                {!w.active && w.autoDisabledAt && <p className="text-[11px] font-bold text-rose-500 mt-1">{w.autoDisabledReason || 'Auto-paused after repeated failures.'} Fix the endpoint, then Resume.</p>}
                                                <p className="text-[12px] font-mono text-stone-500 truncate mt-1">{w.url}</p>
                                                <p className="text-[11px] font-bold text-stone-400 mt-1">
                                                    {(w.events || []).join(', ') || 'all events'}
                                                    {w.lastDeliveryAt && <> · last sent {new Date(w.lastDeliveryAt).toLocaleString()}</>}
                                                    {failed && <span className="text-rose-500"> · {w.failureCount} failure{w.failureCount === 1 ? '' : 's'}</span>}
                                                </p>
                                                {w.secret && (
                                                    <div className="flex items-center gap-2 mt-1.5">
                                                        <span className="text-[10px] font-black text-stone-400 uppercase tracking-wide">Signing secret</span>
                                                        <code className="text-[11px] font-mono text-stone-500 bg-white border border-stone-200 rounded px-1.5 py-0.5">{revealed ? w.secret : '••••••••••••'}</code>
                                                        <button onClick={() => setRevealedSecrets(s => ({ ...s, [w.id]: !revealed }))} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600">{revealed ? 'Hide' : 'Reveal'}</button>
                                                        {revealed && <button onClick={() => navigator.clipboard?.writeText(w.secret || '')} className="text-[10px] font-black uppercase tracking-wide text-brand-green hover:text-brand-greenDark">Copy</button>}
                                                        <button onClick={() => rotateWebhook(w.id)} disabled={webhookBusy === w.id} className="text-[10px] font-black uppercase tracking-wide text-amber-600 hover:text-amber-700 disabled:opacity-40">Rotate</button>
                                                    </div>
                                                )}
                                            </div>
                                            <div className="flex items-center gap-1.5 shrink-0">
                                                <button onClick={() => setEditingEventsId(id => id === w.id ? null : w.id)} title="Choose which events to send" className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide border transition-colors ${editingEventsId === w.id ? 'bg-stone-900 text-white border-stone-900' : 'bg-white border-stone-200 text-stone-600 hover:bg-stone-100'}`}>Events</button>
                                                <button onClick={() => testWebhook(w.id)} disabled={webhookBusy === `test:${w.id}`} title="Send a test ping" className="px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide bg-white border border-stone-200 text-stone-600 hover:bg-stone-100 transition-colors disabled:opacity-40">{webhookBusy === `test:${w.id}` ? '…' : 'Test'}</button>
                                                <button onClick={() => updateWebhook(w.id, { active: !w.active })} disabled={webhookBusy === w.id} title={w.active ? 'Pause' : 'Resume'} className="px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide bg-white border border-stone-200 text-stone-600 hover:bg-stone-100 transition-colors disabled:opacity-40">{w.active ? 'Pause' : 'Resume'}</button>
                                                <button onClick={() => deleteWebhook(w.id)} disabled={webhookBusy === w.id} title="Delete" className="px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide bg-white border border-stone-200 text-stone-400 hover:text-brand-red hover:bg-rose-50 transition-colors disabled:opacity-40">Delete</button>
                                            </div>
                                        </div>
                                        {/* Per-endpoint event filter */}
                                        {editingEventsId === w.id && (
                                            <div className="mt-3 pt-3 border-t border-stone-200">
                                                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-2">Send only these events <span className="normal-case tracking-normal text-stone-300">· all checked = everything (incl. new types)</span></p>
                                                <div className="grid sm:grid-cols-2 gap-1">
                                                    {webhookEvents.map(ev => {
                                                        const all = !w.events || w.events.length === 0;
                                                        const checked = all || w.events.includes(ev);
                                                        return (
                                                            <button key={ev} onClick={() => toggleWebhookEvent(w, ev)} disabled={webhookBusy === w.id} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg text-left text-[11px] font-mono transition-colors ${checked ? 'bg-brand-green/10 text-stone-700' : 'bg-white text-stone-400 hover:bg-stone-100'}`}>
                                                                <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] shrink-0 ${checked ? 'bg-brand-green text-white border-brand-green' : 'border-stone-300'}`}>{checked ? '✓' : ''}</span>
                                                                <span className="truncate">{ev}</span>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <p className="text-[11px] font-medium text-stone-400 mt-3">Each delivery is signed with <code className="font-mono">X-CaterTots-Signature</code> = HMAC-SHA256 of <code className="font-mono">timestamp.body</code> (see <code className="font-mono">X-CaterTots-Timestamp</code>) using the endpoint's secret — verify it and reject stale timestamps to block replays. Endpoints auto-pause after repeated failures; rotate the secret if it ever leaks.</p>
                    </div>
                    )}

                    {/* QuickBooks — detail view (the one with live actions) */}
                    {integDetail === 'quickbooks' && <QuickBooksPanel mode="manage" />}

                    {/* Info-only integrations (env-keyed services) — detail view */}
                    {openCfg && openCfg.kind === 'info' && (() => {
                        const m = INFO_META[openCfg.id];
                        const st = statusOf(openCfg.id);
                        if (!m) return null;
                        return (
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm max-w-2xl space-y-4">
                                <div className="flex items-center justify-between gap-2">
                                    <div>
                                        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Provider</p>
                                        <p className="font-black text-stone-800 text-lg">{m.provider}</p>
                                    </div>
                                    <span className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide ${pill(st.tone)}`}>{st.label}</span>
                                </div>
                                <p className="text-[13px] font-medium text-stone-500 leading-relaxed">{m.blurb}</p>
                                {m.extra && <p className="text-[12px] font-bold text-stone-500 font-mono bg-stone-50 rounded-xl px-3 py-2">{m.extra}</p>}
                                <div>
                                    <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5">Server keys</p>
                                    <div className="flex flex-wrap gap-1.5">
                                        {m.env.map(k => <code key={k} className="text-[11px] font-mono text-stone-600 bg-stone-50 border border-stone-200 rounded-lg px-2 py-1">{k}</code>)}
                                    </div>
                                </div>
                                <div className="rounded-2xl bg-sky-50 border border-sky-100 px-4 py-3 text-[12px] font-medium text-sky-800">
                                    Keys are set per environment in <b>Vercel → Settings → Environment Variables</b> (set them for both Production and Preview), then redeploy — they can't be changed from this screen. “Configured” means the keys are present, not that the service is in live mode.
                                </div>
                            </div>
                        );
                    })()}
                </div>
            );
        })()}

        {activeTab === 'drivers' && (() => {
            const fmtT = (iso?: string | null) => iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—';
            const statusLabel: Record<string, string> = { not_started: 'Not started', clocked_in: 'Clocked in', loaded: 'Loaded', en_route: 'En route', returned: 'Back at HQ', done: 'Done' };
            const statusStyle: Record<string, string> = { done: 'bg-emerald-50 text-emerald-600', returned: 'bg-sky-50 text-sky-600', en_route: 'bg-amber-50 text-amber-600', loaded: 'bg-amber-50 text-amber-600', clocked_in: 'bg-violet-50 text-violet-600', not_started: 'bg-stone-100 text-stone-500' };
            const initialsOf = (n: string) => (n || '?').split(' ').map(p => p[0]).join('').slice(0, 2).toUpperCase();
            const onRoad = driverRuns.filter(r => r.status === 'loaded' || r.status === 'en_route').length;
            const completedRuns = driverRuns.filter(r => r.status === 'done').length;
            const stopsDelivered = driverRuns.reduce((s, r) => s + (Number(r.delivered) || 0), 0);
            const stopsTotal = driverRuns.reduce((s, r) => s + (Number(r.total) || 0), 0);
            const mealsScheduled = routeAssign.schools.reduce((s: number, x: any) => s + (Number(x.mealCount) || 0), 0);
            const unassignedStops = routeAssign.schools.filter((s: any) => !routeAssign.assignments[s.schoolId]).length;
            const driverCardMap = new Map<string, { id: string; name: string; run: any; schools: any[] }>();
            routeAssign.drivers.forEach((d: any) => driverCardMap.set(d.id, { id: d.id, name: d.name, run: null, schools: [] }));
            driverRuns.forEach(r => {
                if (!driverCardMap.has(r.driverId)) driverCardMap.set(r.driverId, { id: r.driverId, name: r.driverName, run: null, schools: [] });
                driverCardMap.get(r.driverId)!.run = r;
            });
            routeAssign.schools.forEach((s: any) => { const drv = routeAssign.assignments[s.schoolId]; if (drv && driverCardMap.has(drv)) driverCardMap.get(drv)!.schools.push(s); });
            const driverCards = Array.from(driverCardMap.values());
            const kpis = [
                { label: 'On the road', value: `${onRoad}`, sub: driverRuns.length ? `of ${driverRuns.length} run${driverRuns.length === 1 ? '' : 's'}` : 'no runs yet', color: 'text-emerald-600' },
                { label: 'Stops delivered', value: `${stopsDelivered}/${stopsTotal || 0}`, sub: stopsTotal ? `${Math.round((stopsDelivered / stopsTotal) * 100)}% done` : '—', color: 'text-stone-800' },
                { label: 'Meals scheduled', value: `${mealsScheduled}`, sub: `${routeAssign.schools.length} school${routeAssign.schools.length === 1 ? '' : 's'}`, color: 'text-sky-600' },
                { label: 'Runs completed', value: `${completedRuns}`, sub: `of ${driverRuns.length || 0}`, color: 'text-stone-800' },
            ];
            return (
                <div className="h-full flex flex-col animate-in fade-in slide-in-from-bottom-4">
                    <div className="flex flex-wrap items-end justify-between gap-3 mb-6">
                        <div>
                            <p className="text-stone-500 font-medium text-sm">Live fleet status, routes and runs for the day.</p>
                        </div>
                        <div className="flex items-end gap-2 flex-wrap">
                            <button onClick={() => printDriverPaperwork('runsheets')} title="One page per driver: their stops with meal counts and check-off boxes" className="px-4 py-2.5 bg-stone-100 text-stone-600 rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-stone-200 transition-colors whitespace-nowrap">🖨 Run sheets</button>
                            <button onClick={() => printDriverPaperwork('binslips')} title="One page per school to put INSIDE its bin: the full contents list to double-check, with the school name big so the bin is routable" className="px-4 py-2.5 bg-stone-100 text-stone-600 rounded-xl text-[11px] font-black uppercase tracking-widest hover:bg-stone-200 transition-colors whitespace-nowrap">🖨 Bin slips</button>
                            <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Run date</label><input type="date" value={driverDate} onChange={e => setDriverDate(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-emerald-200" /></div>
                        </div>
                    </div>

                    <div className="space-y-6">
                        {/* Fleet KPIs */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {kpis.map(k => (
                                <div key={k.label} className="bg-white rounded-2xl border border-stone-100 p-4 shadow-sm">
                                    <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{k.label}</p>
                                    <p className={`text-2xl font-black font-display mt-1 ${k.color}`}>{k.value}</p>
                                    <p className="text-[11px] font-bold text-stone-400 mt-0.5">{k.sub}</p>
                                </div>
                            ))}
                        </div>

                        {unassignedStops > 0 && (
                            <div className="rounded-2xl bg-amber-50 border border-amber-100 px-4 py-3 text-sm font-bold text-amber-700">⚠️ {unassignedStops} school{unassignedStops === 1 ? '' : 's'} not assigned to a driver yet — assign below, or every driver will see all stops.</div>
                        )}

                        {/* Fleet today — one card per driver */}
                        {driverCards.length > 0 && (
                            <div>
                                <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-3">Fleet today <span className="text-stone-400 normal-case font-bold tracking-normal">· {driverCards.length} driver{driverCards.length === 1 ? '' : 's'}</span></h3>
                                <div className="grid sm:grid-cols-2 gap-4">
                                    {driverCards.map(c => {
                                        const st = c.run?.status || 'not_started';
                                        const delivered = Number(c.run?.delivered) || 0;
                                        const total = Number(c.run?.total) || c.schools.length || 0;
                                        const meals = c.schools.reduce((s: number, x: any) => s + (Number(x.mealCount) || 0), 0);
                                        const pct = total ? Math.round((delivered / total) * 100) : 0;
                                        const steps = [
                                            { k: 'In', t: c.run?.clockInAt },
                                            { k: 'Loaded', t: c.run?.loadedAt },
                                            { k: 'Back', t: c.run?.returnedAt },
                                            { k: 'Out', t: c.run?.clockOutAt },
                                        ].filter(s => s.t);
                                        return (
                                            <div key={c.id} className="bg-white rounded-[2rem] border border-stone-100 p-5 shadow-sm">
                                                <div className="flex items-center gap-3">
                                                    <div className="w-11 h-11 rounded-2xl bg-brand-green/10 text-brand-greenDark flex items-center justify-center font-black text-sm shrink-0">{initialsOf(c.name)}</div>
                                                    <div className="min-w-0 flex-1">
                                                        <p className="font-black text-stone-800 truncate">{c.name}</p>
                                                        <p className="text-[11px] font-bold text-stone-400">{c.schools.length} stop{c.schools.length === 1 ? '' : 's'} · {meals} meal{meals === 1 ? '' : 's'}</p>
                                                    </div>
                                                    <span className={`shrink-0 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase tracking-wide ${statusStyle[st] || 'bg-stone-100 text-stone-500'}`}>{statusLabel[st] || st}</span>
                                                </div>
                                                <div className="mt-4">
                                                    <div className="flex items-center justify-between text-[11px] font-black text-stone-400 uppercase tracking-wide mb-1.5"><span>Delivered</span><span className="text-stone-700">{delivered}/{total}</span></div>
                                                    <div className="h-2 rounded-full bg-stone-100 overflow-hidden"><div className={`h-full rounded-full transition-all ${st === 'done' ? 'bg-emerald-500' : 'bg-sky-500'}`} style={{ width: `${pct}%` }} /></div>
                                                </div>
                                                {steps.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5 mt-3">
                                                        {steps.map(s => <span key={s.k} className="bg-stone-50 rounded-lg px-2 py-1 text-[10px] font-bold text-stone-500">{s.k} {fmtT(s.t)}</span>)}
                                                    </div>
                                                )}
                                                {c.schools.length > 0 ? (
                                                    <div className="flex flex-wrap gap-1.5 mt-3 pt-3 border-t border-stone-50">
                                                        {c.schools.map((s: any) => <span key={s.schoolId} className="bg-emerald-50 text-emerald-700 rounded-lg px-2 py-1 text-[11px] font-bold">{s.schoolName} · {s.mealCount}</span>)}
                                                    </div>
                                                ) : (
                                                    <p className="text-[11px] font-bold text-stone-400 mt-3 pt-3 border-t border-stone-50">No schools assigned — sees all stops (single-van mode).</p>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        <TrackingMap />

                        {/* Route assignment — standing route (default) + per-day overrides */}
                        <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                                <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Route assignment</h3>
                                <div className="inline-flex bg-stone-100 rounded-xl p-1">
                                    {([['today', 'Today'], ['standing', 'Standing route']] as const).map(([id, label]) => (
                                        <button key={id} onClick={() => setAssignTab(id)} className={`px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wide transition-all ${assignTab === id ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400'}`}>{label}</button>
                                    ))}
                                </div>
                            </div>

                            {routeAssign.drivers.length === 0 ? (
                                <p className="text-sm text-stone-400 font-bold py-4 text-center">No drivers yet — make a user a Driver in Customers.</p>
                            ) : assignTab === 'standing' ? (
                                <>
                                    <p className="text-[11px] font-bold text-stone-400 mb-4">Each driver's usual schools. This applies <span className="text-stone-600">every day automatically</span> — only change a day on the Today tab when you need to.</p>
                                    {routeAssign.allSchools.length === 0 ? (
                                        <p className="text-sm text-stone-400 font-bold py-4 text-center">No schools yet.</p>
                                    ) : (
                                        <div className="divide-y divide-stone-50">
                                            {routeAssign.allSchools.map((s: any) => (
                                                <div key={s.schoolId} className="flex items-center justify-between gap-3 py-2.5">
                                                    <p className="font-bold text-stone-800 text-sm truncate min-w-0">{s.schoolName}</p>
                                                    <select
                                                        value={routeAssign.standing[s.schoolId] || ''}
                                                        onChange={e => postAssign({ scope: 'standing', schoolId: s.schoolId, driverId: e.target.value || null })}
                                                        className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-sm outline-none focus:ring-2 focus:ring-emerald-200 shrink-0"
                                                    >
                                                        <option value="">Unassigned</option>
                                                        {routeAssign.drivers.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                                                    </select>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <>
                                    <p className="text-[11px] font-bold text-stone-400 mb-4">Who delivers each school <span className="text-stone-600">this day</span>. Starts from the standing route — change one to override just today.</p>
                                    {routeAssign.schools.length === 0 ? (
                                        <p className="text-sm text-stone-400 font-bold py-4 text-center">No confirmed school deliveries for this day.</p>
                                    ) : (
                                        <div className="divide-y divide-stone-50">
                                            {routeAssign.schools.map(s => {
                                                const overridden = Object.prototype.hasOwnProperty.call(routeAssign.dayOverrides, s.schoolId);
                                                const inStanding = !!routeAssign.standing[s.schoolId];
                                                return (
                                                    <div key={s.schoolId} className="flex items-center justify-between gap-3 py-2.5">
                                                        <div className="min-w-0">
                                                            <p className="font-bold text-stone-800 text-sm truncate">{s.schoolName}</p>
                                                            <p className="text-[11px] font-bold text-stone-400 flex items-center gap-1.5">
                                                                {s.mealCount} meal{s.mealCount === 1 ? '' : 's'}
                                                                {overridden
                                                                    ? <><span className="text-amber-600">· Today only</span><button onClick={() => postAssign({ date: driverDate, schoolId: s.schoolId, useStanding: true })} className="text-emerald-600 hover:text-emerald-700 uppercase tracking-wide">Use standing</button></>
                                                                    : inStanding ? <span className="text-stone-300">· From standing route</span> : null}
                                                            </p>
                                                        </div>
                                                        <select
                                                            value={routeAssign.assignments[s.schoolId] || ''}
                                                            onChange={e => postAssign({ date: driverDate, schoolId: s.schoolId, driverId: e.target.value || null })}
                                                            className={`border rounded-xl py-2 px-3 font-bold text-sm outline-none focus:ring-2 focus:ring-emerald-200 shrink-0 ${overridden ? 'bg-amber-50 border-amber-200 text-amber-800' : 'bg-stone-50 border-stone-200 text-stone-700'}`}
                                                        >
                                                            <option value="">Unassigned</option>
                                                            {routeAssign.drivers.map((d: any) => <option key={d.id} value={d.id}>{d.name}</option>)}
                                                        </select>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </>
                            )}
                        </div>

                        {/* Runs */}
                        <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                            <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-4">Runs · {new Date(driverDate + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</h3>
                            {driverRuns.length === 0 ? (
                                <p className="text-sm text-stone-400 font-bold py-6 text-center">No driver runs for this day.</p>
                            ) : (
                                <div className="overflow-x-auto">
                                    <table className="w-full text-left">
                                        <thead className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b border-stone-100"><tr>
                                            <th className="pb-3 pl-2">Driver</th><th className="pb-3">Status</th><th className="pb-3 text-center">Delivered</th><th className="pb-3">Clock in</th><th className="pb-3">Loaded</th><th className="pb-3">Back</th><th className="pb-3 pr-2">Clock out</th>
                                        </tr></thead>
                                        <tbody className="divide-y divide-stone-50">
                                            {driverRuns.map(r => (
                                                <tr key={r.id} className="hover:bg-stone-50">
                                                    <td className="py-2.5 pl-2 font-bold text-stone-800">{r.driverName}</td>
                                                    <td className="py-2.5"><span className={`px-2 py-1 rounded text-[10px] font-black uppercase ${r.status === 'done' ? 'bg-emerald-50 text-emerald-600' : r.status === 'returned' ? 'bg-sky-50 text-sky-600' : 'bg-amber-50 text-amber-600'}`}>{statusLabel[r.status] || r.status}</span></td>
                                                    <td className="py-2.5 text-center">
                                                        <p className="font-black text-stone-800 leading-none">{r.delivered}/{r.total}</p>
                                                        <div className="h-1.5 w-16 mx-auto mt-1.5 rounded-full bg-stone-100 overflow-hidden"><div className={`h-full rounded-full ${r.status === 'done' ? 'bg-emerald-500' : 'bg-sky-500'}`} style={{ width: `${r.total ? Math.round((r.delivered / r.total) * 100) : 0}%` }} /></div>
                                                    </td>
                                                    <td className="py-2.5 text-sm font-bold text-stone-500">{fmtT(r.clockInAt)}</td>
                                                    <td className="py-2.5 text-sm font-bold text-stone-500">{fmtT(r.loadedAt)}</td>
                                                    <td className="py-2.5 text-sm font-bold text-stone-500">{fmtT(r.returnedAt)}</td>
                                                    <td className="py-2.5 pr-2 text-sm font-bold text-stone-500">{fmtT(r.clockOutAt)}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            );
        })()}

        {(activeTab === 'reports' || activeTab === 'kitchen' || activeTab === 'admin') && (() => {
            const sIcon = (d: string) => <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d={d} /></svg>;
            const viewMeta: Record<string, { label: string; icon: React.ReactNode }> = {
                orders: { label: 'Orders', icon: sIcon('M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2') },
                production: { label: 'Production', icon: sIcon('M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10') },
                labels: { label: 'Labels', icon: sIcon('M7 7h.01M7 3h5a1.99 1.99 0 011.414.586l7 7a2 2 0 010 2.828l-5 5a2 2 0 01-2.828 0l-7-7A1.99 1.99 0 013 9V4a1 1 0 011-1z') },
                finance: { label: 'Finance', icon: sIcon('M12 8c-1.657 0-3 .895-3 2s1.343 2 3 2 3 .895 3 2-1.343 2-3 2m0-8c1.11 0 2.08.402 2.599 1M12 8V7m0 1v8m0 0v1m0-1c-1.11 0-2.08-.402-2.599-1M21 12a9 9 0 11-18 0 9 9 0 0118 0z') },
                contracts: { label: 'Contracts', icon: sIcon('M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z') },
                drivers: { label: 'Fleet costs', icon: sIcon('M9 17a2 2 0 11-4 0 2 2 0 014 0zm10 0a2 2 0 11-4 0 2 2 0 014 0z') },
                timesheets: { label: 'Time', icon: sIcon('M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z') },
                support: { label: 'Support', icon: sIcon('M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.863 9.863 0 01-4.255-.949L3 20l1.395-3.72C3.512 15.042 3 13.574 3 12c0-4.418 4.03-8 9-8s9 3.582 9 8z') },
                feedback: { label: 'Feedback', icon: sIcon('M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.196-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z') },
                fund: { label: 'Fund', icon: sIcon('M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z') },
            };
            const chips = activeTab === 'kitchen' ? ['orders', 'production', 'labels'] : activeTab === 'admin' ? ['finance', 'contracts', 'drivers', 'timesheets'] : ['support', 'feedback', 'fund'];
            const title = activeTab === 'kitchen' ? 'Kitchen' : activeTab === 'admin' ? 'Accounting' : 'Reports';
            return (
            <div className="h-full flex flex-col animate-in fade-in slide-in-from-bottom-4">
                <div className="flex justify-end items-center mb-8">
                    <div className="flex p-1 bg-stone-100 rounded-2xl">
                        {chips.map(view => (
                            <button
                                key={view}
                                onClick={() => setReportView(view as any)}
                                className={`flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${reportView === view ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}
                            >
                                {viewMeta[view]?.icon}{viewMeta[view]?.label || view}
                            </button>
                        ))}
                    </div>
                </div>

                {reportView === 'finance' && (() => {
                    // Date range (inclusive). Empty bound = open-ended.
                    const fromT = finFrom ? new Date(finFrom + 'T00:00:00').getTime() : 0;
                    const toT = finTo ? new Date(finTo + 'T23:59:59').getTime() : Infinity;
                    const inRange = (iso?: string) => { if (!iso) return false; const t = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso).getTime(); return t >= fromT && t <= toT; };
                    const schoolNm = (id: string) => users.find(u => u.id === id)?.schoolName || users.find(u => u.id === id)?.name || 'School';
                    const fmtD = (d?: string) => d ? new Date(d.length <= 10 ? d + 'T00:00:00' : d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—';
                    const q = finSearch.trim().toLowerCase();
                    const matchSchool = (sid?: string) => finSchool === 'all' || sid === finSchool;
                    const sum = (arr: any[]) => arr.reduce((a, o) => a + (o.totalPrice || 0), 0);

                    const cfParent = orders.filter(o => o.status === 'confirmed');
                    const cfBulk = bulkOrders.filter(o => o.status === 'confirmed');
                    const owedAllList = cfBulk.filter(o => o.paymentStatus === 'invoiced');
                    const collectedBulk = cfBulk.filter(o => o.paymentStatus !== 'invoiced');
                    const collectedOrders = [...cfParent, ...collectedBulk];

                    // KPIs respect date range + school (status is for the ledger).
                    const inScope = (o: any) => matchSchool(o.schoolId) && inRange(o.paidAt || o.date);
                    const collectedScoped = collectedOrders.filter(inScope);
                    const collectedRange = sum(collectedScoped);
                    const collectedAll = sum(collectedOrders.filter(o => matchSchool(o.schoolId)));
                    const owedScopedList = owedAllList.filter(o => matchSchool(o.schoolId));
                    const owedAll = sum(owedScopedList);
                    const refundsRange = [...orders, ...bulkOrders]
                        .filter(o => ((o as any).refundAmount || 0) > 0 && matchSchool(o.schoolId) && inRange((o as any).refundedAt || (o as any).createdAt || o.date))
                        .reduce((a, o) => a + ((o as any).refundAmount || 0), 0);

                    // Collected by method (date range + school).
                    const methodTotals: Record<string, number> = { card: 0, bank: 0, check: 0, credit: 0, other: 0 };
                    collectedScoped.forEach(o => {
                        const m = (o as any).paymentMethod;
                        methodTotals[m === 'card' || m === 'bank' || m === 'check' || m === 'credit' ? m : 'other'] += o.totalPrice || 0;
                    });
                    const methodCards = [
                        { k: 'card', label: '💳 Card' }, { k: 'bank', label: '🏦 Bank (ACH)' }, { k: 'check', label: '🧾 Check' },
                        { k: 'credit', label: '👛 Wallet credit' }, { k: 'other', label: '• Unrecorded' },
                    ].filter(m => methodTotals[m.k] > 0);
                    // Only worth showing once payments carry a real method — otherwise it's
                    // just an "Unrecorded" block that looks broken.
                    const hasRecordedMethod = ['card', 'bank', 'check', 'credit'].some(k => methodTotals[k] > 0);

                    // A/R aging + owed-by-school (point-in-time; respects school + search).
                    const now = Date.now();
                    const buckets = { current: 0, d30: 0, d60: 0, d90: 0, d90p: 0 };
                    const bySchool: Record<string, { owed: number; overdue: boolean; orders: BulkOrder[] }> = {};
                    owedScopedList.forEach(o => {
                        const due = o.dueDate ? new Date(o.dueDate).getTime() : now;
                        const past = Math.floor((now - due) / 86400000); const amt = o.totalPrice || 0;
                        if (past <= 0) buckets.current += amt; else if (past <= 30) buckets.d30 += amt;
                        else if (past <= 60) buckets.d60 += amt; else if (past <= 90) buckets.d90 += amt; else buckets.d90p += amt;
                        const k = o.schoolId; const od = o.dueDate ? new Date(o.dueDate) < new Date() : false;
                        if (!bySchool[k]) bySchool[k] = { owed: 0, overdue: false, orders: [] };
                        bySchool[k].owed += amt; bySchool[k].overdue = bySchool[k].overdue || od; bySchool[k].orders.push(o);
                    });
                    const aging = [
                        { k: 'current', label: 'Current', v: buckets.current, c: 'text-stone-700' },
                        { k: 'd30', label: '1–30 days', v: buckets.d30, c: 'text-amber-600' },
                        { k: 'd60', label: '31–60 days', v: buckets.d60, c: 'text-orange-600' },
                        { k: 'd90', label: '61–90 days', v: buckets.d90, c: 'text-rose-600' },
                        { k: 'd90p', label: '90+ days', v: buckets.d90p, c: 'text-rose-700' },
                    ];

                    // Unified ledger for the Activity tab (respects every filter).
                    type Ledger = { id: string; ref: string; date: Date; kind: 'order' | 'wallet'; status: 'collected' | 'owed' | 'refunded'; account: string; detail: string; schoolId?: string; method?: string; label: string; amount: number; stripeId?: string };
                    const shortId = (s: string) => '#' + String(s).slice(-6).toUpperCase();
                    const ledger: Ledger[] = [];
                    cfParent.forEach(o => {
                        const parent = users.find(u => u.students?.some(s => s.id === o.studentId));
                        const student = parent?.students?.find(s => s.id === o.studentId);
                        const pi = (o as any).stripePaymentIntentId || '';
                        ledger.push({ id: o.id, ref: pi || shortId(o.id), date: new Date((o as any).paidAt || o.date), kind: 'order', status: 'collected', account: student?.name || parent?.name || 'Parent', detail: `${o.portionSize || ''} · ${o.date}`, schoolId: o.schoolId, method: (o as any).paymentMethod || 'card', label: `Order · ${student?.name || 'student'}`, amount: o.totalPrice || 0, stripeId: pi });
                    });
                    cfBulk.forEach(o => {
                        const owed = o.paymentStatus === 'invoiced';
                        const pi = (o as any).stripePaymentIntentId || '';
                        ledger.push({ id: o.id, ref: o.invoiceNumber || pi || shortId(o.id), date: new Date((o as any).paidAt || (o as any).invoicedAt || o.date), kind: 'order', status: owed ? 'owed' : 'collected', account: schoolNm(o.schoolId), detail: `Delivery ${fmtD(o.date)}${o.poNumber ? ' · PO ' + o.poNumber : ''}`, schoolId: o.schoolId, method: (o as any).paymentMethod || (owed ? 'check' : undefined), label: `School order · ${fmtD(o.date)}${o.invoiceNumber ? ' · ' + o.invoiceNumber : ''}`, amount: o.totalPrice || 0, stripeId: pi });
                    });
                    [...orders, ...bulkOrders].filter(o => ((o as any).refundAmount || 0) > 0).forEach(o => {
                        const pi = (o as any).stripePaymentIntentId || '';
                        ledger.push({ id: o.id + '-r', ref: (o as any).invoiceNumber || shortId(o.id), date: new Date((o as any).refundedAt || (o as any).createdAt || o.date), kind: 'order', status: 'refunded', account: schoolNm(o.schoolId), detail: `Refund · ${o.date}`, schoolId: o.schoolId, label: 'Refund', amount: -((o as any).refundAmount || 0), stripeId: pi });
                    });
                    transactions.forEach(t => {
                        ledger.push({ id: t.id, ref: shortId(t.id), date: new Date(t.date), kind: 'wallet', status: t.amount < 0 ? 'refunded' : 'collected', account: t.userName || 'User', detail: 'Wallet', method: 'credit', label: t.description || 'Wallet adjustment', amount: t.amount });
                    });
                    const ledgerFiltered = ledger
                        .filter(l => l.date.getTime() >= fromT && l.date.getTime() <= toT)
                        .filter(l => matchSchool(l.schoolId))
                        .filter(l => finStatus === 'all' || l.status === finStatus)
                        .filter(l => !q || l.account.toLowerCase().includes(q) || l.label.toLowerCase().includes(q) || l.ref.toLowerCase().includes(q) || (l.stripeId || '').toLowerCase().includes(q))
                        .sort((a, b) => b.date.getTime() - a.date.getTime());
                    const ledgerRows = ledgerFiltered.slice(0, 200);

                    // Recurring revenue from active Tots Club memberships (monthly-equivalent).
                    let mrr = 0;
                    users.forEach(u => (u.students || []).forEach(s => {
                        if (s.subscription?.status === 'active') mrr += s.subscription.plan === 'annual' ? (1500 / 12) : MEMBERSHIP_MONTHLY_PRICE;
                    }));
                    mrr = Math.round(mrr * 100) / 100;
                    const activeSubs = users.reduce((n, u) => n + (u.students || []).filter(s => s.subscription?.status === 'active').length, 0);

                    // Chart datasets from the filtered ledger.
                    const byDayMap: Record<string, number> = {};
                    ledgerFiltered.forEach(l => { const k = l.date.toISOString().slice(0, 10); byDayMap[k] = (byDayMap[k] || 0) + l.amount; });
                    let running = 0;
                    const byDay = Object.keys(byDayMap).sort().map(k => {
                        running += byDayMap[k];
                        return { day: new Date(k + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric' }), amount: Math.round(byDayMap[k] * 100) / 100, cumulative: Math.round(running * 100) / 100 };
                    });
                    const typeAgg: Record<string, number> = {};
                    ledgerFiltered.forEach(l => { const t = l.status === 'owed' ? 'Owed' : l.status === 'refunded' ? 'Refund' : l.kind === 'wallet' ? 'Wallet' : 'Order'; typeAgg[t] = (typeAgg[t] || 0) + Math.abs(l.amount); });
                    const PIE_COLORS: Record<string, string> = { Order: '#0ea5e9', Owed: '#f59e0b', Refund: '#f43f5e', Wallet: '#10b981' };
                    const pieData = Object.entries(typeAgg).map(([name, value]) => ({ name, value: Math.round(value * 100) / 100 }));

                    const schoolOpts = Array.from(new Set([...cfParent, ...cfBulk].map(o => o.schoolId).filter(Boolean))) as string[];
                    const tabBtn = (k: typeof finTab, label: string) => (
                        <button onClick={() => setFinTab(k)} className={`px-5 py-2 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${finTab === k ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>{label}</button>
                    );
                    // The ledger lives on Overview (under "Collected by method") so the date range
                    // + school scope it; it keeps its own type filter and search.
                    const chartIcon = (k: typeof finChart) => {
                        const c = { width: 15, height: 15, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
                        if (k === 'table') return (<svg {...c}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 9h18M3 15h18M9 3v18" /></svg>);
                        if (k === 'bar') return (<svg {...c}><path d="M3 21h18" /><rect x="6" y="11" width="3" height="7" /><rect x="11" y="6" width="3" height="12" /><rect x="16" y="9" width="3" height="9" /></svg>);
                        if (k === 'line') return (<svg {...c}><path d="M3 3v18h18" /><polyline points="7 14 11 10 14 13 20 6" /></svg>);
                        return (<svg {...c}><path d="M12 3v9h9" /><path d="M21 12a9 9 0 1 1-9-9" /></svg>); // pie
                    };
                    const chartBtn = (k: typeof finChart, label: string) => (
                        <button onClick={() => setFinChart(k)} title={label} aria-label={label} className={`px-2.5 py-1.5 rounded-lg transition-colors ${finChart === k ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>{chartIcon(k)}</button>
                    );
                    const scopeCls = "bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-xs focus:ring-2 focus:ring-emerald-200 outline-none";
                    const activitySection = (
                        <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                                <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Activity <span className="text-stone-400 normal-case font-bold tracking-normal">· {ledgerFiltered.length} entr{ledgerFiltered.length === 1 ? 'y' : 'ies'}</span></h3>
                                <button onClick={exportFinanceCSV} className="px-4 py-2 bg-white border border-stone-200 rounded-xl text-xs font-black uppercase tracking-wide text-stone-600 hover:border-emerald-200 hover:text-emerald-600 transition-colors">⬇ Export</button>
                            </div>
                            {/* Single filter row: date range + school scope the whole view; chart/type/search drive the ledger */}
                            <div className="flex flex-wrap items-center gap-2 mb-4">
                                <input type="date" value={finFrom} onChange={e => setFinFrom(e.target.value)} title="From" className={scopeCls} />
                                <span className="text-stone-300 font-black px-0.5">→</span>
                                <input type="date" value={finTo} onChange={e => setFinTo(e.target.value)} title="To" className={scopeCls} />
                                <select value={finSchool} onChange={e => setFinSchool(e.target.value)} className={scopeCls}>
                                    <option value="all">All schools</option>
                                    {schoolOpts.map(id => <option key={id} value={id}>{schoolNm(id)}</option>)}
                                </select>
                                <span className="hidden sm:block w-px h-6 bg-stone-200 mx-1" />
                                <div className="inline-flex bg-stone-100 rounded-xl p-1">
                                    {chartBtn('table', 'Table')}{chartBtn('bar', 'Bar')}{chartBtn('line', 'Line')}{chartBtn('pie', 'Pie')}
                                </div>
                                <select value={finStatus} onChange={e => setFinStatus(e.target.value as any)} className={scopeCls}>
                                    <option value="all">All types</option>
                                    <option value="collected">Collected</option>
                                    <option value="owed">Owed (A/R)</option>
                                    <option value="refunded">Refunded</option>
                                </select>
                                <input value={finSearch} onChange={e => setFinSearch(e.target.value)} placeholder="Search name, invoice, #id…" className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-xs flex-1 min-w-[160px] focus:ring-2 focus:ring-emerald-200 outline-none" />
                            </div>

                            {ledgerFiltered.length === 0 ? (
                                <p className="text-sm text-stone-400 font-bold py-10 text-center">No matching activity.</p>
                            ) : finChart === 'table' ? (
                                <div className="overflow-x-auto -mx-2">
                                    <table className="w-full text-left">
                                        <thead><tr className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b-2 border-stone-100">
                                            <th className="px-2 py-2">Date</th><th className="px-2 py-2">Type</th><th className="px-2 py-2">Ref</th><th className="px-2 py-2">Account</th><th className="px-2 py-2">Detail</th><th className="px-2 py-2">Method</th><th className="px-2 py-2 text-right">Amount</th>
                                        </tr></thead>
                                        <tbody className="divide-y divide-stone-50">
                                            {ledgerRows.map(l => {
                                                const badge = l.status === 'owed' ? 'bg-amber-50 text-amber-600' : l.status === 'refunded' ? 'bg-rose-50 text-rose-600' : l.kind === 'wallet' ? 'bg-emerald-50 text-emerald-600' : 'bg-sky-50 text-sky-600';
                                                const tag = l.status === 'owed' ? 'Owed' : l.status === 'refunded' ? 'Refund' : l.kind === 'wallet' ? 'Wallet' : 'Order';
                                                return (
                                                    <tr key={l.id} className="hover:bg-stone-50 transition-colors">
                                                        <td className="px-2 py-2.5 text-xs font-bold text-stone-500 whitespace-nowrap">{l.date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })}</td>
                                                        <td className="px-2 py-2.5"><span className={`px-2 py-1 rounded text-[10px] font-black uppercase ${badge}`}>{tag}</span></td>
                                                        <td className="px-2 py-2.5 text-xs font-mono font-bold whitespace-nowrap">{l.stripeId ? <a href={`https://dashboard.stripe.com/payments/${l.stripeId}`} target="_blank" rel="noopener noreferrer" title={`Open in Stripe · ${l.stripeId}`} className="text-indigo-500 hover:text-indigo-700 hover:underline">{l.ref} ↗</a> : <span className="text-stone-500">{l.ref}</span>}</td>
                                                        <td className="px-2 py-2.5 text-sm font-bold text-stone-800 truncate max-w-[160px]">{l.account}</td>
                                                        <td className="px-2 py-2.5 text-xs font-medium text-stone-400 truncate max-w-[180px]">{l.detail}</td>
                                                        <td className="px-2 py-2.5 text-xs font-bold text-stone-500 capitalize">{l.method || '—'}</td>
                                                        <td className={`px-2 py-2.5 text-right font-black whitespace-nowrap ${l.amount < 0 ? 'text-rose-600' : 'text-stone-800'}`}>{l.amount < 0 ? '−' : ''}${Math.abs(l.amount).toFixed(2)}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                    {ledgerFiltered.length > ledgerRows.length && <p className="text-[11px] font-bold text-stone-400 text-center mt-3">Showing {ledgerRows.length} of {ledgerFiltered.length} — narrow the range or export for the full list.</p>}
                                </div>
                            ) : finChart === 'pie' ? (
                                <ResponsiveContainer width="100%" height={300}>
                                    <PieChart>
                                        <Pie data={pieData} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={100} label={(e: any) => `${e.name} $${e.value.toFixed(0)}`}>
                                            {pieData.map(d => <Cell key={d.name} fill={PIE_COLORS[d.name] || '#a8a29e'} />)}
                                        </Pie>
                                        <Tooltip formatter={(v: any) => `$${Number(v).toFixed(2)}`} contentStyle={{ borderRadius: 16, border: '1px solid #e7e5e4', fontWeight: 700, fontSize: 12 }} />
                                        <Legend />
                                    </PieChart>
                                </ResponsiveContainer>
                            ) : finChart === 'line' ? (
                                <ResponsiveContainer width="100%" height={300}>
                                    <LineChart data={byDay} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#f5f5f4" />
                                        <XAxis dataKey="day" tick={{ fontSize: 11, fontWeight: 700, fill: '#a8a29e' }} />
                                        <YAxis tick={{ fontSize: 11, fontWeight: 700, fill: '#a8a29e' }} />
                                        <Tooltip formatter={(v: any) => `$${Number(v).toFixed(2)}`} contentStyle={{ borderRadius: 16, border: '1px solid #e7e5e4', fontWeight: 700, fontSize: 12 }} />
                                        <Line type="monotone" dataKey="cumulative" name="Running total" stroke="#2F8F4F" strokeWidth={3} dot={false} />
                                    </LineChart>
                                </ResponsiveContainer>
                            ) : (
                                <ResponsiveContainer width="100%" height={300}>
                                    <BarChart data={byDay} margin={{ top: 10, right: 10, left: 0, bottom: 0 }}>
                                        <CartesianGrid strokeDasharray="3 3" stroke="#f5f5f4" />
                                        <XAxis dataKey="day" tick={{ fontSize: 11, fontWeight: 700, fill: '#a8a29e' }} />
                                        <YAxis tick={{ fontSize: 11, fontWeight: 700, fill: '#a8a29e' }} />
                                        <Tooltip formatter={(v: any) => `$${Number(v).toFixed(2)}`} contentStyle={{ borderRadius: 16, border: '1px solid #e7e5e4', fontWeight: 700, fontSize: 12 }} />
                                        <Bar dataKey="amount" name="Net / day" fill="#2F8F4F" radius={[6, 6, 0, 0]} />
                                    </BarChart>
                                </ResponsiveContainer>
                            )}
                        </div>
                    );
                    return (
                    <div className="space-y-5 animate-in fade-in">
                        {/* Sub-tabs */}
                        <div className="inline-flex bg-stone-100 rounded-2xl p-1">
                            {tabBtn('overview', 'Overview')}
                            {tabBtn('receivables', `Receivables${owedScopedList.length ? ` · ${owedScopedList.length}` : ''}`)}
                            {tabBtn('invoicing', 'Invoicing')}
                            {tabBtn('payouts', 'Payouts')}
                        </div>

                        {finTab === 'overview' && (
                            <div className="space-y-6">
                                <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
                                    {[
                                        { label: 'Collected (range)', value: `$${collectedRange.toFixed(2)}`, hint: 'cash received in range', color: 'text-emerald-600' },
                                        { label: 'Collected (all-time)', value: `$${collectedAll.toFixed(2)}`, hint: finSchool === 'all' ? 'paid orders' : schoolNm(finSchool), color: 'text-stone-800' },
                                        { label: 'Outstanding A/R', value: `$${owedAll.toFixed(2)}`, hint: `${owedScopedList.length} unpaid · as of now`, color: 'text-amber-600' },
                                        { label: 'Refunds (range)', value: `$${refundsRange.toFixed(2)}`, hint: 'credited back', color: 'text-rose-600' },
                                        { label: 'Recurring (MRR)', value: `$${mrr.toFixed(2)}`, hint: `${activeSubs} active membership${activeSubs === 1 ? '' : 's'}`, color: 'text-indigo-600' },
                                    ].map(s => (
                                        <div key={s.label} className="bg-white rounded-[2rem] border border-stone-100 p-5 shadow-sm">
                                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{s.label}</p>
                                            <p className={`text-3xl font-black font-display mt-1 ${s.color}`}>{s.value}</p>
                                            <p className="text-[11px] font-bold text-stone-400 mt-0.5">{s.hint}</p>
                                        </div>
                                    ))}
                                </div>
                                {hasRecordedMethod && (
                                    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                        <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-4">Collected by method</h3>
                                        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                                            {methodCards.map(m => (
                                                <div key={m.k} className="bg-stone-50 rounded-2xl p-4">
                                                    <p className={`text-xl font-black font-display ${m.k === 'other' ? 'text-stone-400' : 'text-stone-800'}`}>${methodTotals[m.k].toFixed(2)}</p>
                                                    <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">{m.label}</p>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                                {activitySection}
                            </div>
                        )}

                        {finTab === 'receivables' && (
                            <div className="space-y-6">
                                <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                    <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                                        <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Receivables aging <span className="text-stone-400 normal-case font-bold tracking-normal">· as of now</span></h3>
                                        <select value={finSchool} onChange={e => setFinSchool(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-700 text-xs focus:ring-2 focus:ring-emerald-200 outline-none">
                                            <option value="all">All schools</option>
                                            {schoolOpts.map(id => <option key={id} value={id}>{schoolNm(id)}</option>)}
                                        </select>
                                    </div>
                                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                                        {aging.map(a => (
                                            <div key={a.k} className="bg-stone-50 rounded-2xl p-4 text-center">
                                                <p className={`text-xl font-black font-display ${a.v > 0 ? a.c : 'text-stone-300'}`}>${a.v.toFixed(2)}</p>
                                                <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">{a.label}</p>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                                <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                    <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-3">Owed by school</h3>
                                    {Object.keys(bySchool).length === 0 ? (
                                        <p className="text-sm text-stone-400 font-bold py-4 text-center">No outstanding invoices — all caught up. 🎉</p>
                                    ) : (
                                        <div className="divide-y divide-stone-50">
                                            {Object.entries(bySchool).sort((a, b) => b[1].owed - a[1].owed).map(([sid, info]) => {
                                                const school = users.find(u => u.id === sid);
                                                const useStripe = !!school?.useStripeInvoicing;
                                                const first = info.orders[0];
                                                const stripeSent = !!first.stripeInvoiceId;
                                                return (
                                                <div key={sid} className="flex flex-wrap items-center justify-between gap-3 py-3">
                                                    <div className="min-w-0">
                                                        <p className="font-bold text-stone-800 text-sm truncate">{schoolNm(sid)} {info.overdue && <span className="text-[10px] font-black uppercase tracking-wide text-rose-500">· overdue</span>}</p>
                                                        <p className="text-[11px] font-bold text-stone-400">{info.orders.length} invoice{info.orders.length === 1 ? '' : 's'} · earliest due {fmtD(info.orders.map(o => o.dueDate).sort()[0])}</p>
                                                    </div>
                                                    <div className="flex items-center gap-2 flex-wrap shrink-0">
                                                        <span className="font-black text-stone-800">${info.owed.toFixed(2)}</span>
                                                        {/* Per-school: issue this school's term invoices through Stripe vs the printable invoice */}
                                                        <button onClick={() => toggleStripeInvoicing(sid, !useStripe)} title="Bill this school's term invoices through Stripe (hosted invoice + PDF + online payment). Off uses the printable invoice." className={`px-2.5 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide border transition-colors ${useStripe ? 'bg-indigo-50 border-indigo-200 text-indigo-600' : 'bg-white border-stone-200 text-stone-400 hover:text-stone-600'}`}>{useStripe ? '⚡ Stripe billing' : 'Bill via Stripe'}</button>
                                                        {useStripe
                                                            ? (stripeSent
                                                                ? <a href={first.stripeInvoiceUrl} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 bg-white border border-indigo-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-indigo-600 hover:bg-indigo-50 transition-colors">View ↗</a>
                                                                : <button onClick={() => createStripeInvoice(first)} disabled={stripeInvoicingId === first.id} className="px-3 py-1.5 bg-indigo-500 text-white rounded-lg text-[11px] font-black uppercase tracking-wide hover:bg-indigo-600 transition-colors disabled:opacity-40">{stripeInvoicingId === first.id ? '…' : '⚡ Stripe invoice'}</button>)
                                                            : <button onClick={() => emailInvoice(first)} disabled={emailingInvoiceId === first.id} className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 hover:text-stone-900 transition-colors disabled:opacity-40">{emailingInvoiceId === first.id ? '…' : '✉ Email'}</button>}
                                                        {info.orders.map(o => (
                                                            <button key={o.id} onClick={() => markInvoicePaid(o)} disabled={markingPaidId === o.id} title={`Mark ${o.invoiceNumber || fmtD(o.date)} paid`} className="px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-[11px] font-black uppercase tracking-wide hover:bg-emerald-600 transition-colors disabled:opacity-40">{markingPaidId === o.id ? '…' : `Paid ${info.orders.length > 1 ? fmtD(o.date) : ''}`.trim()}</button>
                                                        ))}
                                                    </div>
                                                </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}

                        {finTab === 'invoicing' && (
                            <div className="space-y-6">
                                {/* Admin-created custom invoices for a school */}
                                <CustomInvoices schools={users.filter(u => u.role === Role.SCHOOL_ADMIN).map(u => ({ id: u.id, name: u.schoolName || u.name || 'School' }))} />

                                <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                    <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-1">Outstanding order invoices</h3>
                                    <p className="text-[12px] font-medium text-stone-500 leading-relaxed mb-4">
                                        Bills from school orders placed on terms (Net-30). <b>Bill via Stripe</b> sends a hosted invoice (PDF + online payment + reminders);
                                        otherwise the printable invoice is used. <b>Mark paid</b> records the check when it arrives. Custom one-off invoices are above.
                                    </p>
                                    {(() => {
                                        const schools = users.filter(u => u.role === Role.SCHOOL_ADMIN && (u.allowCheck || u.useStripeInvoicing));
                                        if (!schools.length) return <p className="text-sm text-stone-400 font-bold py-4 text-center">No check-enabled schools yet. Turn on “pay by check” for a school first.</p>;
                                        return (
                                            <div className="space-y-4">
                                                {schools.map(s => {
                                                    const sInvoiced = cfBulk.filter(o => o.schoolId === s.id && o.paymentStatus === 'invoiced');
                                                    const groups: Record<string, BulkOrder[]> = {};
                                                    sInvoiced.forEach(o => { const k = o.invoiceNumber || o.id; if (!groups[k]) groups[k] = []; groups[k].push(o); });
                                                    const on = !!s.useStripeInvoicing;
                                                    return (
                                                        <div key={s.id} className="border border-stone-100 rounded-2xl p-4">
                                                            <div className="flex items-center justify-between gap-3 mb-3">
                                                                <div className="min-w-0">
                                                                    <p className="font-black text-stone-800 truncate">{s.schoolName || s.name}</p>
                                                                    <p className="text-[11px] font-bold text-stone-400 truncate">{s.email || 'no billing email'} · {sInvoiced.length} open invoice{sInvoiced.length === 1 ? '' : 's'}{s.stripeCustomerId ? ' · Stripe customer ✓' : ''}</p>
                                                                </div>
                                                                <button onClick={() => toggleStripeInvoicing(s.id, !on)} className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide border transition-colors shrink-0 ${on ? 'bg-indigo-500 border-indigo-500 text-white hover:bg-indigo-600' : 'bg-white border-stone-200 text-stone-500 hover:border-indigo-200 hover:text-indigo-600'}`}>⚡ Stripe {on ? 'On' : 'Off'}</button>
                                                            </div>
                                                            {on && !s.email && <p className="text-[11px] font-bold text-rose-500 mb-2">⚠ Add a billing email to this school before sending a Stripe invoice.</p>}
                                                            {Object.keys(groups).length === 0 ? (
                                                                <p className="text-[12px] font-bold text-stone-300 py-1">No outstanding check invoices.</p>
                                                            ) : (
                                                                <div className="divide-y divide-stone-50">
                                                                    {Object.entries(groups).map(([k, ords]) => {
                                                                        const first = ords[0];
                                                                        const total = ords.reduce((a, o) => a + (o.totalPrice || 0), 0);
                                                                        const sent = !!first.stripeInvoiceId;
                                                                        const paid = first.stripeInvoiceStatus === 'paid';
                                                                        return (
                                                                            <div key={k} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                                                                                <div className="min-w-0">
                                                                                    <p className="text-sm font-bold text-stone-700">{first.invoiceNumber || shortId(first.id)} <span className="text-stone-400 font-medium">· {ords.length} delivery{ords.length === 1 ? '' : 's'} · ${total.toFixed(2)}</span></p>
                                                                                    <p className="text-[10px] font-black uppercase tracking-wide mt-0.5">
                                                                                        {sent ? <span className={paid ? 'text-emerald-600' : 'text-indigo-600'}>Stripe {first.stripeInvoiceNumber || ''} · {paid ? 'paid' : 'open'}</span> : <span className="text-stone-300">not sent via Stripe</span>}
                                                                                    </p>
                                                                                </div>
                                                                                <div className="flex items-center gap-2 flex-wrap shrink-0">
                                                                                    {!sent
                                                                                        ? <button onClick={() => createStripeInvoice(first)} disabled={!s.email || stripeInvoicingId === first.id} title={!s.email ? 'Add a billing email first' : 'Create & email a real Stripe invoice'} className="px-3 py-1.5 bg-indigo-500 text-white rounded-lg text-[11px] font-black uppercase tracking-wide hover:bg-indigo-600 transition-colors disabled:opacity-40">{stripeInvoicingId === first.id ? '…' : '⚡ Create & send'}</button>
                                                                                        : (<>
                                                                                            <a href={first.stripeInvoiceUrl} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 bg-white border border-indigo-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-indigo-600 hover:bg-indigo-50 transition-colors">View ↗</a>
                                                                                            {first.stripeInvoicePdf && <a href={first.stripeInvoicePdf} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-500 hover:text-stone-800 transition-colors">PDF</a>}
                                                                                        </>)}
                                                                                    {!paid && <button onClick={() => markInvoicePaid(first)} disabled={markingPaidId === first.id} className="px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-[11px] font-black uppercase tracking-wide hover:bg-emerald-600 transition-colors disabled:opacity-40">{markingPaidId === first.id ? '…' : sent ? 'Paid (OOB)' : 'Mark paid'}</button>}
                                                                                </div>
                                                                            </div>
                                                                        );
                                                                    })}
                                                                </div>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        )}

                        {finTab === 'payouts' && (() => {
                            // Schools that earn a rebate, and what they're owed = confirmed revenue
                            // (parent + bulk, in the date range) × their rebate %. Report-only.
                            const rebateSchools = users.filter(u => u.role === Role.SCHOOL_ADMIN && (u.rebatePercent || 0) > 0);
                            const confirmedInRange = [...cfParent, ...cfBulk].filter(o => inRange(o.paidAt || o.date));
                            const rows = rebateSchools
                                .filter(s => matchSchool(s.id))
                                .map(s => {
                                    const sOrders = confirmedInRange.filter(o => o.schoolId === s.id);
                                    const revenue = sum(sOrders);
                                    const pct = s.rebatePercent || 0;
                                    return { s, pct, revenue, owed: Math.round(revenue * pct) / 100, count: sOrders.length };
                                })
                                .sort((a, b) => b.owed - a.owed);
                            const totalOwed = rows.reduce((a, r) => a + r.owed, 0);
                            const totalRevenue = rows.reduce((a, r) => a + r.revenue, 0);
                            return (
                                <div className="space-y-6">
                                    <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                                        {[
                                            { label: 'Owed to schools (range)', value: `$${totalOwed.toFixed(2)}`, hint: 'rebate due in range', color: 'text-orange-600' },
                                            { label: 'Revenue (rebate schools)', value: `$${totalRevenue.toFixed(2)}`, hint: 'confirmed, in range', color: 'text-stone-800' },
                                            { label: 'Rebate schools', value: String(rebateSchools.length), hint: 'with a rebate % set', color: 'text-stone-800' },
                                        ].map(k => (
                                            <div key={k.label} className="bg-white rounded-[2rem] border border-stone-100 p-5 shadow-sm">
                                                <p className="text-[10px] font-black uppercase tracking-widest text-stone-400">{k.label}</p>
                                                <p className={`text-2xl font-black font-display mt-1 ${k.color}`}>{k.value}</p>
                                                <p className="text-[11px] font-bold text-stone-400 mt-0.5">{k.hint}</p>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                        <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                                            <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">School payouts</h3>
                                            <div className="flex flex-wrap items-center gap-2">
                                                <input type="date" value={finFrom} onChange={e => setFinFrom(e.target.value)} title="From" className={scopeCls} />
                                                <span className="text-stone-300 font-black px-0.5">→</span>
                                                <input type="date" value={finTo} onChange={e => setFinTo(e.target.value)} title="To" className={scopeCls} />
                                                <select value={finSchool} onChange={e => setFinSchool(e.target.value)} className={scopeCls}>
                                                    <option value="all">All schools</option>
                                                    {schoolOpts.map(id => <option key={id} value={id}>{schoolNm(id)}</option>)}
                                                </select>
                                            </div>
                                        </div>
                                        {rebateSchools.length === 0 ? (
                                            <p className="text-sm text-stone-400 font-bold py-8 text-center">No schools have a rebate set. Open a school → <b>Meal standard</b> → set a <b>School rebate %</b>.</p>
                                        ) : (
                                            <div className="overflow-x-auto -mx-2">
                                                <table className="w-full text-left">
                                                    <thead><tr className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b-2 border-stone-100">
                                                        <th className="px-2 py-2">School</th><th className="px-2 py-2 text-center">Rebate</th><th className="px-2 py-2 text-right">Orders</th><th className="px-2 py-2 text-right">Revenue</th><th className="px-2 py-2 text-right">Owed</th>
                                                    </tr></thead>
                                                    <tbody className="divide-y divide-stone-50">
                                                        {rows.map(r => (
                                                            <tr key={r.s.id} className="hover:bg-stone-50 transition-colors">
                                                                <td className="px-2 py-2.5 text-sm font-bold text-stone-800 truncate max-w-[200px]">{r.s.schoolName || r.s.name}</td>
                                                                <td className="px-2 py-2.5 text-center text-xs font-black text-stone-500">{r.pct}%</td>
                                                                <td className="px-2 py-2.5 text-right text-xs font-bold text-stone-500">{r.count}</td>
                                                                <td className="px-2 py-2.5 text-right font-bold text-stone-700">${r.revenue.toFixed(2)}</td>
                                                                <td className="px-2 py-2.5 text-right font-black text-orange-600">${r.owed.toFixed(2)}</td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                    <tfoot><tr className="border-t-2 border-stone-100">
                                                        <td className="px-2 py-2.5 text-xs font-black uppercase tracking-wide text-stone-400" colSpan={3}>Total</td>
                                                        <td className="px-2 py-2.5 text-right font-black text-stone-700">${totalRevenue.toFixed(2)}</td>
                                                        <td className="px-2 py-2.5 text-right font-black text-orange-600">${totalOwed.toFixed(2)}</td>
                                                    </tr></tfoot>
                                                </table>
                                            </div>
                                        )}
                                        <p className="text-[11px] text-stone-400 font-medium mt-3">Rebate = confirmed order revenue (parent + bulk) × the school’s rebate %, for the date range above. Statement only — no money is moved automatically.</p>
                                    </div>
                                </div>
                            );
                        })()}

                    </div>
                    );
                })()}

                {/* CONTRACTS — every school's service agreement + renewal status */}
                {reportView === 'contracts' && (() => {
                    const schoolById = new Map(users.filter(u => u.role === Role.SCHOOL_ADMIN).map(u => [u.id, u]));
                    const rows = (contractsList || []).map(c => {
                        const end = c.serviceEndDate || '';
                        const days = end ? Math.ceil((new Date(end + 'T12:00:00').getTime() - Date.now()) / 86400000) : null;
                        return { ...c, school: schoolById.get(c.schoolId), days };
                    }).sort((a, b) => {
                        // soonest-to-expire first; unsigned/no-date last
                        const ad = a.days == null ? Infinity : a.days, bd = b.days == null ? Infinity : b.days;
                        return ad - bd;
                    });
                    const dueSoon = rows.filter(r => r.status === 'signed' && r.days != null && r.days <= 30).length;
                    return (
                        <div className="animate-in fade-in">
                            <div className="flex items-center justify-between mb-5">
                                <p className="text-sm font-medium text-stone-500">Every school's service agreement. {dueSoon > 0 ? <span className="font-black text-amber-600">{dueSoon} need renewing soon.</span> : 'All current.'}</p>
                                <button onClick={loadContracts} className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-900 transition-colors">↻ Refresh</button>
                            </div>
                            {contractsList === null ? (
                                <p className="text-center text-stone-400 font-bold py-16">Loading…</p>
                            ) : rows.length === 0 ? (
                                <div className="py-16 text-center bg-stone-50 rounded-[2rem] border-2 border-dashed border-stone-200"><p className="text-stone-400 font-bold">No agreements yet.</p><p className="text-stone-300 text-xs font-medium mt-1">Set one up from a school's row → Service agreement.</p></div>
                            ) : (
                                <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm overflow-hidden">
                                    <table className="w-full text-left">
                                        <thead className="bg-stone-50 text-stone-400 text-[10px] font-black uppercase tracking-widest">
                                            <tr><th className="px-5 py-3">School</th><th className="px-5 py-3">Service period</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">Expires</th><th className="px-5 py-3 text-right">Action</th></tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-50">
                                            {rows.map(r => {
                                                const stBadge = r.status === 'signed' ? 'bg-emerald-100 text-emerald-700' : r.status === 'sent' ? 'bg-amber-100 text-amber-700' : 'bg-stone-100 text-stone-500';
                                                const expCls = r.days == null ? 'text-stone-400' : r.days < 0 ? 'text-brand-red' : r.days <= 30 ? 'text-amber-600' : 'text-stone-600';
                                                const expTxt = r.days == null ? '—' : `${new Date(r.serviceEndDate + 'T12:00:00').toLocaleDateString()} · ${r.days < 0 ? `expired ${-r.days}d` : `${r.days}d left`}`;
                                                return (
                                                    <tr key={r.schoolId} className="hover:bg-stone-50 transition-colors">
                                                        <td className="px-5 py-3"><p className="font-bold text-stone-800 text-sm">{r.school?.schoolName || r.school?.name || r.schoolId}</p>{r.signerName && <p className="text-[10px] font-bold text-stone-400">signed by {r.signerName}{r.signedAt ? ` · ${new Date(r.signedAt).toLocaleDateString()}` : ''}</p>}</td>
                                                        <td className="px-5 py-3 text-sm font-bold text-stone-600">{r.servicePeriod || '—'}</td>
                                                        <td className="px-5 py-3"><span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wide ${stBadge}`}>{r.status === 'signed' ? '✅ Signed' : r.status === 'sent' ? '✍️ Awaiting' : 'Draft'}</span></td>
                                                        <td className={`px-5 py-3 text-sm font-bold ${expCls}`}>{expTxt}</td>
                                                        <td className="px-5 py-3 text-right">{r.school && <button onClick={() => openAgreementAdmin(r.school)} className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-900 hover:text-stone-900 transition-colors">{r.status === 'signed' ? 'Renew' : 'Open'}</button>}</td>
                                                    </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            )}
                        </div>
                    );
                })()}

                {/* TIMESHEETS — hourly staff & driver hours (office/salary are exempt) */}
                {reportView === 'timesheets' && (() => {
                    const fmtH = (mins: number) => `${Math.floor(mins / 60)}h ${mins % 60}m`;
                    const fmtDT = (iso?: string | null) => iso ? new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—';
                    const totalHours = tsData.employees.reduce((s, e) => s + (e.hours || 0), 0);
                    const totalPay = tsData.employees.reduce((s, e) => s + (e.pay || 0), 0);
                    const setRate = async (userId: string, rate: number) => {
                        try { await updateDoc(doc(db, 'users', userId), { hourlyRate: rate, payType: 'hourly' }); await loadTimesheets(); }
                        catch { alert('Could not save the rate.'); }
                    };
                    return (
                        <div className="space-y-6 animate-in fade-in">
                            <div className="flex flex-wrap items-end justify-between gap-3">
                                <div>
                                    <h2 className="text-2xl font-black text-stone-800 font-display">Timesheets</h2>
                                    <p className="text-stone-500 font-medium text-sm">Hourly staff &amp; drivers. <span className="text-stone-400">Salaried office workers are exempt and don't clock in.</span></p>
                                </div>
                                <div className="flex items-end gap-2">
                                    <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">From</label><input type="date" value={tsFrom} onChange={e => setTsFrom(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-emerald-200" /></div>
                                    <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">To</label><input type="date" value={tsTo} onChange={e => setTsTo(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-emerald-200" /></div>
                                </div>
                            </div>

                            <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                                <div className="bg-white rounded-2xl border border-stone-100 p-5 shadow-sm"><p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Total hours</p><p className="text-3xl font-black font-display text-stone-800 mt-1">{totalHours.toFixed(1)}</p></div>
                                <div className="bg-white rounded-2xl border border-stone-100 p-5 shadow-sm"><p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Est. payroll</p><p className="text-3xl font-black font-display text-emerald-600 mt-1">${totalPay.toFixed(2)}</p></div>
                                <div className="bg-white rounded-2xl border border-stone-100 p-5 shadow-sm"><p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">People</p><p className="text-3xl font-black font-display text-stone-800 mt-1">{tsData.employees.length}</p></div>
                            </div>

                            {/* QuickBooks Online — push these shifts to payroll (connection lives in Integrations) */}
                            <QuickBooksPanel mode="sync" from={tsFrom} to={tsTo} onGoIntegrations={() => onSetActiveTab?.('integrations')} />

                            {/* Per-employee totals (editable hourly rate) */}
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-4">By employee</h3>
                                {tsData.employees.length === 0 ? (
                                    <p className="text-sm text-stone-400 font-bold py-6 text-center">No hours clocked in this range.</p>
                                ) : (
                                    <div className="overflow-x-auto">
                                        <table className="w-full text-left">
                                            <thead className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b border-stone-100"><tr>
                                                <th className="pb-3 pl-2">Employee</th><th className="pb-3">Role</th><th className="pb-3 text-right">Hours</th><th className="pb-3 text-right">$/hr</th><th className="pb-3 text-right pr-2">Est. pay</th>
                                            </tr></thead>
                                            <tbody className="divide-y divide-stone-50">
                                                {tsData.employees.map(e => (
                                                    <tr key={e.userId} className="hover:bg-stone-50">
                                                        <td className="py-2.5 pl-2 font-bold text-stone-800">{e.userName} {e.open && <span className="text-[9px] font-black uppercase text-emerald-600">on clock</span>}</td>
                                                        <td className="py-2.5 text-xs font-bold text-stone-400">{e.role}</td>
                                                        <td className="py-2.5 text-right font-black text-stone-800">{e.hours.toFixed(2)}</td>
                                                        <td className="py-2.5 text-right">
                                                            <input type="number" min={0} step="0.5" defaultValue={e.rate || ''} placeholder="—" onBlur={ev => { const v = Number(ev.target.value) || 0; if (v !== e.rate) setRate(e.userId, v); }} className="w-20 bg-stone-50 border border-stone-200 rounded-lg py-1.5 px-2 font-bold text-stone-800 text-sm text-right outline-none focus:ring-2 focus:ring-emerald-200" />
                                                        </td>
                                                        <td className="py-2.5 text-right pr-2 font-black text-stone-700">${e.pay.toFixed(2)}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}
                            </div>

                            {/* Raw entries */}
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-4">Shifts</h3>
                                {tsData.entries.length === 0 ? (
                                    <p className="text-sm text-stone-400 font-bold py-6 text-center">No shifts in this range.</p>
                                ) : (
                                    <div className="divide-y divide-stone-50">
                                        {tsData.entries.slice(0, 200).map(e => (
                                            <div key={e.id} className="flex items-center gap-3 py-2.5 text-sm">
                                                <div className="flex-1 min-w-0"><p className="font-bold text-stone-800 truncate">{e.userName}</p><p className="text-[11px] font-bold text-stone-400">{fmtDT(e.clockInAt)} → {e.open ? <span className="text-emerald-600">on the clock</span> : fmtDT(e.clockOutAt)}</p></div>
                                                <span className="font-black text-stone-700 shrink-0">{fmtH(e.durationMins)}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}

                {/* DRIVERS — run timelines + vehicle expenses (GPS live map comes later) */}
                {reportView === 'drivers' && (() => {
                    const expTotal = driverExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);
                    const byCat: Record<string, number> = {};
                    driverExpenses.forEach(e => { byCat[e.category] = (byCat[e.category] || 0) + (Number(e.amount) || 0); });
                    const catIcon: Record<string, string> = { gas: '⛽', oil: '🛢️', maintenance: '🔧', tolls: '🛣️', other: '🧾' };
                    return (
                        <div className="space-y-6 animate-in fade-in">
                            <div>
                                <h2 className="text-2xl font-black text-stone-800 font-display">Fleet costs</h2>
                                <p className="text-stone-500 font-medium text-sm">Cost per delivery and all-time vehicle expenses. Live fleet, routes and runs are in the <span className="font-bold text-stone-600">Drivers</span> tab.</p>
                            </div>

                            {/* Cost per delivery */}
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                <div className="flex flex-wrap items-end justify-between gap-3 mb-4">
                                    <div>
                                        <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Cost per delivery</h3>
                                        <p className="text-[11px] font-bold text-stone-400">Vehicle expenses + driver labor ÷ meals & stops delivered.</p>
                                    </div>
                                    <div className="flex items-end gap-2">
                                        <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">From</label><input type="date" value={costFrom} max={costTo} onChange={e => setCostFrom(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-xs outline-none focus:ring-2 focus:ring-emerald-200" /></div>
                                        <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">To</label><input type="date" value={costTo} min={costFrom} onChange={e => setCostTo(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-xs outline-none focus:ring-2 focus:ring-emerald-200" /></div>
                                        <button
                                            onClick={() => {
                                                const s = costData?.summary; if (!s) return;
                                                const rows: (string | number | null)[][] = [];
                                                rows.push([`CaterTots — Cost per delivery`]);
                                                rows.push([`Range`, `${s.from} to ${s.to}`]);
                                                rows.push([]);
                                                rows.push(['Driver', 'Meals delivered', 'Stops delivered', 'Runs', 'Labor hours', 'Labor cost', 'Vehicle cost', 'Total cost', 'Cost per meal']);
                                                (costData.drivers || []).forEach((d: any) => rows.push([d.name, d.deliveredMeals, d.deliveredStops, d.runs, d.laborHours, d.laborCost.toFixed(2), d.vehicleCost.toFixed(2), d.totalCost.toFixed(2), d.costPerMeal != null ? d.costPerMeal.toFixed(2) : '']));
                                                rows.push(['TOTAL', s.deliveredMeals, s.deliveredStops, s.runsTotal, s.laborHours, s.laborCost.toFixed(2), s.vehicleCost.toFixed(2), s.totalCost.toFixed(2), s.costPerMeal != null ? s.costPerMeal.toFixed(2) : '']);
                                                downloadCsv(`driver-costs_${s.from}_to_${s.to}.csv`, rows);
                                            }}
                                            disabled={!costData?.drivers?.length}
                                            className="px-3 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest bg-stone-900 text-white hover:bg-black transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                                        >⬇ CSV</button>
                                    </div>
                                </div>
                                {costLoading ? (
                                    <p className="text-center text-stone-400 font-bold py-10">Crunching the numbers…</p>
                                ) : !costData?.summary ? (
                                    <p className="text-sm text-stone-400 font-bold py-6 text-center">No delivery data in this range yet.</p>
                                ) : (() => {
                                    const s = costData.summary;
                                    const cards = [
                                        { label: 'Cost / meal', value: s.costPerMeal != null ? `$${s.costPerMeal.toFixed(2)}` : '—', sub: `${s.deliveredMeals} meals`, color: 'text-emerald-600' },
                                        { label: 'Cost / stop', value: s.costPerStop != null ? `$${s.costPerStop.toFixed(2)}` : '—', sub: `${s.deliveredStops} stops`, color: 'text-sky-600' },
                                        { label: 'Cost / run', value: s.costPerRun != null ? `$${s.costPerRun.toFixed(0)}` : '—', sub: `${s.runsTotal} runs`, color: 'text-stone-800' },
                                        { label: 'Total cost', value: `$${s.totalCost.toFixed(0)}`, sub: 'in range', color: 'text-orange-600' },
                                    ];
                                    const labShare = s.totalCost ? Math.round((s.laborCost / s.totalCost) * 100) : 0;
                                    return (
                                        <div className="space-y-5">
                                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                                                {cards.map(c => (
                                                    <div key={c.label} className="bg-stone-50 rounded-2xl p-4">
                                                        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{c.label}</p>
                                                        <p className={`text-2xl font-black font-display mt-1 ${c.color}`}>{c.value}</p>
                                                        <p className="text-[11px] font-bold text-stone-400 mt-0.5">{c.sub}</p>
                                                    </div>
                                                ))}
                                            </div>

                                            {!s.ratesConfigured && (
                                                <div className="rounded-2xl bg-amber-50 border border-amber-100 px-4 py-3 text-sm font-bold text-amber-700">⚠️ No driver hourly rates set — labor cost is $0. Set each driver's rate in Team to include labor here.</div>
                                            )}

                                            {/* Labor vs vehicle split */}
                                            <div>
                                                <div className="flex items-center justify-between text-[11px] font-black uppercase tracking-wide text-stone-400 mb-1.5">
                                                    <span>Labor ${s.laborCost.toFixed(0)} · {s.laborHours}h</span>
                                                    <span>Vehicle ${s.vehicleCost.toFixed(0)}</span>
                                                </div>
                                                <div className="h-3 rounded-full bg-stone-100 overflow-hidden flex">
                                                    <div className="h-full bg-violet-500" style={{ width: `${labShare}%` }} />
                                                    <div className="h-full bg-orange-400" style={{ width: `${100 - labShare}%` }} />
                                                </div>
                                            </div>

                                            {/* Daily cost trend */}
                                            {costData.days?.length > 1 && (
                                                <ResponsiveContainer width="100%" height={200}>
                                                    <BarChart data={costData.days}>
                                                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f0ed" />
                                                        <XAxis dataKey="date" tickFormatter={(d: string) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { month: 'numeric', day: 'numeric' })} tick={{ fontSize: 10, fontWeight: 700, fill: '#a8a29e' }} axisLine={false} tickLine={false} />
                                                        <YAxis tick={{ fontSize: 10, fontWeight: 700, fill: '#a8a29e' }} axisLine={false} tickLine={false} />
                                                        <Tooltip cursor={{ fill: '#f5f5f4' }} contentStyle={{ borderRadius: 16, border: '1px solid #e7e5e4', fontWeight: 700, fontSize: 12 }} formatter={(v: any) => [`$${Number(v).toFixed(2)}`, 'Total cost']} labelFormatter={(d: string) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })} />
                                                        <Bar dataKey="totalCost" name="Total cost" fill="#2F8F4F" radius={[6, 6, 0, 0]} />
                                                    </BarChart>
                                                </ResponsiveContainer>
                                            )}

                                            {/* Per-driver breakdown */}
                                            {costData.drivers?.length > 0 && (
                                                <div className="overflow-x-auto">
                                                    <table className="w-full text-left">
                                                        <thead className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b border-stone-100"><tr>
                                                            <th className="pb-3 pl-2">Driver</th><th className="pb-3 text-center">Meals</th><th className="pb-3 text-center">Stops</th><th className="pb-3 text-right">Labor</th><th className="pb-3 text-right">Vehicle</th><th className="pb-3 text-right">Total</th><th className="pb-3 pr-2 text-right">$/meal</th>
                                                        </tr></thead>
                                                        <tbody className="divide-y divide-stone-50">
                                                            {costData.drivers.map((d: any) => (
                                                                <tr key={d.id} className="hover:bg-stone-50">
                                                                    <td className="py-2.5 pl-2 font-bold text-stone-800">{d.name}</td>
                                                                    <td className="py-2.5 text-center font-bold text-stone-600">{d.deliveredMeals}</td>
                                                                    <td className="py-2.5 text-center font-bold text-stone-600">{d.deliveredStops}</td>
                                                                    <td className="py-2.5 text-right font-bold text-stone-500">${d.laborCost.toFixed(0)}</td>
                                                                    <td className="py-2.5 text-right font-bold text-stone-500">${d.vehicleCost.toFixed(0)}</td>
                                                                    <td className="py-2.5 text-right font-black text-stone-800">${d.totalCost.toFixed(0)}</td>
                                                                    <td className="py-2.5 pr-2 text-right font-black text-emerald-600">{d.costPerMeal != null ? `$${d.costPerMeal.toFixed(2)}` : '—'}</td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            )}
                                        </div>
                                    );
                                })()}
                            </div>

                            {/* Expenses */}
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                                    <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide">Vehicle expenses <span className="text-stone-400 normal-case font-bold tracking-normal">· all-time</span></h3>
                                    <span className="text-xl font-black font-display text-stone-800">${expTotal.toFixed(2)}</span>
                                </div>
                                {Object.keys(byCat).length > 0 && (
                                    <div className="flex flex-wrap gap-2 mb-4">
                                        {Object.entries(byCat).map(([c, v]) => <span key={c} className="bg-stone-50 rounded-xl px-3 py-1.5 text-xs font-bold text-stone-600">{catIcon[c] || '🧾'} {c}: ${v.toFixed(2)}</span>)}
                                    </div>
                                )}
                                {driverExpenses.length === 0 ? (
                                    <p className="text-sm text-stone-400 font-bold py-6 text-center">No expenses logged yet.</p>
                                ) : (
                                    <div className="divide-y divide-stone-50">
                                        {driverExpenses.slice(0, 100).map(e => (
                                            <div key={e.id} className="flex items-center gap-3 py-2.5">
                                                <span className="text-lg w-6 text-center">{catIcon[e.category] || '🧾'}</span>
                                                <div className="flex-1 min-w-0">
                                                    <p className="font-bold text-stone-800 text-sm capitalize truncate">{e.category}{e.vehicle ? ` · ${e.vehicle}` : ''} <span className="text-stone-400 font-medium normal-case">— {e.driverName}</span></p>
                                                    <p className="text-[11px] font-bold text-stone-400">{e.date}{e.note ? ` · ${e.note}` : ''}</p>
                                                </div>
                                                {e.receiptUrl && <a href={e.receiptUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600 shrink-0">Receipt</a>}
                                                <span className="font-black text-stone-800 shrink-0">${Number(e.amount).toFixed(2)}</span>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>
                    );
                })()}

                {/* LUNCH FUND ("pay it forward") — donations raised, granted, and the grant tool */}
                {reportView === 'fund' && (() => {
                    const available = Math.max(0, Math.round((lunchFund.totalRaised - lunchFund.totalGranted) * 100) / 100);
                    const lunchesFunded = Math.floor(lunchFund.totalGranted / AVG_LUNCH_PRICE);
                    const parents = users
                        .filter(u => u.role === Role.PARENT)
                        .filter(u => { const q = fundRecipientSearch.trim().toLowerCase(); return !q || (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q); })
                        .slice(0, 12);
                    return (
                        <div className="space-y-6 animate-in fade-in max-w-3xl">
                            {/* Stat cards */}
                            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                                {[
                                    { label: 'Raised', value: `$${lunchFund.totalRaised.toFixed(2)}`, sub: 'from donations', color: 'text-rose-600' },
                                    { label: 'Granted', value: `$${lunchFund.totalGranted.toFixed(2)}`, sub: `${lunchFund.grantsCount} grant${lunchFund.grantsCount === 1 ? '' : 's'}`, color: 'text-orange-600' },
                                    { label: 'Available', value: `$${available.toFixed(2)}`, sub: 'to grant', color: 'text-emerald-600' },
                                    { label: 'Lunches funded', value: `~${lunchesFunded}`, sub: `at ~$${AVG_LUNCH_PRICE}/lunch`, color: 'text-pink-600' },
                                ].map(s => (
                                    <div key={s.label} className="bg-white rounded-2xl border border-stone-100 p-4 shadow-sm">
                                        <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{s.label}</p>
                                        <p className={`text-2xl font-black font-display mt-1 ${s.color}`}>{s.value}</p>
                                        <p className="text-[11px] font-bold text-stone-400 mt-0.5">{s.sub}</p>
                                    </div>
                                ))}
                            </div>

                            {/* Grant tool */}
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                                <h3 className="font-black text-stone-800 text-lg font-display flex items-center gap-2">🧡 Sponsor a family</h3>
                                <p className="text-sm text-stone-500 font-medium mt-1 mb-4">Grant fund money as wallet credit to a family in need. It draws from the available balance and lands in their wallet right away.</p>

                                {fundRecipient ? (
                                    <div className="flex items-center justify-between bg-stone-50 border border-stone-200 rounded-2xl px-4 py-3 mb-3">
                                        <div><p className="font-black text-stone-800">{fundRecipient.name}</p><p className="text-xs text-stone-400 font-medium">{fundRecipient.email}</p></div>
                                        <button onClick={() => setFundRecipient(null)} className="text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red">Change</button>
                                    </div>
                                ) : (
                                    <div className="mb-3">
                                        <input value={fundRecipientSearch} onChange={e => setFundRecipientSearch(e.target.value)} placeholder="Search a family by name or email…" className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-rose-200 outline-none" />
                                        {fundRecipientSearch.trim() && (
                                            <div className="mt-2 bg-white border border-stone-100 rounded-2xl overflow-hidden max-h-56 overflow-y-auto">
                                                {parents.length === 0 && <p className="px-4 py-3 text-sm text-stone-400 font-medium">No families found.</p>}
                                                {parents.map(u => (
                                                    <button key={u.id} onClick={() => { setFundRecipient(u); setFundRecipientSearch(''); }} className="w-full text-left px-4 py-2.5 hover:bg-stone-50 border-b border-stone-50">
                                                        <p className="text-sm font-bold text-stone-700 truncate">{u.name || 'Parent'}</p><p className="text-xs text-stone-400 font-medium truncate">{u.email}</p>
                                                    </button>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                )}

                                <div className="flex items-center gap-3">
                                    <div className="relative w-40">
                                        <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-stone-400 font-black">$</span>
                                        <input type="number" step="0.50" min="0" value={fundAmount} onChange={e => setFundAmount(e.target.value)} placeholder="0.00" className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3 pl-8 pr-3 font-bold text-stone-800 focus:ring-2 focus:ring-rose-200 outline-none" />
                                    </div>
                                    <button onClick={doFundGrant} disabled={!fundRecipient || fundBusy} className="px-6 py-3 bg-rose-500 hover:bg-rose-600 text-white font-black uppercase tracking-widest rounded-2xl text-xs transition-colors disabled:opacity-40 disabled:cursor-not-allowed shadow-lg shadow-rose-500/20">{fundBusy ? 'Granting…' : 'Grant credit'}</button>
                                </div>
                                {fundMsg && <p className={`text-sm font-bold mt-3 ${fundMsg.startsWith('✓') ? 'text-emerald-600' : 'text-brand-red'}`}>{fundMsg}</p>}
                            </div>

                            <p className="text-xs text-stone-400 font-medium">Donations are collected when parents check out (a “Lunch Fund” add-on). They accrue here automatically once the order is confirmed.</p>
                        </div>
                    );
                })()}

                {reportView === 'support' && (() => {
                    const fmtDur = (ms: number) => { if (!ms) return '—'; const m = Math.round(ms / 60000); if (m < 1) return '<1m'; if (m < 60) return `${m}m`; const h = Math.floor(m / 60); return `${h}h ${m % 60}m`; };
                    const s = supportStats;
                    const csatN = s ? s.csatUp + s.csatDown : 0;
                    return (
                        <div className="space-y-8">
                            {supportStatsLoading && <div className="py-16 text-center text-stone-400 font-bold">Crunching the numbers…</div>}
                            {!supportStatsLoading && s && (
                                <>
                                    <div className="grid grid-cols-2 lg:grid-cols-4 gap-6">
                                        <div className="bg-white p-6 rounded-[2rem] border border-stone-100 shadow-sm">
                                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Conversations</p>
                                            <p className="text-4xl font-black text-stone-800 font-display mt-1">{s.total}</p>
                                            <p className="text-xs font-bold text-orange-500 mt-1">{s.needsReply} need a reply</p>
                                        </div>
                                        <div className="bg-white p-6 rounded-[2rem] border border-stone-100 shadow-sm">
                                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Resolved</p>
                                            <p className="text-4xl font-black text-emerald-600 font-display mt-1">{s.total ? Math.round((s.resolved / s.total) * 100) : 0}%</p>
                                            <p className="text-xs font-bold text-stone-400 mt-1">{s.resolved} of {s.total}</p>
                                        </div>
                                        <div className="bg-white p-6 rounded-[2rem] border border-stone-100 shadow-sm">
                                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">First response</p>
                                            <p className="text-4xl font-black text-stone-800 font-display mt-1">{fmtDur(s.medianMs)}</p>
                                            <p className="text-xs font-bold text-stone-400 mt-1">median · avg {fmtDur(s.avgMs)}</p>
                                        </div>
                                        <div className="bg-white p-6 rounded-[2rem] border border-stone-100 shadow-sm">
                                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Satisfaction</p>
                                            <p className="text-4xl font-black text-stone-800 font-display mt-1">{csatN ? Math.round((s.csatUp / csatN) * 100) : 0}%</p>
                                            <p className="text-xs font-bold text-stone-400 mt-1">👍 {s.csatUp} · 👎 {s.csatDown}</p>
                                        </div>
                                    </div>

                                    <div className="bg-white p-6 rounded-[2rem] border border-stone-100 shadow-sm">
                                        <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest mb-4">Weekly volume</h3>
                                        {s.weeks.length === 0 ? (
                                            <p className="text-stone-400 font-bold text-sm py-8 text-center">No messages yet.</p>
                                        ) : (
                                            <ResponsiveContainer width="100%" height={260}>
                                                <BarChart data={s.weeks}>
                                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f0ed" />
                                                    <XAxis dataKey="label" tick={{ fontSize: 11, fontWeight: 700, fill: '#a8a29e' }} axisLine={false} tickLine={false} />
                                                    <YAxis tick={{ fontSize: 11, fontWeight: 700, fill: '#a8a29e' }} axisLine={false} tickLine={false} allowDecimals={false} />
                                                    <Tooltip cursor={{ fill: '#f5f5f4' }} contentStyle={{ borderRadius: 16, border: '1px solid #e7e5e4', fontWeight: 700, fontSize: 12 }} />
                                                    <Bar dataKey="conversations" name="New chats" fill="#2F8F4F" radius={[6, 6, 0, 0]} />
                                                    <Bar dataKey="messages" name="Messages" fill="#d6d3d1" radius={[6, 6, 0, 0]} />
                                                </BarChart>
                                            </ResponsiveContainer>
                                        )}
                                        <p className="text-[11px] font-medium text-stone-400 mt-2">Last {s.weeks.length} weeks · {s.responded} of {s.total} chats had a staff reply.</p>
                                    </div>
                                </>
                            )}
                            {!supportStatsLoading && !s && <div className="py-16 text-center text-stone-400 font-bold">No support data yet.</div>}

                            {/* Help Center article analytics — deflection signal: views + 👍/👎 */}
                            {(() => {
                                const arts = helpArticles;
                                const totalViews = arts.reduce((n, a) => n + (a.views || 0), 0);
                                const totalYes = arts.reduce((n, a) => n + (a.helpfulYes || 0), 0);
                                const totalNo = arts.reduce((n, a) => n + (a.helpfulNo || 0), 0);
                                const totalVotes = totalYes + totalNo;
                                const rows = [...arts].sort((a, b) => (b.views || 0) - (a.views || 0));
                                const needsWork = arts
                                    .map(a => ({ a, votes: (a.helpfulYes || 0) + (a.helpfulNo || 0), rate: ((a.helpfulYes || 0) + (a.helpfulNo || 0)) ? (a.helpfulYes || 0) / ((a.helpfulYes || 0) + (a.helpfulNo || 0)) : 1 }))
                                    .filter(x => x.votes >= 2 && x.rate < 0.5)
                                    .sort((x, y) => x.rate - y.rate);
                                return (
                                    <div className="bg-white p-6 rounded-[2rem] border border-stone-100 shadow-sm">
                                        <div className="flex items-center justify-between gap-3 mb-4">
                                            <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest">Help Center articles</h3>
                                            <button onClick={() => goTo('marketing')} className="text-[10px] font-black uppercase tracking-widest text-stone-400 hover:text-stone-600 transition-colors">Edit articles →</button>
                                        </div>
                                        {arts.length === 0 ? (
                                            <p className="text-stone-400 font-bold text-sm py-8 text-center">No articles published yet — add them in Marketing → Help Center.</p>
                                        ) : (
                                            <>
                                                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
                                                    <div className="bg-stone-50 rounded-2xl p-4"><p className="text-2xl font-black font-display text-stone-800">{arts.filter(a => a.published).length}</p><p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">Published</p></div>
                                                    <div className="bg-stone-50 rounded-2xl p-4"><p className="text-2xl font-black font-display text-stone-800">{totalViews.toLocaleString()}</p><p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">Total views</p></div>
                                                    <div className="bg-stone-50 rounded-2xl p-4"><p className="text-2xl font-black font-display text-emerald-600">{totalVotes ? Math.round((totalYes / totalVotes) * 100) : 0}%</p><p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">Found helpful</p></div>
                                                    <div className="bg-stone-50 rounded-2xl p-4"><p className="text-2xl font-black font-display text-stone-800">👍 {totalYes} 👎 {totalNo}</p><p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mt-1">{totalVotes} votes</p></div>
                                                </div>

                                                {needsWork.length > 0 && (
                                                    <div className="mb-5 rounded-2xl border border-amber-100 bg-amber-50 p-4">
                                                        <p className="text-[11px] font-black uppercase tracking-widest text-amber-700 mb-2">Needs attention · mostly 👎</p>
                                                        <div className="space-y-1">
                                                            {needsWork.map(x => (
                                                                <div key={x.a.id} className="flex items-center justify-between gap-3 text-sm">
                                                                    <span className="font-bold text-stone-700 truncate">{x.a.emoji} {x.a.title}</span>
                                                                    <span className="font-black text-amber-700 shrink-0">{Math.round(x.rate * 100)}% · 👍{x.a.helpfulYes || 0} 👎{x.a.helpfulNo || 0}</span>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="overflow-x-auto">
                                                    <table className="w-full text-left">
                                                        <thead className="text-[10px] font-black uppercase tracking-widest text-stone-400 border-b border-stone-100">
                                                            <tr><th className="pb-3 pl-2">Article</th><th className="pb-3">Category</th><th className="pb-3 text-right">Views</th><th className="pb-3 text-right">👍</th><th className="pb-3 text-right">👎</th><th className="pb-3 text-right pr-2">Helpful</th></tr>
                                                        </thead>
                                                        <tbody className="divide-y divide-stone-50">
                                                            {rows.map(a => {
                                                                const votes = (a.helpfulYes || 0) + (a.helpfulNo || 0);
                                                                const rate = votes ? Math.round(((a.helpfulYes || 0) / votes) * 100) : null;
                                                                return (
                                                                    <tr key={a.id} className="hover:bg-stone-50 transition-colors">
                                                                        <td className="py-2.5 pl-2 text-sm font-bold text-stone-800 truncate max-w-[220px]">{a.emoji} {a.title} {!a.published && <span className="text-[9px] font-black uppercase text-amber-600">draft</span>}</td>
                                                                        <td className="py-2.5 text-xs font-bold text-stone-400">{a.category}</td>
                                                                        <td className="py-2.5 text-right font-black text-stone-800">{(a.views || 0).toLocaleString()}</td>
                                                                        <td className="py-2.5 text-right font-bold text-emerald-600">{a.helpfulYes || 0}</td>
                                                                        <td className="py-2.5 text-right font-bold text-rose-500">{a.helpfulNo || 0}</td>
                                                                        <td className="py-2.5 text-right pr-2 font-black text-stone-600">{rate === null ? '—' : `${rate}%`}</td>
                                                                    </tr>
                                                                );
                                                            })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                );
                            })()}
                        </div>
                    );
                })()}

                {reportView === 'feedback' && !selectedDish && (
                    <div className="space-y-6">
                        {/* Summary stat cards */}
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="bg-gradient-to-br from-emerald-500 to-emerald-600 rounded-[2rem] p-6 text-white shadow-xl shadow-emerald-500/20">
                                <p className="text-emerald-100 font-black uppercase tracking-widest text-[10px] mb-1">Happiness Score</p>
                                <h2 className="text-5xl font-black font-display leading-none">{feedbackData.happinessScore}%</h2>
                                <p className="text-emerald-100 font-medium text-xs mt-2">% of ratings that were 😋</p>
                            </div>
                            <div className="bg-white rounded-[2rem] p-6 border border-stone-100 shadow-sm">
                                <p className="text-stone-400 font-black uppercase tracking-widest text-[10px] mb-1">Ratings Collected</p>
                                <h2 className="text-5xl font-black font-display leading-none text-stone-800">{feedbackData.totalRatingsCount}</h2>
                                <p className="text-stone-400 font-medium text-xs mt-2">across {feedbackData.itemPerformance.length} dishes · tap a dish below to see who voted</p>
                            </div>
                            <div className="bg-white rounded-[2rem] p-6 border border-stone-100 shadow-sm">
                                <p className="text-stone-400 font-black uppercase tracking-widest text-[10px] mb-1">Top &amp; Bottom Dish</p>
                                {feedbackData.mostLoved ? (
                                    <div className="space-y-1.5 mt-1">
                                        <p className="text-sm font-black text-emerald-600 truncate">😋 {feedbackData.mostLoved.name}</p>
                                        {feedbackData.needsWork
                                            ? <p className="text-sm font-black text-rose-500 truncate">🤢 {feedbackData.needsWork.name}</p>
                                            : <p className="text-xs font-medium text-stone-400">No disliked dishes yet 🎉</p>}
                                    </div>
                                ) : <p className="text-xs font-medium text-stone-400 mt-2">—</p>}
                            </div>
                        </div>

                        {/* Empty state */}
                        {feedbackData.itemPerformance.length === 0 ? (
                            <div className="bg-white rounded-[2rem] p-12 text-center shadow-sm border border-stone-100">
                                <div className="text-5xl mb-3">⭐</div>
                                <p className="font-black text-stone-600 font-display text-lg">No ratings yet</p>
                                <p className="text-sm text-stone-400 font-medium mt-1 max-w-md mx-auto">Parents can rate a meal once its service day is over (after 3 PM). As ratings come in, every dish will show its like / okay / dislike breakdown here.</p>
                            </div>
                        ) : (
                            <div>
                                <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest mb-3 mt-2">Every dish, ranked</h3>
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                                    {feedbackData.itemPerformance.map((item, idx) => {
                                        const t = item.stats.total || 1;
                                        const pct = (n: number) => `${(n / t) * 100}%`;
                                        return (
                                            <button
                                                key={item.id}
                                                type="button"
                                                onClick={() => openDishVoters({ id: item.id, name: item.name, image: item.image })}
                                                className="bg-white p-5 rounded-[1.75rem] border border-stone-100 shadow-sm text-left w-full cursor-pointer hover:border-emerald-300 hover:shadow-md transition-all group"
                                                title={`See who rated ${item.name}`}
                                            >
                                                <div className="flex items-center gap-4">
                                                    <div className="relative shrink-0">
                                                        <img src={item.image} className="w-14 h-14 rounded-xl object-cover bg-stone-100" referrerPolicy="no-referrer" />
                                                        {idx === 0 && <span className="absolute -top-2 -left-2 text-base">🏆</span>}
                                                    </div>
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex justify-between items-center gap-2">
                                                            <h4 className="font-black text-stone-800 truncate group-hover:text-emerald-700 transition-colors">{item.name}</h4>
                                                            <span className={`text-[11px] font-black px-2 py-0.5 rounded-full shrink-0 ${item.net >= 50 ? 'bg-emerald-100 text-emerald-700' : item.net >= 0 ? 'bg-yellow-100 text-yellow-700' : 'bg-rose-100 text-rose-700'}`}>
                                                                {item.net >= 0 ? '+' : ''}{item.net.toFixed(0)}
                                                            </span>
                                                        </div>
                                                        <p className="text-[10px] font-black uppercase tracking-wide text-stone-400">{item.category} · {item.stats.total} {item.stats.total === 1 ? 'rating' : 'ratings'} · <span className="text-emerald-600">see who →</span></p>
                                                    </div>
                                                </div>
                                                {/* Distribution bar */}
                                                <div className="flex h-2.5 rounded-full overflow-hidden mt-4 bg-stone-100">
                                                    {item.stats.liked > 0 && <div className="bg-emerald-500" style={{ width: pct(item.stats.liked) }} />}
                                                    {item.stats.neutral > 0 && <div className="bg-yellow-400" style={{ width: pct(item.stats.neutral) }} />}
                                                    {item.stats.disliked > 0 && <div className="bg-rose-500" style={{ width: pct(item.stats.disliked) }} />}
                                                </div>
                                                <div className="flex gap-4 text-xs mt-2.5 font-bold">
                                                    <span className="text-emerald-600">😋 {item.stats.liked}</span>
                                                    <span className="text-yellow-600">😐 {item.stats.neutral}</span>
                                                    <span className="text-rose-500">🤢 {item.stats.disliked}</span>
                                                </div>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* Per-dish voter table — full page, opened by tapping a dish */}
                {reportView === 'feedback' && selectedDish && (() => {
                    const ratingPill = (r: MealRating) => r === 'liked'
                        ? <span className="inline-flex items-center gap-1 bg-emerald-100 text-emerald-700 text-[11px] font-black px-2.5 py-1 rounded-full">😋 Liked</span>
                        : r === 'neutral'
                        ? <span className="inline-flex items-center gap-1 bg-yellow-100 text-yellow-700 text-[11px] font-black px-2.5 py-1 rounded-full">😐 Okay</span>
                        : <span className="inline-flex items-center gap-1 bg-rose-100 text-rose-600 text-[11px] font-black px-2.5 py-1 rounded-full">🤢 Disliked</span>;
                    const columns: { key: typeof dishSort.key; label: string }[] = [
                        { key: 'name', label: 'Name' },
                        { key: 'category', label: 'Category' },
                        { key: 'email', label: 'Email' },
                        { key: 'phone', label: 'Phone' },
                        { key: 'rating', label: 'Rating' },
                        { key: 'date', label: 'Date' },
                    ];
                    const ratingFilters: { key: 'all' | MealRating; label: string }[] = [
                        { key: 'all', label: 'All' },
                        { key: 'liked', label: '😋 Liked' },
                        { key: 'neutral', label: '😐 Okay' },
                        { key: 'disliked', label: '🤢 Disliked' },
                    ];
                    return (
                    <div className="space-y-5 animate-in fade-in slide-in-from-bottom-2">
                        {/* Page header */}
                        <div className="flex flex-wrap items-center gap-4">
                            <button onClick={() => setSelectedDish(null)} className="w-10 h-10 rounded-full bg-white border border-stone-100 shadow-sm flex items-center justify-center text-stone-500 hover:text-emerald-600 hover:border-emerald-200 transition-colors shrink-0" title="Back to feedback">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                            </button>
                            {selectedDish.image && <img src={selectedDish.image} className="w-12 h-12 rounded-xl object-cover bg-stone-100 shrink-0" referrerPolicy="no-referrer" />}
                            <div className="min-w-0">
                                <h2 className="text-2xl font-black text-stone-800 font-display leading-none truncate">{selectedDish.name}</h2>
                                <p className="text-xs text-stone-400 font-medium mt-1">{dishVoters.length} {dishVoters.length === 1 ? 'vote' : 'votes'} — who rated this dish and how</p>
                            </div>
                            <button
                                onClick={exportDishVotersCSV}
                                disabled={visibleDishVoters.length === 0}
                                className="ml-auto px-5 py-3 bg-emerald-500 text-white font-black rounded-2xl uppercase tracking-widest text-[11px] hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 transition-all disabled:opacity-40 flex items-center gap-2"
                            >
                                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3M4 6h16M4 6a2 2 0 012-2h12a2 2 0 012 2M4 6v12a2 2 0 002 2h12a2 2 0 002-2V6" /></svg>
                                Export CSV
                            </button>
                        </div>

                        {/* Toolbar: search + rating filter */}
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                            <div className="relative flex-1 max-w-md">
                                <svg className="w-4 h-4 absolute left-4 top-1/2 -translate-y-1/2 text-stone-400" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" /></svg>
                                <input
                                    value={dishVoterSearch}
                                    onChange={e => setDishVoterSearch(e.target.value)}
                                    placeholder="Search name, email or phone…"
                                    className="w-full bg-white border border-stone-200 rounded-2xl py-3 pl-11 pr-4 font-medium text-sm text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none"
                                />
                            </div>
                            <div className="flex items-center gap-1.5 bg-white border border-stone-200 rounded-2xl p-1">
                                {ratingFilters.map(f => (
                                    <button
                                        key={f.key}
                                        onClick={() => setDishRatingFilter(f.key)}
                                        className={`px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide transition-all ${dishRatingFilter === f.key ? 'bg-stone-900 text-white shadow-sm' : 'text-stone-500 hover:text-stone-800'}`}
                                    >
                                        {f.label}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {/* Table */}
                        <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm overflow-hidden">
                            <div className="overflow-auto custom-scrollbar max-h-[62vh]">
                                {visibleDishVoters.length === 0 ? (
                                    <p className="text-sm text-stone-400 font-medium p-10 text-center">{dishVoters.length === 0 ? 'No votes recorded for this dish.' : 'No voters match your search/filter.'}</p>
                                ) : (
                                    <table className="w-full text-left border-collapse">
                                        <thead className="bg-stone-50 sticky top-0 z-10">
                                            <tr className="text-[10px] font-black uppercase tracking-widest text-stone-400">
                                                {columns.map(col => {
                                                    const active = dishSort.key === col.key;
                                                    return (
                                                        <th key={col.key} className="px-5 py-3.5 whitespace-nowrap border-b border-stone-100">
                                                            <button onClick={() => toggleDishSort(col.key)} className={`flex items-center gap-1 uppercase tracking-widest hover:text-stone-600 transition-colors ${active ? 'text-emerald-600' : ''}`}>
                                                                {col.label}
                                                                <span className="text-[9px]">{active ? (dishSort.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
                                                            </button>
                                                        </th>
                                                    );
                                                })}
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100">
                                            {visibleDishVoters.map((v, i) => (
                                                <tr key={i} className="hover:bg-stone-50 transition-colors">
                                                    <td className="px-5 py-3.5 font-black text-stone-800 text-sm whitespace-nowrap">{v.name}</td>
                                                    <td className="px-5 py-3.5">
                                                        <span className={`text-[10px] font-black uppercase tracking-wide px-2 py-1 rounded-full ${v.category === 'School' ? 'bg-indigo-100 text-indigo-700' : 'bg-orange-100 text-orange-700'}`}>{v.category}</span>
                                                    </td>
                                                    <td className="px-5 py-3.5 text-sm text-stone-600 whitespace-nowrap">{v.email ? <a href={`mailto:${v.email}`} className="text-emerald-600 hover:text-emerald-700 font-bold">{v.email}</a> : <span className="text-stone-300">—</span>}</td>
                                                    <td className="px-5 py-3.5 text-sm text-stone-600 whitespace-nowrap">{v.phone ? <a href={`tel:${v.phone}`} className="hover:text-stone-800 font-medium">{v.phone}</a> : <span className="text-stone-300">—</span>}</td>
                                                    <td className="px-5 py-3.5 whitespace-nowrap">{ratingPill(v.rating)}</td>
                                                    <td className="px-5 py-3.5 text-sm text-stone-500 font-medium whitespace-nowrap">{new Date(v.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                        <p className="text-[11px] text-stone-400 font-bold px-1">Showing {visibleDishVoters.length} of {dishVoters.length} {dishVoters.length === 1 ? 'vote' : 'votes'}</p>
                    </div>
                    );
                })()}

                {reportView === 'orders' && (() => {
                    const columns: { key: OrderSortKey; label: string }[] = [
                        { key: 'date', label: 'Date' },
                        { key: 'student', label: 'Student' },
                        { key: 'school', label: 'School' },
                        { key: 'entree', label: 'Meal' },
                        { key: 'portion', label: 'Portion' },
                        { key: 'status', label: 'Status' },
                    ];
                    const statusColor = (s: string) => s === 'confirmed' ? 'bg-emerald-100 text-emerald-700'
                        : s === 'pending' ? 'bg-orange-100 text-orange-700'
                        : s === 'delivered' ? 'bg-indigo-100 text-indigo-700'
                        : 'bg-rose-100 text-rose-600';
                    // Label print status per order: from labelQueuedAt + the job's live status.
                    const jobStatusById: Record<string, string> = {};
                    const jobById: Record<string, PrintJob> = {};
                    printJobs.forEach(j => { jobStatusById[j.id] = j.status || 'queued'; jobById[j.id] = j; });
                    const labelBadge = (r: OrderRow) => {
                        if (!r.labelQueuedAt) return { txt: 'Not queued', cls: 'bg-stone-100 text-stone-400', emoji: '—', title: 'No label has been queued for this order yet.' };
                        const st = (r.labelJobId && jobStatusById[r.labelJobId]) || 'queued';
                        const jobForRow = r.labelJobId ? jobById[r.labelJobId] : null;
                        if (st === 'printed') return { txt: 'Printed', cls: 'bg-emerald-100 text-emerald-700', emoji: '✅', title: 'Label printed successfully.' };
                        if (jobForRow?.needsAttention && st !== 'error') return { txt: 'Out of labels', cls: 'bg-amber-100 text-amber-700', emoji: '🏷️', title: 'Printer is out of labels — load a new roll and it resumes automatically.' };
                        if (st === 'error') { const err = jobForRow?.error || 'Print failed — check the printer.'; return { txt: 'Error', cls: 'bg-rose-100 text-brand-red', emoji: '⚠️', title: err }; }
                        if (st === 'printing') return { txt: 'Printing', cls: 'bg-sky-100 text-sky-700', emoji: '🖨', title: 'Printing now…' };
                        return { txt: 'Queued', cls: 'bg-amber-100 text-amber-700', emoji: '⏳', title: 'Waiting in the print queue.' };
                    };
                    // Outstanding pay-by-check invoices (confirmed but not yet paid).
                    const outstanding = (bulkOrders || [])
                        .filter(o => o.status === 'confirmed' && o.paymentStatus === 'invoiced')
                        .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
                    const schoolNameFor = (id: string) => users.find(u => u.id === id)?.schoolName || schools.find(s => s.id === id)?.name || 'School';
                    const fmtShort = (d?: string) => d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—';
                    const outstandingTotal = outstanding.reduce((a, b) => a + (b.totalPrice || 0), 0);
                    return (
                    <div className="space-y-5">
                        {/* Outstanding invoices (pay-by-check) */}
                        {outstanding.length > 0 && (
                            <div className="bg-white p-5 rounded-[2rem] border border-amber-200 shadow-sm">
                                <div className="flex items-center justify-between mb-3">
                                    <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide flex items-center gap-2">🧾 Outstanding invoices <span className="text-stone-400 normal-case font-bold tracking-normal">· pay by check</span></h3>
                                    <span className="text-sm font-black text-amber-600">${outstandingTotal.toFixed(2)} due</span>
                                </div>
                                <div className="divide-y divide-stone-50">
                                    {outstanding.map(o => {
                                        const overdue = o.dueDate ? new Date(o.dueDate) < new Date() : false;
                                        return (
                                            <div key={o.id} className="flex items-center justify-between gap-4 py-2.5">
                                                <div className="min-w-0">
                                                    <p className="font-bold text-stone-800 text-sm truncate">{schoolNameFor(o.schoolId)}{o.invoiceNumber ? <span className="text-stone-400 font-bold"> · {o.invoiceNumber}</span> : ''}</p>
                                                    <p className="text-[11px] font-bold text-stone-400">Delivery {fmtShort(o.date)} · <span className={overdue ? 'text-rose-500' : 'text-amber-600'}>{overdue ? 'Overdue' : 'Due'} {fmtShort(o.dueDate)}</span>{o.poNumber ? ` · PO ${o.poNumber}` : ''}</p>
                                                </div>
                                                <div className="flex items-center gap-2 shrink-0">
                                                    <span className="font-black text-stone-800">${(o.totalPrice || 0).toFixed(2)}</span>
                                                    <button onClick={() => emailInvoice(o)} disabled={emailingInvoiceId === o.id} className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 hover:text-stone-900 transition-colors disabled:opacity-40">{emailingInvoiceId === o.id ? '…' : '✉ Email'}</button>
                                                    <button onClick={() => markInvoicePaid(o)} disabled={markingPaidId === o.id} className="px-3 py-1.5 bg-emerald-500 text-white rounded-lg text-[11px] font-black uppercase tracking-wide hover:bg-emerald-600 transition-colors disabled:opacity-40">{markingPaidId === o.id ? '…' : 'Mark paid'}</button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}

                        {/* Controls */}
                        <div className="bg-white p-5 rounded-[2rem] border border-stone-100 shadow-sm flex flex-col gap-4">
                            <div className="flex flex-wrap items-end gap-3">
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">From</label>
                                    <input type="date" value={orderStart} onChange={e => setOrderStart(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none" />
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">To</label>
                                    <input type="date" value={orderEnd} onChange={e => setOrderEnd(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none" />
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">School</label>
                                    <select value={orderSchoolFilter} onChange={e => setOrderSchoolFilter(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none">
                                        <option value="all">All schools</option>
                                        {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Status</label>
                                    <select value={orderStatusFilter} onChange={e => setOrderStatusFilter(e.target.value as any)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none">
                                        <option value="active">Active (not cancelled)</option>
                                        <option value="confirmed">Confirmed</option>
                                        <option value="pending">Pending</option>
                                        <option value="delivered">Delivered</option>
                                        <option value="cancelled">Cancelled</option>
                                        <option value="all">All</option>
                                    </select>
                                </div>
                                <div className="flex-1 min-w-[180px]">
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Search</label>
                                    <input value={orderSearch} onChange={e => setOrderSearch(e.target.value)} placeholder="Student, parent, school or meal…" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-medium text-sm text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none" />
                                </div>
                            </div>
                            <div className="flex flex-wrap items-center gap-3 border-t border-stone-100 pt-4">
                                <p className="text-sm font-black text-stone-700 mr-auto">{sortedOrderRows.length} {sortedOrderRows.length === 1 ? 'order' : 'orders'}</p>
                                <button onClick={printOrderLabels} disabled={sortedOrderRows.length === 0} className="px-5 py-3 bg-stone-900 text-white font-black rounded-2xl uppercase tracking-widest text-[11px] hover:bg-black transition-all disabled:opacity-40 flex items-center gap-2">
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a1 1 0 001-1v-4a1 1 0 00-1-1H9a1 1 0 00-1 1v4a1 1 0 001 1zm8-12V5a2 2 0 00-2-2H7a2 2 0 00-2 2v4h14z" /></svg>
                                    Print Labels
                                </button>
                                <button onClick={exportOrdersCSV} disabled={sortedOrderRows.length === 0} className="px-5 py-3 bg-emerald-500 text-white font-black rounded-2xl uppercase tracking-widest text-[11px] hover:bg-emerald-600 shadow-lg shadow-emerald-500/20 transition-all disabled:opacity-40 flex items-center gap-2">
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 10v6m0 0l-3-3m3 3l3-3M4 6h16M4 6a2 2 0 012-2h12a2 2 0 012 2M4 6v12a2 2 0 002 2h12a2 2 0 002-2V6" /></svg>
                                    Export CSV
                                </button>
                            </div>
                        </div>

                        {/* Orders table */}
                        <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm overflow-hidden">
                            <div className="overflow-auto custom-scrollbar max-h-[60vh]">
                                {sortedOrderRows.length === 0 ? (
                                    <p className="text-sm text-stone-400 font-medium p-10 text-center">No orders match these filters.</p>
                                ) : (
                                    <table className="w-full text-left border-collapse">
                                        <thead className="bg-stone-50 sticky top-0 z-10">
                                            <tr className="text-[10px] font-black uppercase tracking-widest text-stone-400">
                                                {columns.map(col => {
                                                    const active = orderSort.key === col.key;
                                                    return (
                                                        <th key={col.key} className="px-5 py-3.5 whitespace-nowrap border-b border-stone-100">
                                                            <button onClick={() => toggleOrderSort(col.key)} className={`flex items-center gap-1 uppercase tracking-widest hover:text-stone-600 transition-colors ${active ? 'text-emerald-600' : ''}`}>
                                                                {col.label}
                                                                <span className="text-[9px]">{active ? (orderSort.dir === 'asc' ? '▲' : '▼') : '↕'}</span>
                                                            </button>
                                                        </th>
                                                    );
                                                })}
                                                <th className="px-5 py-3.5 whitespace-nowrap border-b border-stone-100">Label</th>
                                                <th className="px-5 py-3.5 whitespace-nowrap border-b border-stone-100">Allergies</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-stone-100">
                                            {sortedOrderRows.map(r => (
                                                <tr key={r.id} className={`hover:bg-stone-50 transition-colors ${r.status === 'cancelled' ? 'opacity-60' : ''}`}>
                                                    <td className="px-5 py-3 text-sm text-stone-500 font-medium whitespace-nowrap">{new Date(r.date).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}</td>
                                                    <td className="px-5 py-3 text-sm font-black text-stone-800 whitespace-nowrap">{r.studentName}{r.grade ? <span className="text-stone-400 font-medium"> · {r.grade}</span> : null}</td>
                                                    <td className="px-5 py-3 text-sm text-stone-600 whitespace-nowrap">{r.schoolName || <span className="text-stone-300">—</span>}</td>
                                                    <td className="px-5 py-3 text-sm text-stone-700 min-w-[180px]">
                                                        <span className="font-bold">{r.entree}</span>
                                                        {(r.sides || r.drink) && <span className="block text-[11px] text-stone-400">{[r.sides, r.drink].filter(Boolean).join(' · ')}</span>}
                                                    </td>
                                                    <td className="px-5 py-3 text-sm text-stone-600 whitespace-nowrap">{r.portion}</td>
                                                    <td className="px-5 py-3 whitespace-nowrap"><span className={`text-[10px] font-black uppercase tracking-wide px-2 py-1 rounded-full ${statusColor(r.status)}`}>{r.status}</span></td>
                                                    <td className="px-5 py-3 whitespace-nowrap">{(() => {
                                                        const b = labelBadge(r);
                                                        const job = r.labelJobId ? jobById[r.labelJobId] : null;
                                                        return (
                                                            <span className="inline-flex items-center gap-1.5">
                                                                <span title={b.title} className={`text-[10px] font-black uppercase tracking-wide px-2 py-1 rounded-full cursor-default ${b.cls}`}>{b.emoji} {b.txt}</span>
                                                                {job && (
                                                                    <button
                                                                        onClick={() => handleReprint(job)}
                                                                        disabled={reprintingId === job.id}
                                                                        title="Reprint label"
                                                                        aria-label="Reprint label"
                                                                        className="w-6 h-6 rounded-full flex items-center justify-center text-stone-400 hover:text-white hover:bg-stone-900 transition-colors disabled:opacity-40"
                                                                    >
                                                                        {reprintingId === job.id
                                                                            ? <span className="text-[10px]">…</span>
                                                                            : <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" /></svg>}
                                                                    </button>
                                                                )}
                                                            </span>
                                                        );
                                                    })()}</td>
                                                    <td className="px-5 py-3 whitespace-nowrap">{r.allergies ? <span className="text-[11px] font-black text-brand-red bg-rose-50 px-2 py-1 rounded-full">⚠ {r.allergies}</span> : <span className="text-stone-300">—</span>}</td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                        <p className="text-[11px] text-stone-400 font-medium px-1">Manual fallback if the Pi/automation is down — <b>Print Labels</b> sends the same Brother DK-1201 design (header card per school, then one label per order) straight to the printer from your browser. Pick the Brother printer + the DK-1201 (29×90mm) label in the print dialog. Use the filters to scope it, or <b>Export CSV</b>.</p>
                    </div>
                    );
                })()}

                {reportView === 'labels' && (
                    <div className="animate-in fade-in">
                        <div className="flex items-center justify-between mb-6">
                            <div>
                                <h2 className="text-2xl font-black text-stone-800 font-display">🖨 Label print queue</h2>
                                <p className="text-sm font-medium text-stone-500 mt-0.5">Box-lunch labels heading to the kitchen printer, grouped by school. Newest first.</p>
                            </div>
                            <div className="flex items-center gap-2">
                                {(['queued', 'printing', 'printed', 'error'] as const).map(st => {
                                    const n = printJobs.filter(j => (j.status || 'queued') === st).length;
                                    const c = st === 'printed' ? 'text-emerald-600' : st === 'error' ? 'text-brand-red' : st === 'printing' ? 'text-sky-600' : 'text-stone-500';
                                    return <div key={st} className="text-center px-3"><p className={`text-xl font-black ${c}`}>{n}</p><p className="text-[9px] font-black uppercase tracking-widest text-stone-400">{st}</p></div>;
                                })}
                            </div>
                        </div>

                        {(() => {
                            const pausedJobs = printJobs.filter(j => j.needsAttention && (j.status || 'queued') !== 'printed' && (j.status || 'queued') !== 'error');
                            const erroredJobs = printJobs.filter(j => (j.status || 'queued') === 'error');
                            if (!pausedJobs.length && !erroredJobs.length) return null;
                            return (
                                <div className="mb-5 space-y-2">
                                    {pausedJobs.length > 0 && (
                                        <div className="flex items-start gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4">
                                            <span className="text-2xl leading-none">🏷️</span>
                                            <div className="min-w-0">
                                                <p className="font-black text-amber-800 text-sm">Printer needs attention — out of labels</p>
                                                <p className="text-[13px] font-medium text-amber-700 mt-0.5">{pausedJobs.length} job{pausedJobs.length === 1 ? '' : 's'} waiting{(() => { const names = pausedJobs.map(j => j.schoolName).filter(Boolean).slice(0, 3).join(', '); return names ? ` (${names}${pausedJobs.length > 3 ? '…' : ''})` : ''; })()}. Load a new label roll — printing resumes automatically within ~30s, no reprint needed.</p>
                                            </div>
                                        </div>
                                    )}
                                    {erroredJobs.length > 0 && (
                                        <div className="flex items-start gap-3 bg-rose-50 border border-rose-200 rounded-2xl px-5 py-4">
                                            <span className="text-2xl leading-none">⚠️</span>
                                            <div className="min-w-0">
                                                <p className="font-black text-brand-red text-sm">{erroredJobs.length} print job{erroredJobs.length === 1 ? '' : 's'} failed</p>
                                                <p className="text-[13px] font-medium text-rose-700 mt-0.5">Check the printer (labels, cover, USB cable), then use ↻ Reprint below.{erroredJobs[0]?.error ? ` Most recent: ${erroredJobs[0].error}` : ''}</p>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })()}

                        {printJobs.length === 0 ? (
                            <div className="py-16 text-center bg-stone-50 rounded-[2rem] border-2 border-dashed border-stone-200">
                                <p className="text-stone-400 font-bold">No print jobs yet.</p>
                                <p className="text-stone-300 text-xs font-medium mt-1">Jobs appear here automatically — the day-before batch, morning catch-up, and live emergencies. (If this stays empty, the print-queue Firestore rule may need publishing.)</p>
                            </div>
                        ) : (
                            <div className="bg-white rounded-[2rem] border border-stone-100 shadow-sm overflow-hidden">
                                <table className="w-full text-left">
                                    <thead className="bg-stone-50 text-stone-400 text-[10px] font-black uppercase tracking-widest">
                                        <tr><th className="px-5 py-3">School</th><th className="px-5 py-3">For</th><th className="px-5 py-3">Labels</th><th className="px-5 py-3">Status</th><th className="px-5 py-3">When</th><th className="px-5 py-3 text-right">Actions</th></tr>
                                    </thead>
                                    <tbody className="divide-y divide-stone-50">
                                        {printJobs.map(job => {
                                            const status = job.status || 'queued';
                                            const paused = !!job.needsAttention && status !== 'printed' && status !== 'error';
                                            const count = (job.labels || []).filter((l: any) => l && l.kind !== 'school_header').length || (job.labels || []).length;
                                            const badge = paused ? 'bg-amber-100 text-amber-700' : status === 'printed' ? 'bg-emerald-100 text-emerald-700' : status === 'error' ? 'bg-rose-100 text-brand-red' : status === 'printing' ? 'bg-sky-100 text-sky-700' : 'bg-stone-100 text-stone-500';
                                            const emoji = paused ? '🏷️' : status === 'printed' ? '✅' : status === 'error' ? '⚠️' : status === 'printing' ? '🖨' : '⏳';
                                            const statusLabel = paused ? 'out of labels' : status;
                                            const when = job.printedAt || job.createdAt;
                                            return (
                                                <tr key={job.id} className="hover:bg-stone-50 transition-colors">
                                                    <td className="px-5 py-3"><p className="font-bold text-stone-800 text-sm">{job.schoolName || '—'}</p>{job.batch && <p className="text-[10px] font-black uppercase tracking-wide text-stone-400">{job.batch === 'preorder' ? 'Day-before' : job.batch === 'morning' ? 'Morning' : job.batch === 'emergency' ? '🚨 Emergency' : job.batch}</p>}</td>
                                                    <td className="px-5 py-3 text-sm font-bold text-stone-600">{job.deliveryDate ? new Date(job.deliveryDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '—'}</td>
                                                    <td className="px-5 py-3 font-black text-stone-800">{count}</td>
                                                    <td className="px-5 py-3"><span className={`px-2.5 py-1 rounded-full text-[10px] font-black uppercase tracking-wide ${badge}`}>{emoji} {statusLabel}</span>{paused ? <p className="text-[10px] text-amber-700 font-medium mt-1">Waiting for a new label roll…</p> : status === 'error' && job.error && <p className="text-[10px] text-brand-red font-medium mt-1 max-w-[200px] truncate" title={job.error}>{job.error}</p>}</td>
                                                    <td className="px-5 py-3 text-xs font-medium text-stone-400">{when ? new Date(when).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—'}</td>
                                                    <td className="px-5 py-3 text-right"><button onClick={() => handleReprint(job)} disabled={reprintingId === job.id} className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-900 hover:text-stone-900 transition-colors disabled:opacity-40">{reprintingId === job.id ? '…' : '↻ Reprint'}</button></td>
                                                </tr>
                                            );
                                        })}
                                    </tbody>
                                </table>
                            </div>
                        )}
                    </div>
                )}

                {reportView === 'production' && (
                    <div className="animate-in fade-in">
                        <style>{`@media print { body * { visibility: hidden !important; } #kitchen-sheet, #kitchen-sheet * { visibility: visible !important; } #kitchen-sheet { position: absolute; left: 0; top: 0; width: 100%; padding: 0 !important; } .no-print { display: none !important; } }`}</style>

                        {/* Live kitchen display PIN — controls the wall-tablet board at /kitchen */}
                        <div className="no-print bg-white p-5 rounded-[2rem] border border-stone-100 shadow-sm flex flex-wrap items-end gap-4 mb-6">
                            <div className="flex-1 min-w-[220px]">
                                <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide flex items-center gap-2">📺 Kitchen display PIN</h3>
                                <p className="text-xs font-medium text-stone-500 mt-1">Cooks open <span className="font-bold text-stone-700">/kitchen</span> on a wall tablet and enter this PIN to see today’s live cook plan. {kitchenHasPin === false ? <span className="text-brand-red font-bold">No PIN set yet.</span> : kitchenHasPin === true ? <span className="text-emerald-600 font-bold">A PIN is active.</span> : ''}</p>
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">{kitchenHasPin ? 'New PIN' : 'Set PIN'}</label>
                                <input value={kitchenPinInput} onChange={e => { setKitchenPinInput(e.target.value.replace(/\D/g, '').slice(0, 8)); setKitchenPinMsg(''); }} inputMode="numeric" placeholder="4–8 digits" className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 tracking-[0.3em] w-40 focus:ring-2 focus:ring-emerald-200 outline-none" />
                            </div>
                            <button onClick={() => saveKitchenPin(false)} disabled={kitchenPinSaving} className="px-4 py-2.5 bg-brand-green text-white rounded-xl text-xs font-black uppercase tracking-wide hover:bg-brand-greenDark transition-colors disabled:opacity-40">{kitchenPinSaving ? 'Saving…' : kitchenHasPin ? 'Update PIN' : 'Save PIN'}</button>
                            {kitchenHasPin && <button onClick={() => { if (confirm('Clear the kitchen PIN? The board will lock until a new one is set.')) saveKitchenPin(true); }} disabled={kitchenPinSaving} className="px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs font-black uppercase tracking-wide text-stone-500 hover:border-brand-red hover:text-brand-red transition-colors disabled:opacity-40">Clear</button>}
                            {kitchenPinMsg && <p className={`w-full text-xs font-bold ${kitchenPinMsg.includes('saved') || kitchenPinMsg.includes('cleared') ? 'text-emerald-600' : 'text-brand-red'}`}>{kitchenPinMsg}</p>}
                        </div>

                        {/* Controls — shared Reports date range + school filter */}
                        <div className="no-print bg-white p-5 rounded-[2rem] border border-stone-100 shadow-sm flex flex-wrap items-end gap-3 mb-6">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">From</label>
                                <input type="date" value={orderStart} onChange={e => setOrderStart(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">To</label>
                                <input type="date" value={orderEnd} onChange={e => setOrderEnd(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">School</label>
                                <select value={orderSchoolFilter} onChange={e => setOrderSchoolFilter(e.target.value)} className="bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 font-bold text-stone-800 focus:ring-2 focus:ring-emerald-200 outline-none">
                                    <option value="all">All schools</option>
                                    {schools.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                                </select>
                            </div>
                            <div className="flex-1 min-w-[40px]" />
                            <button onClick={exportKitchenCSV} className="px-4 py-2.5 bg-white border border-stone-200 rounded-xl text-xs font-black uppercase tracking-wide text-stone-600 hover:border-emerald-200 hover:text-emerald-600 transition-colors">⬇ Export CSV</button>
                            <button onClick={() => window.print()} className="px-4 py-2.5 bg-stone-900 text-white rounded-xl text-xs font-black uppercase tracking-wide hover:bg-black transition-colors">🖨 Print</button>
                        </div>

                        <div id="kitchen-sheet" className="space-y-8">
                            <div className="border-b-2 border-stone-100 pb-4">
                                <h2 className="text-2xl font-black text-stone-800 font-display">Kitchen Production Sheet</h2>
                                <p className="text-sm font-bold text-stone-500 mt-1">
                                    {orderStart === orderEnd
                                        ? new Date(orderStart + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
                                        : `${new Date(orderStart + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${new Date(orderEnd + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}`}
                                    {' · '}{orderSchoolFilter === 'all' ? 'All schools' : (schools.find(s => s.id === orderSchoolFilter)?.name || 'School')}
                                    {' · '}<span className="text-stone-700">{kitchenData.childCount} individual meals</span>
                                    {kitchenData.bulkCount > 0 && <span> + {kitchenData.bulkCount} bulk portions</span>}
                                </p>
                            </div>

                            {kitchenData.childCount === 0 && kitchenData.bulkCount === 0 ? (
                                <div className="py-16 text-center bg-stone-50 rounded-[2rem] border-2 border-dashed border-stone-200">
                                    <p className="text-stone-400 font-bold">No confirmed orders in this range.</p>
                                    <p className="text-stone-300 text-xs font-medium mt-1">Only paid/confirmed lunches appear here (bag items aren't counted until checkout).</p>
                                </div>
                            ) : (
                                <>
                                    {/* PREP TOTALS */}
                                    <section>
                                        <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest mb-3">Prep Totals {orderStart !== orderEnd && <span className="text-stone-300 normal-case tracking-normal">(whole range)</span>}</h3>
                                        <div className="grid sm:grid-cols-2 gap-4">
                                            {kitchenData.totalsByCat.map(group => (
                                                <div key={group.label} className="bg-white rounded-2xl border border-stone-100 shadow-sm overflow-hidden">
                                                    <div className="px-4 py-2.5 bg-stone-50 border-b border-stone-100 flex items-center justify-between">
                                                        <span className="text-[11px] font-black text-stone-600 uppercase tracking-wide">{group.label}</span>
                                                        <div className="flex gap-3 text-[9px] font-black text-stone-400 uppercase tracking-widest"><span className="w-9 text-center">Jr</span><span className="w-9 text-center">Reg</span><span className="w-9 text-center">Super</span><span className="w-9 text-center">Total</span></div>
                                                    </div>
                                                    {group.rows.map(r => (
                                                        <div key={r.id} className="px-4 py-2.5 flex items-center justify-between border-b border-stone-50 last:border-0">
                                                            <span className="font-bold text-stone-700 text-sm truncate pr-2">{r.name}</span>
                                                            <div className="flex gap-3 shrink-0">
                                                                <span className="w-9 text-center font-bold text-stone-500 text-sm">{r.junior || '—'}</span>
                                                                <span className="w-9 text-center font-bold text-stone-500 text-sm">{r.regular || '—'}</span>
                                                                <span className="w-9 text-center font-bold text-stone-500 text-sm">{r.super || '—'}</span>
                                                                <span className="w-9 text-center font-black text-stone-900 text-sm">{r.regular + r.junior + r.super}</span>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            ))}
                                        </div>
                                    </section>

                                    {/* UPGRADES */}
                                    {Object.keys(kitchenData.upgrades).length > 0 && (
                                        <section>
                                            <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest mb-3">Upgrades To Prepare</h3>
                                            <div className="flex flex-wrap gap-2">
                                                {Object.entries(kitchenData.upgrades).map(([label, count]) => (
                                                    <span key={label} className="px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-black">{label} × {count}</span>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* ALLERGY ALERTS */}
                                    {kitchenData.allergyKids.length > 0 && (
                                        <section>
                                            <h3 className="text-sm font-black text-brand-red uppercase tracking-widest mb-3">⚠ Allergy Alerts ({kitchenData.allergyKids.length})</h3>
                                            <div className="bg-rose-50 border-2 border-rose-200 rounded-2xl p-4 space-y-1.5">
                                                {kitchenData.allergyKids.map(c => (
                                                    <div key={c.id} className="flex flex-wrap items-center gap-x-2 text-sm">
                                                        <span className="font-black text-stone-800">{c.studentName}</span>
                                                        <span className="text-stone-400 text-xs">({c.schoolName} · {new Date(c.date + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})</span>
                                                        {c.allergySafe && <span className="bg-brand-red text-white text-[9px] font-black uppercase px-1.5 py-0.5 rounded">Custom safe meal</span>}
                                                        {c.allergies.length > 0 && <span className="text-brand-red font-bold text-xs">avoid: {c.allergies.join(', ')}</span>}
                                                    </div>
                                                ))}
                                            </div>
                                        </section>
                                    )}

                                    {/* PACK LIST grouped by service date */}
                                    <section>
                                        <h3 className="text-sm font-black text-stone-400 uppercase tracking-widest mb-3">Pack List</h3>
                                        <div className="space-y-6">
                                            {kitchenData.dates.map(date => (
                                                <div key={date}>
                                                    <div className="flex items-center gap-2 mb-2">
                                                        <h4 className="text-base font-black text-stone-800 font-display">{new Date(date + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h4>
                                                        <span className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{kitchenData.byDate[date].length} meals</span>
                                                    </div>
                                                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                                                        {kitchenData.byDate[date].map(c => (
                                                            <div key={c.id} className={`rounded-2xl border p-3.5 break-inside-avoid ${c.allergies.length || c.allergySafe ? 'border-rose-200 bg-rose-50/40' : 'border-stone-100 bg-white'}`}>
                                                                <div className="flex items-center justify-between gap-2 mb-1.5">
                                                                    <span className="font-black text-stone-800 text-sm truncate">{c.studentName}{c.grade ? ` · ${c.grade}` : ''}</span>
                                                                    <span className="text-[9px] font-black uppercase tracking-wide bg-stone-100 text-stone-500 px-1.5 py-0.5 rounded shrink-0">{c.portion === 'Junior' ? 'Jr' : c.portion === 'Super' ? 'Super' : 'Reg'}</span>
                                                                </div>
                                                                <p className="text-[10px] font-bold text-stone-400 uppercase tracking-wide mb-1">{c.schoolName}</p>
                                                                <p className="text-sm font-bold text-stone-700 leading-snug">{c.entree}</p>
                                                                {(c.sides.length > 0 || c.drink) && <p className="text-xs text-stone-500 font-medium mt-0.5">{[...c.sides, c.drink].filter(Boolean).join(' · ')}</p>}
                                                                {c.tray && <p className="text-[11px] font-bold text-rose-600 mt-1">+ Family Tray: {c.tray}</p>}
                                                                {c.treat && <p className="text-[11px] font-black text-pink-600 mt-1">🎂 Birthday treat: {c.treat}</p>}
                                                                {c.allergies.length > 0 && <p className="text-[11px] font-black text-brand-red mt-1.5">⚠ Avoid: {c.allergies.join(', ')}</p>}
                                                                {c.notes && <p className="text-[11px] text-stone-500 italic mt-1 leading-snug">“{c.notes}”</p>}
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            ))}
                                            {kitchenData.dates.length === 0 && kitchenData.bulkCount > 0 && (
                                                <p className="text-sm text-stone-400 font-medium italic">Only school bulk orders in this range — see Prep Totals above (no individual labels).</p>
                                            )}
                                        </div>
                                    </section>
                                </>
                            )}
                        </div>
                    </div>
                )}
            </div>
            );
        })()}

        {activeTab === 'support' && (() => {
            const fmtTime = (iso?: string) => { if (!iso) return ''; try { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); } catch { return ''; } };
            const fmtWhen = (iso?: string) => { if (!iso) return ''; const d = new Date(iso); const today = new Date(); return d.toDateString() === today.toDateString() ? fmtTime(iso) : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
            const q = convSearch.trim().toLowerCase();
            const isSnoozed = (c: Conversation) => !!c.snoozedUntil && c.snoozedUntil > new Date().toISOString();
            const needsReply = (c: Conversation) => c.lastSenderRole === 'user' && c.status !== 'closed' && !isSnoozed(c);
            const hoursSince = (iso?: string) => iso ? (Date.now() - new Date(iso).getTime()) / 3600000 : 0;
            const passesFilter = (c: Conversation) =>
                convFilter === 'all' ? true
                : convFilter === 'resolved' ? c.status === 'closed'
                : convFilter === 'needs' ? needsReply(c)
                : c.status !== 'closed'; // 'open'
            const list = conversations.filter(c =>
                (!q || (c.userName || '').toLowerCase().includes(q) || (c.userEmail || '').toLowerCase().includes(q))
                && passesFilter(c)
            );
            const needsCount = conversations.filter(needsReply).length;
            const selectedConv = conversations.find(c => c.id === selectedConvId) || null;
            const su = selectedConvId ? users.find(u => u.id === selectedConvId) : null;
            const uOrders = selectedConvId ? orders.filter(o => o.userId === selectedConvId) : [];
            const uPending = uOrders.filter(o => o.status === 'pending').length;
            const uConfirmed = uOrders.filter(o => o.status === 'confirmed').length;
            const isMember = !!su?.students?.some(s => s.subscription?.status === 'active');
            return (
            <div className="h-[calc(100vh-13rem)] min-h-[440px] flex flex-col animate-in fade-in slide-in-from-bottom-4">
                <div className="flex justify-end items-center mb-6">
                    <div className="flex items-center gap-3">
                        <span className="text-xs font-bold text-stone-400">{conversations.length} conversation{conversations.length !== 1 ? 's' : ''}</span>
                        {isSupportAdmin && (
                            <button onClick={openSupportSettings} title="Support settings" aria-label="Support settings" className="w-9 h-9 rounded-xl bg-white border border-stone-200 text-stone-500 hover:text-stone-800 flex items-center justify-center transition-colors">
                                <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z" /><path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" /></svg>
                            </button>
                        )}
                        <button onClick={() => setShowNewChat(true)} className="px-3 py-2 bg-stone-900 text-white rounded-xl text-[11px] font-black uppercase tracking-wide hover:bg-black transition-colors">＋ New chat</button>
                    </div>
                </div>

                {/* Support settings — business hours + away auto-reply (admin only) */}
                {showSupportSettings && (
                    <div className="fixed inset-0 z-[120] flex items-start justify-center p-4 pt-16">
                        <div className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm" onClick={() => setShowSupportSettings(false)} />
                        <div className="relative bg-white rounded-[2rem] shadow-2xl border border-stone-100 w-full max-w-md max-h-[80vh] overflow-y-auto p-6 animate-in fade-in zoom-in-95">
                            <h2 className="text-xl font-black text-stone-800 font-display mb-1">Away auto-reply</h2>
                            <p className="text-xs text-stone-400 font-medium mb-4">Send an automatic reply when a customer messages outside your hours.</p>
                            <label className="flex items-center justify-between gap-3 mb-4 cursor-pointer">
                                <span className="text-sm font-bold text-stone-700">Enable away auto-reply</span>
                                <button onClick={() => setCfgDraft(p => ({ ...p, awayEnabled: !p.awayEnabled }))} className={`w-11 h-6 rounded-full transition-colors relative ${cfgDraft.awayEnabled ? 'bg-emerald-500' : 'bg-stone-200'}`}>
                                    <span className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${cfgDraft.awayEnabled ? 'left-[22px]' : 'left-0.5'}`} />
                                </button>
                            </label>
                            <label className="block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1.5">Open days</label>
                            <div className="flex gap-1 mb-4">
                                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d, i) => (
                                    <button key={d} onClick={() => toggleCfgDay(i)} className={`flex-1 py-2 rounded-lg text-[10px] font-black transition-colors ${(cfgDraft.openDays || []).includes(i) ? 'bg-emerald-500 text-white' : 'bg-stone-100 text-stone-400'}`}>{d[0]}</button>
                                ))}
                            </div>
                            <div className="grid grid-cols-2 gap-3 mb-4">
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1.5">Opens</label>
                                    <select value={cfgDraft.openHour ?? 9} onChange={e => setCfgDraft(p => ({ ...p, openHour: Number(e.target.value) }))} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-700 outline-none focus:ring-2 focus:ring-emerald-200">
                                        {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h}:00</option>)}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1.5">Closes</label>
                                    <select value={cfgDraft.closeHour ?? 17} onChange={e => setCfgDraft(p => ({ ...p, closeHour: Number(e.target.value) }))} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-700 outline-none focus:ring-2 focus:ring-emerald-200">
                                        {Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h}:00</option>)}
                                    </select>
                                </div>
                            </div>
                            <label className="block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1.5">Timezone</label>
                            <input value={cfgDraft.timezone || ''} onChange={e => setCfgDraft(p => ({ ...p, timezone: e.target.value }))} placeholder="America/Toronto" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-bold text-stone-700 outline-none focus:ring-2 focus:ring-emerald-200 mb-4" />
                            <label className="block text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1.5">Away message</label>
                            <textarea value={cfgDraft.awayMessage || ''} onChange={e => setCfgDraft(p => ({ ...p, awayMessage: e.target.value }))} rows={3} placeholder="We're away right now…" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-3 text-sm font-medium text-stone-700 resize-none outline-none focus:ring-2 focus:ring-emerald-200 mb-5" />
                            <div className="flex gap-2">
                                <button onClick={() => setShowSupportSettings(false)} className="flex-1 py-3 bg-stone-100 text-stone-500 font-black uppercase tracking-widest rounded-xl text-xs hover:bg-stone-200 transition-colors">Cancel</button>
                                <button onClick={saveSupportSettings} className="flex-1 py-3 bg-emerald-500 text-white font-black uppercase tracking-widest rounded-xl text-xs hover:bg-emerald-600 transition-colors">Save</button>
                            </div>
                        </div>
                    </div>
                )}

                {/* Proactive: start a conversation with any customer */}
                {showNewChat && (
                    <div className="fixed inset-0 z-[120] flex items-start justify-center p-4 pt-24">
                        <div className="absolute inset-0 bg-stone-900/40 backdrop-blur-sm" onClick={() => setShowNewChat(false)} />
                        <div className="relative bg-white rounded-[2rem] shadow-2xl border border-stone-100 w-full max-w-md max-h-[70vh] flex flex-col overflow-hidden animate-in fade-in zoom-in-95">
                            <div className="p-4 border-b border-stone-100">
                                <p className="font-black text-stone-800 font-display mb-2">Start a conversation</p>
                                <input autoFocus value={newChatSearch} onChange={e => setNewChatSearch(e.target.value)} placeholder="Search a customer by name or email…" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 text-sm font-bold text-stone-700 outline-none focus:ring-2 focus:ring-emerald-200" />
                            </div>
                            <div className="flex-1 overflow-y-auto">
                                {users.filter(u => (u.role === Role.PARENT || u.role === Role.SCHOOL_ADMIN) && (!newChatSearch.trim() || (u.name || '').toLowerCase().includes(newChatSearch.toLowerCase()) || (u.email || '').toLowerCase().includes(newChatSearch.toLowerCase()))).slice(0, 40).map(u => (
                                    <button key={u.id} onClick={() => startProactiveChat(u)} className="w-full text-left px-4 py-3 border-b border-stone-50 hover:bg-stone-50 flex items-center gap-3 transition-colors">
                                        <div className="w-9 h-9 rounded-full bg-stone-100 text-stone-500 font-black flex items-center justify-center uppercase shrink-0">{(u.name || '?').charAt(0)}</div>
                                        <div className="min-w-0">
                                            <p className="text-sm font-bold text-stone-700 truncate">{u.name || 'Customer'}</p>
                                            <p className="text-xs text-stone-400 font-medium truncate">{u.email}{u.schoolName ? ` · ${u.schoolName}` : ''}</p>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        </div>
                    </div>
                )}

                <div className="flex-1 min-h-0 flex gap-4">
                    {/* Conversation list */}
                    <div className={`${selectedConvId ? 'hidden lg:flex' : 'flex'} flex-col w-full lg:w-80 shrink-0 bg-white rounded-[2rem] border border-stone-100 shadow-sm overflow-hidden`}>
                        <div className="p-3 border-b border-stone-100 space-y-2">
                            <input value={convSearch} onChange={e => setConvSearch(e.target.value)} placeholder="Search name or email…" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2.5 px-4 text-sm font-bold text-stone-700 focus:ring-2 focus:ring-emerald-200 outline-none" />
                            <div className="flex p-0.5 bg-stone-100 rounded-xl">
                                {(['needs', 'open', 'resolved', 'all'] as const).map(f => (
                                    <button key={f} onClick={() => setConvFilter(f)} className={`flex-1 py-1.5 rounded-lg text-[9px] font-black uppercase tracking-wide transition-all ${convFilter === f ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>
                                        {f === 'needs' ? 'Needs' : f}{f === 'needs' && needsCount > 0 ? ` ${needsCount}` : ''}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <div className="flex-1 overflow-y-auto">
                            {list.length === 0 ? (
                                <div className="py-16 text-center text-stone-400 font-bold text-sm">No conversations yet</div>
                            ) : list.map(c => {
                                const unread = hasUnreadForStaff(c);
                                const active = c.id === selectedConvId;
                                return (
                                    <button key={c.id} onClick={() => setSelectedConvId(c.id)} className={`w-full text-left px-4 py-3 border-b border-stone-50 flex gap-3 items-center transition-colors ${active ? 'bg-emerald-50' : 'hover:bg-stone-50'}`}>
                                        <div className="w-10 h-10 rounded-full bg-stone-100 text-stone-500 font-black flex items-center justify-center shrink-0 uppercase">{(c.userName || '?').charAt(0)}</div>
                                        <div className="min-w-0 flex-1">
                                            <div className="flex items-center justify-between gap-2">
                                                <span className={`truncate text-sm flex items-center gap-1.5 ${unread ? 'font-black text-stone-900' : 'font-bold text-stone-700'}`}>
                                                    {c.userName || 'Customer'}
                                                    {c.status === 'closed' && <span className="text-[8px] font-black uppercase tracking-wide bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded shrink-0">Resolved</span>}
                                                </span>
                                                <span className="shrink-0 flex items-center gap-1">
                                                    {needsReply(c) && hoursSince(c.lastMessageAt) >= 3 && <span className="text-[8px] font-black uppercase bg-amber-100 text-amber-700 px-1 py-0.5 rounded">{Math.floor(hoursSince(c.lastMessageAt))}h</span>}
                                                    <span className="text-[10px] font-bold text-stone-300">{fmtWhen(c.lastMessageAt)}</span>
                                                </span>
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                                <span className={`truncate text-xs ${unread ? 'text-stone-600 font-bold' : 'text-stone-400 font-medium'}`}>{c.lastSenderRole === 'staff' ? 'You: ' : ''}{c.lastMessage || '…'}</span>
                                                {unread && <span className="w-2.5 h-2.5 rounded-full bg-brand-red shrink-0" />}
                                            </div>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Thread + context */}
                    {!selectedConvId ? (
                        <div className="hidden lg:flex flex-1 items-center justify-center bg-white rounded-[2rem] border border-stone-100 shadow-sm text-stone-300 font-bold">
                            Select a conversation
                        </div>
                    ) : (
                        <div className="flex-1 min-w-0 flex flex-col bg-white rounded-[2rem] border border-stone-100 shadow-sm overflow-hidden">
                            {/* Customer context card */}
                            <div className="px-5 py-3.5 border-b border-stone-100 bg-stone-50/60">
                                <div className="flex items-start gap-3">
                                    <button onClick={() => setSelectedConvId(null)} className="lg:hidden w-8 h-8 rounded-lg bg-white border border-stone-200 flex items-center justify-center text-stone-500 shrink-0" aria-label="Back">
                                        <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" /></svg>
                                    </button>
                                    <div className="min-w-0 flex-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-black text-stone-800">{selectedConv?.userName || su?.name || 'Customer'}</span>
                                            <span className={`text-[9px] font-black uppercase tracking-wide px-1.5 py-0.5 rounded ${selectedConv?.userRole === 'SCHOOL_ADMIN' ? 'bg-indigo-100 text-indigo-600' : 'bg-orange-100 text-orange-600'}`}>{selectedConv?.userRole === 'SCHOOL_ADMIN' ? 'School' : 'Parent'}</span>
                                            {isMember && <span title="Tots Club member" className="text-amber-500 text-sm">★</span>}
                                            {su && <span className="text-[11px] font-black text-emerald-600">Wallet ${(su.creditBalance || 0).toFixed(2)}</span>}
                                            {selectedConv?.status === 'closed' && <span className="text-[9px] font-black uppercase tracking-wide bg-emerald-100 text-emerald-700 px-1.5 py-0.5 rounded">Resolved</span>}
                                            {selectedConv?.snoozedUntil && selectedConv.snoozedUntil > new Date().toISOString() && <span className="text-[9px] font-black uppercase tracking-wide bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded">💤 {new Date(selectedConv.snoozedUntil).toLocaleDateString('en-US', { month: 'short', day: 'numeric', hour: 'numeric' })}</span>}
                                            {selectedConv?.csat && <span title="Customer rating" className="text-sm">{selectedConv.csat === 'up' ? '👍' : '👎'}</span>}
                                        </div>
                                        <p className="text-xs text-stone-400 font-medium truncate">{selectedConv?.userEmail || su?.email}{su?.phone ? ` · ${su.phone}` : ''}{(su?.schoolName || selectedConv?.schoolName) ? ` · ${su?.schoolName || selectedConv?.schoolName}` : ''}</p>
                                        {/* Students + allergies */}
                                        {(su?.students || []).length > 0 && (
                                            <div className="flex flex-wrap gap-1.5 mt-2">
                                                {su!.students.map(s => (
                                                    <span key={s.id} className="text-[10px] font-bold bg-white border border-stone-200 rounded-lg px-2 py-0.5 text-stone-600 flex items-center gap-1">
                                                        {s.subscription?.status === 'active' && <span className="text-amber-500">★</span>}
                                                        {s.name}{s.grade ? ` · ${s.grade}` : ''}
                                                        {(s.allergies || []).length > 0 && <span className="text-brand-red font-black">⚠ {s.allergies!.join(', ')}</span>}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                        <div className="flex items-center gap-3 mt-2 text-[11px] font-bold text-stone-500">
                                            <span>{uOrders.length} orders</span>
                                            {uPending > 0 && <span className="text-orange-600">{uPending} pending</span>}
                                            {uConfirmed > 0 && <span className="text-emerald-600">{uConfirmed} confirmed</span>}
                                            {su && <button onClick={() => onImpersonate(su.id)} className="text-indigo-500 hover:text-indigo-600 uppercase tracking-wide">View as →</button>}
                                        </div>
                                        {/* Quick actions — act without leaving the chat */}
                                        <div className="flex flex-wrap gap-1.5 mt-2">
                                            {su && <button onClick={() => openCreditModal(su)} className="text-[10px] font-black uppercase tracking-wide px-2.5 py-1.5 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100 transition-colors">＋ Credit</button>}
                                            {su && <button onClick={() => { setExpandedOrderMonths(new Set()); setViewingOrdersUser(su); }} className="text-[10px] font-black uppercase tracking-wide px-2.5 py-1.5 rounded-lg bg-white text-stone-600 border border-stone-200 hover:bg-stone-50 transition-colors">Orders & refunds</button>}
                                            <button onClick={() => setShowNotes(s => !s)} className={`text-[10px] font-black uppercase tracking-wide px-2.5 py-1.5 rounded-lg border transition-colors ${showNotes ? 'bg-amber-100 text-amber-700 border-amber-300' : 'bg-white text-stone-600 border-stone-200 hover:bg-stone-50'}`}>📝 Notes{notes.length ? ` ${notes.length}` : ''}</button>
                                        </div>
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button onClick={emailTranscript} title="Email transcript" aria-label="Email transcript" className="w-8 h-8 rounded-lg bg-white border border-stone-200 text-stone-500 hover:text-indigo-600 hover:border-indigo-200 flex items-center justify-center transition-colors">
                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 8l9 6 9-6M5 6h14a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2z" /></svg>
                                        </button>
                                        <div className="relative">
                                            <button onClick={() => setShowSnooze(s => !s)} title="Snooze" aria-label="Snooze" className="w-8 h-8 rounded-lg bg-white border border-stone-200 text-stone-500 hover:text-amber-600 hover:border-amber-200 flex items-center justify-center transition-colors">
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                                            </button>
                                            {showSnooze && (
                                                <>
                                                    <div className="fixed inset-0 z-20" onClick={() => setShowSnooze(false)} />
                                                    <div className="absolute right-0 top-full mt-1 bg-white rounded-xl shadow-xl border border-stone-100 z-30 py-1 w-32">
                                                        <button onClick={() => snoozeFor(1)} className="w-full text-left px-3 py-2 text-xs font-bold text-stone-600 hover:bg-stone-50">1 hour</button>
                                                        <button onClick={() => snoozeFor(4)} className="w-full text-left px-3 py-2 text-xs font-bold text-stone-600 hover:bg-stone-50">4 hours</button>
                                                        <button onClick={() => snoozeFor('tomorrow')} className="w-full text-left px-3 py-2 text-xs font-bold text-stone-600 hover:bg-stone-50">Tomorrow 8am</button>
                                                        {selectedConv?.snoozedUntil && <button onClick={() => { setSnooze(selectedConvId!, null); setShowSnooze(false); }} className="w-full text-left px-3 py-2 text-xs font-bold text-brand-red hover:bg-stone-50 border-t border-stone-50">Un-snooze</button>}
                                                    </div>
                                                </>
                                            )}
                                        </div>
                                        <button onClick={() => setConversationStatus(selectedConvId!, selectedConv?.status === 'closed' ? 'open' : 'closed')} className={`text-[10px] font-black uppercase tracking-wide px-2.5 py-1.5 rounded-lg border transition-colors ${selectedConv?.status === 'closed' ? 'bg-stone-100 border-stone-200 text-stone-500' : 'bg-white border-emerald-200 text-emerald-600 hover:bg-emerald-50'}`}>
                                            {selectedConv?.status === 'closed' ? 'Reopen' : 'Resolve'}
                                        </button>
                                    </div>
                                </div>
                            </div>

                            {/* Internal team notes (staff-only, never shown to the customer) */}
                            {showNotes && (
                                <div className="border-b border-amber-200 bg-amber-50/70 px-5 py-3 max-h-48 overflow-y-auto">
                                    <p className="text-[10px] font-black uppercase tracking-widest text-amber-700 mb-2">🔒 Team notes — only staff can see these</p>
                                    <div className="space-y-1.5 mb-2">
                                        {notes.length === 0 && <p className="text-xs text-amber-600/70 font-medium">No notes yet.</p>}
                                        {notes.map(n => (
                                            <div key={n.id} className="group flex items-start gap-2 text-xs">
                                                <div className="flex-1 min-w-0">
                                                    <span className="font-bold text-amber-800 whitespace-pre-wrap break-words"><span className="text-amber-500">{n.authorName}:</span> {n.text}</span>
                                                    <span className="block text-[10px] font-bold text-amber-500/80 mt-0.5">{(() => { try { return new Date(n.createdAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); } catch { return ''; } })()}</span>
                                                </div>
                                                <button onClick={() => deleteNote(selectedConvId!, n.id)} aria-label="Delete note" className="opacity-0 group-hover:opacity-100 text-amber-400 hover:text-brand-red shrink-0 transition-opacity">
                                                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                                </button>
                                            </div>
                                        ))}
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <input value={noteText} onChange={e => setNoteText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); saveNote(); } }} placeholder="Add an internal note…" className="flex-1 bg-white border border-amber-200 rounded-lg py-1.5 px-3 text-xs font-medium text-stone-700 outline-none focus:ring-2 focus:ring-amber-200" />
                                        <button onClick={saveNote} disabled={!noteText.trim()} className="text-[10px] font-black uppercase tracking-wide px-3 py-1.5 rounded-lg bg-amber-500 text-white hover:bg-amber-600 transition-colors disabled:opacity-40">Add</button>
                                    </div>
                                </div>
                            )}

                            {/* Messages */}
                            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 bg-stone-50/40">
                                {convMessages.length >= chatLimit && (
                                    <div className="text-center">
                                        <button onClick={() => setChatLimit(l => l + 20)} className="text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600 px-3 py-1.5">Load earlier</button>
                                    </div>
                                )}
                                {convMessages.map(m => {
                                    const staff = m.senderRole === 'staff';
                                    const editing = editingMsgId === m.id;
                                    return (
                                        <div key={m.id} className={`group flex flex-col ${staff ? 'items-end' : 'items-start'}`}>
                                            {!staff && <span className="text-[10px] font-black uppercase tracking-wide text-stone-400 mb-1 ml-1">{m.senderName || 'Customer'}</span>}
                                            {staff && (
                                                <span className="flex items-center gap-1.5 mb-1 mr-1">
                                                    <span className="text-[10px] font-black uppercase tracking-wide text-stone-400">{m.senderName || 'You'}</span>
                                                    {m.senderAvatar
                                                        ? <img src={m.senderAvatar} alt="" className="w-5 h-5 rounded-full object-cover" />
                                                        : <span className="w-5 h-5 rounded-full bg-emerald-500 text-white text-[9px] font-black flex items-center justify-center">{(m.senderName || 'S').charAt(0)}</span>}
                                                </span>
                                            )}
                                            {editing ? (
                                                <div className="w-72 max-w-[85%]">
                                                    <textarea value={editingText} onChange={e => setEditingText(e.target.value)} rows={2} autoFocus className="w-full resize-none bg-white border border-emerald-200 rounded-xl px-3 py-2 text-sm text-stone-800 outline-none focus:ring-2 focus:ring-emerald-200" />
                                                    <div className="flex gap-3 mt-1 justify-end">
                                                        <button onClick={() => setEditingMsgId(null)} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600">Cancel</button>
                                                        <button onClick={() => saveEditMsg(m)} className="text-[10px] font-black uppercase tracking-wide text-emerald-600 hover:text-emerald-700">Save</button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="relative max-w-[75%]">
                                                    {staff && m.text && <button onClick={() => startEditMsg(m)} aria-label="Edit message" className="absolute top-1 -left-6 opacity-0 group-hover:opacity-100 text-stone-300 hover:text-stone-600 transition-opacity"><svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg></button>}
                                                    <div className={`overflow-hidden rounded-2xl ${staff ? 'bg-emerald-500 text-white rounded-br-md' : 'bg-white text-stone-800 border border-stone-100 rounded-bl-md'}`}>
                                                        {m.imageUrl && <a href={m.imageUrl} target="_blank" rel="noreferrer" className="block"><img src={m.imageUrl} loading="lazy" alt="attachment" className="max-h-64 w-full object-cover" /></a>}
                                                        {m.text && <div className="px-3.5 py-2.5 text-sm font-medium leading-snug whitespace-pre-wrap break-words"><ChatText text={m.text} /></div>}
                                                    </div>
                                                </div>
                                            )}
                                            {!editing && <div className="max-w-[75%]"><MessageReactions reactions={m.reactions} myId={currentUser?.id || ''} align={staff ? 'right' : 'left'} onToggle={(emoji, has) => selectedConvId && toggleReaction(selectedConvId, m.id, emoji, currentUser?.id || '', has)} /></div>}
                                            <span className="text-[10px] text-stone-300 font-bold mt-1 mx-1">
                                                {fmtTime(m.createdAt)}
                                                {m.editedAt && <button onClick={() => setHistoryMsgId(h => h === m.id ? null : m.id)} className="ml-1 text-stone-400 hover:text-stone-600 underline">edited</button>}
                                            </span>
                                            {historyMsgId === m.id && (m.editHistory || []).length > 0 && (
                                                <div className={`mt-1 max-w-[75%] bg-stone-100 rounded-xl p-2.5 ${staff ? 'self-end' : 'self-start'}`}>
                                                    <p className="text-[9px] font-black uppercase tracking-widest text-stone-400 mb-1">Previous versions</p>
                                                    {m.editHistory!.map((h, i) => <p key={i} className="text-[11px] text-stone-500 line-through mb-0.5 whitespace-pre-wrap break-words">{h}</p>)}
                                                </div>
                                            )}
                                        </div>
                                    );
                                })}
                                {convMessages.length === 0 && <div className="h-full flex items-center justify-center text-stone-300 font-bold text-sm">No messages yet — say hello to start.</div>}
                                {isTyping(selectedConv?.userTypingAt, chatNow) && (
                                    <div className="flex items-start"><div className="bg-white border border-stone-100 rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm font-medium text-stone-400">typing…</div></div>
                                )}
                                {(() => {
                                    const last = convMessages[convMessages.length - 1];
                                    if (last && last.senderRole === 'staff' && selectedConv?.userReadAt && selectedConv.userReadAt >= last.createdAt) {
                                        return <div className="text-right text-[10px] font-bold text-stone-400 pr-1">Seen {fmtTime(selectedConv.userReadAt)}</div>;
                                    }
                                    return null;
                                })()}
                                <div ref={chatEndRef} />
                            </div>

                            {/* Reply composer */}
                            <div className="border-t border-stone-100 p-3 relative">
                                {/* Canned replies popover */}
                                {showCanned && (
                                    <>
                                        <div className="fixed inset-0 z-20" onClick={() => setShowCanned(false)} />
                                        <div className="absolute bottom-full left-3 right-3 mb-2 bg-white rounded-2xl shadow-xl border border-stone-100 z-30 max-h-80 overflow-y-auto animate-in fade-in zoom-in-95 origin-bottom">
                                            <div className="px-4 py-2.5 border-b border-stone-100 flex items-center justify-between sticky top-0 bg-white">
                                                <span className="text-[11px] font-black uppercase tracking-widest text-stone-400">Canned Replies</span>
                                            </div>
                                            {cannedReplies.length === 0 && <p className="px-4 py-3 text-xs text-stone-400 font-medium">No saved replies yet — add one below.</p>}
                                            {cannedReplies.length > 0 && (
                                                <div className="p-2 grid grid-cols-2 gap-2">
                                                    {cannedReplies.map(cr => (
                                                        <div key={cr.id} className="group relative">
                                                            <button onClick={() => insertCanned(cr.body)} className="w-full h-full text-left bg-stone-50 hover:bg-emerald-50 border border-stone-100 hover:border-emerald-200 rounded-xl p-2.5 transition-colors">
                                                                <p className="text-xs font-black text-stone-700 truncate pr-4">{cr.title}</p>
                                                                <p className="text-[11px] text-stone-400 font-medium mt-0.5 leading-snug" style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{cr.body}</p>
                                                            </button>
                                                            <button onClick={() => deleteCannedReply(cr.id)} aria-label="Delete" className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 w-5 h-5 rounded-md bg-white/90 border border-stone-200 text-stone-400 hover:text-brand-red flex items-center justify-center transition-opacity">
                                                                <svg className="w-3 h-3" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                            <div className="p-3 bg-stone-50 space-y-2 sticky bottom-0">
                                                <input value={newCanTitle} onChange={e => setNewCanTitle(e.target.value)} placeholder="Title (e.g. Refund policy)" className="w-full bg-white border border-stone-200 rounded-lg py-2 px-3 text-xs font-bold text-stone-700 outline-none focus:ring-2 focus:ring-emerald-200" />
                                                <textarea value={newCanBody} onChange={e => setNewCanBody(e.target.value)} placeholder="Reply text…" rows={2} className="w-full bg-white border border-stone-200 rounded-lg py-2 px-3 text-xs font-medium text-stone-700 resize-none outline-none focus:ring-2 focus:ring-emerald-200" />
                                                <button onClick={saveCanned} disabled={!newCanBody.trim()} className="w-full py-2 bg-stone-800 text-white rounded-lg text-[10px] font-black uppercase tracking-widest hover:bg-black transition-colors disabled:opacity-40">Save reply</button>
                                            </div>
                                        </div>
                                    </>
                                )}
                                {showStaffEmoji && <MascotEmojiPicker onPick={(id) => onReplyChange(`${replyText}${replyText && !replyText.endsWith(' ') ? ' ' : ''}:ct-${id}: `)} onClose={() => setShowStaffEmoji(false)} />}
                                <div className="flex items-end gap-2">
                                    <input ref={replyFileRef} type="file" accept="image/*" className="hidden" onChange={onPickReplyImage} />
                                    <button onClick={() => setShowCanned(s => !s)} aria-label="Canned replies" title="Canned replies" className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center transition-colors ${showCanned ? 'bg-emerald-500 text-white' : 'bg-stone-100 text-stone-500 hover:bg-stone-200'}`}>
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M13 10V3L4 14h7v7l9-11h-7z" /></svg>
                                    </button>
                                    <button onClick={() => setShowStaffEmoji(s => !s)} aria-label="Mascot emoji" title="CaterTots emoji" className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center transition-colors ${showStaffEmoji ? 'bg-emerald-500 text-white' : 'bg-stone-100 text-stone-500 hover:bg-stone-200'}`}>
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" d="M9 10h.01M15 10h.01M9 15c.8.7 1.9 1 3 1s2.2-.3 3-1" /></svg>
                                    </button>
                                    <button onClick={() => replyFileRef.current?.click()} disabled={uploadingReplyImg} aria-label="Attach image" title="Attach image" className="w-11 h-11 shrink-0 rounded-2xl bg-stone-100 text-stone-500 flex items-center justify-center hover:bg-stone-200 transition-colors disabled:opacity-40">
                                        {uploadingReplyImg
                                            ? <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-20" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" /><path className="opacity-90" d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
                                            : <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M4 6h16v12H4V6z" /></svg>}
                                    </button>
                                    <textarea value={replyText} onChange={e => onReplyChange(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendReply(); } }} rows={1} placeholder="Type your reply…" className="flex-1 resize-none max-h-28 bg-stone-100 rounded-2xl px-4 py-2.5 text-sm font-medium text-stone-800 placeholder:text-stone-400 focus:ring-2 focus:ring-emerald-200 outline-none" />
                                    <button onClick={sendReply} disabled={!replyText.trim() || sendingReply} aria-label="Send reply" className="w-11 h-11 shrink-0 rounded-2xl bg-emerald-500 text-white flex items-center justify-center hover:bg-emerald-600 transition-colors disabled:opacity-40 disabled:cursor-not-allowed">
                                        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M13 6l6 6-6 6" /></svg>
                                    </button>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
            );
        })()}

        {/* STAFF GUIDE — internal how-tos for the team (read-only reader; admins author via Marketing → Help Center → Team) */}
        {activeTab === 'guide' && (
            <div className="h-full flex flex-col animate-in fade-in slide-in-from-bottom-4">
                <HelpCenter audience="staff" />
            </div>
        )}

        {activeTab === 'marketing' && (
            <div className="h-full flex flex-col animate-in fade-in slide-in-from-bottom-4">
                <div className="flex flex-col sm:flex-row sm:justify-end sm:items-center gap-4 mb-8">
                    <div className="flex p-1 bg-stone-100 rounded-2xl max-w-full overflow-x-auto">
                        {([
                            { id: 'coupons', label: 'Promo Codes', icon: <path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v10a2 2 0 002 2h2m0-14h6a2 2 0 012 2v10a2 2 0 01-2 2H9m0-14v14m0-9h.01M9 13h.01" /> },
                            { id: 'announcements', label: 'Announcements', icon: <path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" /> },
                            { id: 'campaigns', label: 'Notifications', icon: <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" /> },
                            { id: 'email', label: 'Email Blast', icon: <path strokeLinecap="round" strokeLinejoin="round" d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" /> },
                            { id: 'help', label: 'Help Center', icon: <path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /> },
                            { id: 'rewards', label: 'Rewards', icon: <path strokeLinecap="round" strokeLinejoin="round" d="M11.48 3.5a.562.562 0 011.04 0l2.06 4.18 4.61.67c.5.07.7.69.34 1.04l-3.34 3.25.79 4.59c.09.5-.44.88-.88.64L12 15.9l-4.12 2.16c-.45.24-.97-.14-.88-.64l.79-4.59-3.34-3.25c-.36-.35-.16-.97.34-1.04l4.61-.67L11.48 3.5z" /> },
                        ] as const).map(v => (
                            <button
                                key={v.id}
                                onClick={() => setMarketingView(v.id)}
                                className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest whitespace-nowrap transition-all ${marketingView === v.id ? 'bg-brand-red text-white shadow-sm' : 'text-stone-400 hover:text-stone-600'}`}
                            >
                                <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24">{v.icon}</svg>{v.label}
                            </button>
                        ))}
                    </div>
                </div>

                {/* REWARDS CATALOG */}
                {marketingView === 'rewards' && <RewardsCatalogEditor />}

                {/* COUPONS */}
                {marketingView === 'coupons' && (
                    <div className="space-y-4">
                        <div className="flex justify-end">
                            <button onClick={() => setEditingCoupon(blankCoupon())} className="px-5 py-3 bg-brand-red text-white rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-red-600 shadow-lg shadow-red-500/20 transition-colors flex items-center gap-2">
                                <span className="text-base leading-none">+</span> New Promo Code
                            </button>
                        </div>
                        {coupons.length === 0 ? (
                            <div className="bg-white rounded-[2rem] p-12 text-center shadow-sm border border-stone-100">
                                <div className="text-4xl mb-3">🎟️</div>
                                <p className="font-black text-stone-600 font-display">No promo codes yet</p>
                                <p className="text-sm text-stone-400 font-medium mt-1">Create a code like <b>JULY4</b> for a 4th of July sale.</p>
                            </div>
                        ) : (
                            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                                {coupons.map(c => {
                                    const expired = c.expiresAt && new Date() > new Date(c.expiresAt);
                                    return (
                                    <div key={c.id} className={`bg-white rounded-3xl p-5 shadow-sm border ${c.active && !expired ? 'border-stone-100' : 'border-stone-100 opacity-60'}`}>
                                        <div className="flex items-start justify-between gap-2 mb-3">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-mono font-black text-lg text-stone-800 tracking-wide truncate">{c.code}</span>
                                                    <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide ${c.active && !expired ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-100 text-stone-400'}`}>{expired ? 'Expired' : c.active ? 'Active' : 'Off'}</span>
                                                </div>
                                                {c.description && <p className="text-xs text-stone-400 font-medium truncate mt-0.5">{c.description}</p>}
                                            </div>
                                            <div className="text-right shrink-0">
                                                <div className="text-2xl font-black text-brand-red font-display leading-none">{c.discountType === 'percent' ? `${c.value}%` : `$${c.value}`}</div>
                                                <div className="text-[9px] font-black text-stone-400 uppercase tracking-wide">off</div>
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap gap-1.5 mb-4 text-[10px] font-bold">
                                            <span className="bg-stone-100 text-stone-500 px-2 py-0.5 rounded-full uppercase tracking-wide">{c.audience}</span>
                                            {!!c.minSubtotal && <span className="bg-stone-100 text-stone-500 px-2 py-0.5 rounded-full">min ${c.minSubtotal}</span>}
                                            {!!c.usageLimit && <span className="bg-stone-100 text-stone-500 px-2 py-0.5 rounded-full">{c.usedCount || 0}/{c.usageLimit} used</span>}
                                            {!c.usageLimit && (c.usedCount || 0) > 0 && <span className="bg-stone-100 text-stone-500 px-2 py-0.5 rounded-full">{c.usedCount} used</span>}
                                            {c.expiresAt && <span className="bg-stone-100 text-stone-500 px-2 py-0.5 rounded-full">ends {new Date(c.expiresAt).toLocaleDateString()}</span>}
                                        </div>
                                        <div className="flex gap-2">
                                            <button onClick={() => setEditingCoupon({ ...c })} className="flex-1 py-2 bg-stone-50 hover:bg-stone-100 text-stone-600 rounded-xl font-black uppercase text-[10px] tracking-widest transition-colors">Edit</button>
                                            <button onClick={() => { if (confirm(`Delete promo code ${c.code}?`)) onDeleteCoupon?.(c.id); }} className="px-3 py-2 bg-stone-50 hover:bg-rose-50 text-stone-400 hover:text-brand-red rounded-xl transition-colors" title="Delete">
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                            </button>
                                        </div>
                                    </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* ANNOUNCEMENTS */}
                {marketingView === 'announcements' && (
                    <div className="space-y-4">
                        <div className="flex justify-end">
                            <button onClick={() => setEditingAnnouncement(blankAnnouncement())} className="px-5 py-3 bg-brand-red text-white rounded-2xl font-black uppercase text-xs tracking-widest hover:bg-red-600 shadow-lg shadow-red-500/20 transition-colors flex items-center gap-2">
                                <span className="text-base leading-none">+</span> New Announcement
                            </button>
                        </div>
                        {announcements.length === 0 ? (
                            <div className="bg-white rounded-[2rem] p-12 text-center shadow-sm border border-stone-100">
                                <div className="text-4xl mb-3">📣</div>
                                <p className="font-black text-stone-600 font-display">No announcements yet</p>
                                <p className="text-sm text-stone-400 font-medium mt-1">Post a banner or popup to promote a sale or share news.</p>
                            </div>
                        ) : (
                            <div className="grid sm:grid-cols-2 gap-4">
                                {announcements.map(a => {
                                    const styleColor = a.style === 'sale' ? 'bg-brand-red' : a.style === 'info' ? 'bg-brand-green' : 'bg-amber-400';
                                    return (
                                    <div key={a.id} className={`bg-white rounded-3xl p-5 shadow-sm border border-stone-100 ${a.active ? '' : 'opacity-60'}`}>
                                        <div className="flex items-start justify-between gap-2 mb-2">
                                            <div className="flex items-center gap-2 flex-wrap">
                                                <span className={`w-2.5 h-2.5 rounded-full ${styleColor}`}></span>
                                                <span className="text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide bg-stone-100 text-stone-500">{a.display}</span>
                                                <span className="text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide bg-stone-100 text-stone-500">{a.audience}</span>
                                                {(a.schoolIds?.length || 0) > 0 && (
                                                    <span className="text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide bg-indigo-100 text-indigo-600">{a.schoolIds!.length} school{a.schoolIds!.length > 1 ? 's' : ''}</span>
                                                )}
                                                <span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-wide ${a.active ? 'bg-emerald-100 text-emerald-700' : 'bg-stone-100 text-stone-400'}`}>{a.active ? 'Live' : 'Off'}</span>
                                            </div>
                                        </div>
                                        {a.title && <p className="font-black text-stone-800 text-sm leading-tight">{a.title}</p>}
                                        <p className="text-xs text-stone-500 font-medium leading-snug mt-0.5">{a.message}</p>
                                        {a.ctaLabel && <p className="text-[10px] text-stone-400 font-bold mt-2">Button: {a.ctaLabel} → {a.ctaUrl}</p>}
                                        <div className="flex gap-2 mt-4">
                                            <button onClick={() => setEditingAnnouncement({ ...a })} className="flex-1 py-2 bg-stone-50 hover:bg-stone-100 text-stone-600 rounded-xl font-black uppercase text-[10px] tracking-widest transition-colors">Edit</button>
                                            <button onClick={() => { if (confirm('Delete this announcement?')) onDeleteAnnouncement?.(a.id); }} className="px-3 py-2 bg-stone-50 hover:bg-rose-50 text-stone-400 hover:text-brand-red rounded-xl transition-colors" title="Delete">
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                            </button>
                                        </div>
                                    </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                )}

                {/* NOTIFICATION CAMPAIGNS — blast a promo to the bell + push */}
                {marketingView === 'campaigns' && (
                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_20rem_20rem] gap-5 items-start max-w-6xl animate-in fade-in">
                        <div className="min-w-0 bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm space-y-4">
                            <div>
                                <h3 className="font-black text-stone-800 text-lg font-display">Send a notification</h3>
                                <p className="text-sm text-stone-500 font-medium mt-0.5">Blast a promo or announcement straight to customers' notification bell and their phone (web push). Great for "🎉 10% off for July 4th."</p>
                            </div>

                            <div className="flex gap-3">
                                <div className="w-20">
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Emoji</label>
                                    <input value={campaign.icon} onChange={e => setCampaign(c => ({ ...c, icon: e.target.value.slice(0, 4) }))} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-3 text-center text-xl outline-none focus:ring-2 focus:ring-brand-green" />
                                </div>
                                <div className="flex-1">
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Title</label>
                                    <input value={campaign.title} onChange={e => setCampaign(c => ({ ...c, title: e.target.value }))} placeholder="July 4th Sale" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
                                </div>
                            </div>

                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Message</label>
                                <textarea value={campaign.message} onChange={e => setCampaign(c => ({ ...c, message: e.target.value }))} placeholder="Get 10% off lunches all week with code JULY4 🎆" rows={3} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-medium text-stone-800 outline-none focus:ring-2 focus:ring-brand-green resize-none" />
                            </div>

                            <div className="grid sm:grid-cols-2 gap-3">
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Audience</label>
                                    <select value={campaign.audience} onChange={e => setCampaign(c => ({ ...c, audience: e.target.value as MarketingAudience }))} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                                        <option value="all">Everyone</option>
                                        <option value="parent">Parents only</option>
                                        <option value="school">Schools only</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">When tapped</label>
                                    <select value={campaign.link} onChange={e => setCampaign(c => ({ ...c, link: e.target.value }))} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                                        <option value="">No link</option>
                                        <option value="planner">Open ordering page</option>
                                        <option value="membership">Open membership page</option>
                                    </select>
                                </div>
                            </div>

                            {/* Per-school targeting (leave empty = all schools) */}
                            {campaign.audience !== 'school' && schools.length > 0 && (
                                <div>
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Schools <span className="normal-case tracking-normal text-stone-300">· empty = all</span></label>
                                        {campaign.schoolIds.length > 0 && (
                                            <button onClick={() => setCampaign(c => ({ ...c, schoolIds: [] }))} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red">Clear ({campaign.schoolIds.length})</button>
                                        )}
                                    </div>
                                    <div className="max-h-36 overflow-y-auto border border-stone-200 rounded-xl p-1.5 bg-stone-50 grid sm:grid-cols-2 gap-1">
                                        {schools.map(s => {
                                            const on = campaign.schoolIds.includes(s.id);
                                            return (
                                                <button
                                                    key={s.id}
                                                    onClick={() => setCampaign(c => ({ ...c, schoolIds: on ? c.schoolIds.filter(id => id !== s.id) : [...c.schoolIds, s.id] }))}
                                                    className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-bold transition-colors ${on ? 'bg-brand-green text-white' : 'bg-white text-stone-600 hover:bg-stone-100'}`}
                                                >
                                                    <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] shrink-0 ${on ? 'bg-white text-brand-green border-white' : 'border-stone-300'}`}>{on ? '✓' : ''}</span>
                                                    <span className="truncate">{s.name}</span>
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            <label className="flex items-center gap-2.5 cursor-pointer">
                                <input type="checkbox" checked={campaignAlsoBanner} onChange={e => setCampaignAlsoBanner(e.target.checked)} className="w-4 h-4 rounded accent-brand-green" />
                                <span className="text-sm font-bold text-stone-600">Also post it as a banner in the app</span>
                            </label>

                            {/* When to send — leave blank to send now, or pick a date/time to schedule */}
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">When to send <span className="normal-case tracking-normal text-stone-300">· leave blank to send now</span></label>
                                <div className="flex items-center gap-2">
                                    <input type="datetime-local" value={campaignSendAt} onChange={e => setCampaignSendAt(e.target.value)} className={`flex-1 bg-stone-50 border rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green ${campaignSendAt ? 'border-brand-green' : 'border-stone-200'}`} />
                                    {campaignSendAt && <button type="button" onClick={() => setCampaignSendAt('')} title="Clear (send now instead)" className="px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red border border-stone-200 hover:border-rose-200 transition-colors">Clear</button>}
                                </div>
                                {campaignSendAt && <p className="text-[11px] font-bold text-brand-green mt-1.5">⏰ Will send {new Date(campaignSendAt).toLocaleString()}</p>}
                            </div>

                            {/* Live preview */}
                            <div className="bg-stone-50 rounded-2xl p-3 border border-stone-100">
                                <p className="text-[9px] font-black text-stone-400 uppercase tracking-widest mb-2">Preview</p>
                                <div className="bg-white rounded-xl p-3 flex gap-3 shadow-sm">
                                    <span className="text-xl">{campaign.icon || '📣'}</span>
                                    <div className="min-w-0">
                                        <p className="text-sm font-black text-stone-800 leading-tight">{campaign.title || 'CaterTots'}</p>
                                        <p className="text-xs text-stone-500 font-medium leading-snug mt-0.5">{campaign.message || 'Your message will appear here…'}</p>
                                    </div>
                                </div>
                            </div>

                            {campaignMsg && <p className={`text-sm font-bold ${campaignMsg.startsWith('✓') ? 'text-emerald-600' : 'text-brand-red'}`}>{campaignMsg}</p>}

                            <button onClick={sendCampaign} disabled={campaignBusy || !campaign.message.trim()} className={`w-full py-3.5 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${campaignSendAt ? 'bg-stone-900 hover:bg-black shadow-stone-900/20' : 'bg-brand-red hover:bg-red-600 shadow-red-500/20'}`}>
                                {campaignBusy ? (campaignSendAt ? 'Scheduling…' : 'Sending…') : (campaignSendAt ? '⏰ Schedule notification' : 'Send notification')}
                            </button>
                            <p className="text-[11px] text-stone-400 font-medium text-center">Sends a real notification + push to the selected audience. Customers only get a push if they've enabled notifications.</p>
                        </div>

                        {/* SCHEDULED — upcoming notifications waiting to send; edit or delete each */}
                        <div className="min-w-0 bg-white rounded-[2rem] border border-stone-100 p-5 shadow-sm lg:sticky lg:top-6">
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="font-black text-stone-800 font-display">⏰ Scheduled</h3>
                                <span className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{scheduledCampaigns.length}</span>
                            </div>
                            {scheduledCampaigns.length === 0 ? (
                                <p className="text-sm text-stone-400 font-medium py-8 text-center">No scheduled notifications. Pick a date &amp; time above and hit Schedule.</p>
                            ) : (
                                <div className="space-y-2.5 max-h-[32rem] overflow-y-auto -mr-1 pr-1">
                                    {scheduledCampaigns.map(sc => (
                                        <div key={sc.id} className="bg-stone-50 rounded-2xl p-3 border border-stone-100">
                                            <div className="flex gap-2.5">
                                                <span className="text-lg leading-none mt-0.5">{sc.icon || '📣'}</span>
                                                <div className="min-w-0 flex-1">
                                                    {sc.title && <p className="text-sm font-black text-stone-800 leading-tight break-words">{sc.title}</p>}
                                                    <p className="text-xs text-stone-500 font-medium leading-snug mt-0.5 break-words line-clamp-2">{sc.message}</p>
                                                </div>
                                            </div>
                                            <p className="text-[10px] font-bold text-brand-green mt-2">⏰ {new Date(sc.sendAt).toLocaleString()}</p>
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-[10px] font-bold text-stone-400 uppercase tracking-wide">
                                                <span>{sc.audience === 'parent' ? 'Parents' : sc.audience === 'school' ? 'Schools' : 'Everyone'}</span>
                                                {(sc.schoolIds && sc.schoolIds.length > 0) && (<><span>·</span><span>{sc.schoolIds.length} {sc.schoolIds.length === 1 ? 'school' : 'schools'}</span></>)}
                                                {sc.alsoBanner && (<><span>·</span><span className="text-orange-500">Banner</span></>)}
                                                {sc.createdByName && (<><span>·</span><span className="truncate normal-case">by {sc.createdByName}</span></>)}
                                            </div>
                                            <div className="flex gap-2 mt-2.5">
                                                <button onClick={() => editScheduled(sc)} className="flex-1 py-2 bg-white hover:bg-stone-100 border border-stone-200 text-stone-600 rounded-xl font-black uppercase text-[10px] tracking-widest transition-colors">✎ Edit</button>
                                                <button onClick={() => cancelScheduled(sc.id)} className="px-3 py-2 bg-white hover:bg-rose-50 border border-stone-200 hover:border-rose-200 text-stone-400 hover:text-brand-red rounded-xl transition-colors" title="Delete">
                                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>

                        {/* HISTORY — what's been sent, so the owner can keep tabs on staff blasts */}
                        <div className="min-w-0 bg-white rounded-[2rem] border border-stone-100 p-5 shadow-sm lg:sticky lg:top-6">
                            <div className="flex items-center justify-between mb-3">
                                <h3 className="font-black text-stone-800 font-display">Sent history</h3>
                                <span className="text-[10px] font-black text-stone-400 uppercase tracking-widest">{campaignLog.length}</span>
                            </div>
                            {campaignLog.length === 0 ? (
                                <p className="text-sm text-stone-400 font-medium py-8 text-center">No notifications sent yet. Your blasts will show up here.</p>
                            ) : (
                                <div className="space-y-2.5 max-h-[32rem] overflow-y-auto -mr-1 pr-1">
                                    {campaignLog.map(log => {
                                        const when = new Date(log.sentAt);
                                        const audLabel = log.audience === 'parent' ? 'Parents' : log.audience === 'school' ? 'Schools' : 'Everyone';
                                        return (
                                            <div key={log.id} className="bg-stone-50 rounded-2xl p-3 border border-stone-100">
                                                <div className="flex gap-2.5">
                                                    <span className="text-lg leading-none mt-0.5">{log.icon || '📣'}</span>
                                                    <div className="min-w-0 flex-1">
                                                        {log.title && <p className="text-sm font-black text-stone-800 leading-tight break-words">{log.title}</p>}
                                                        <p className="text-xs text-stone-500 font-medium leading-snug mt-0.5 break-words">{log.message}</p>
                                                    </div>
                                                </div>
                                                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-2 text-[10px] font-bold text-stone-400 uppercase tracking-wide">
                                                    <span className="text-emerald-600">{log.sent ?? 0} sent</span>
                                                    <span>·</span>
                                                    <span>{audLabel}</span>
                                                    {(log.schoolIds && log.schoolIds.length > 0) && (<><span>·</span><span>{log.schoolIds.length} {log.schoolIds.length === 1 ? 'school' : 'schools'}</span></>)}
                                                    {log.alsoBanner && (<><span>·</span><span className="text-orange-500">Banner</span></>)}
                                                </div>
                                                <div className="flex flex-wrap items-center gap-x-1.5 mt-1 text-[10px] font-medium text-stone-400">
                                                    <span>{when.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}, {when.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}</span>
                                                    {log.sentByName && (<><span>·</span><span className="truncate">by {log.sentByName}</span></>)}
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    </div>
                )}

                {/* EMAIL BLAST — real email to a customer audience (announcements/operational) */}
                {marketingView === 'email' && (
                    <div className="max-w-7xl space-y-5 animate-in fade-in">
                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_22rem] gap-5 items-start">
                        {/* order-* keeps the compose+Send card on the LEFT at lg, but stacks it
                            BELOW the audience/recipient column on mobile so Send stays last. */}
                        <div className="order-2 lg:order-1 min-w-0 bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm space-y-4">
                            <div className="flex items-center justify-between gap-3 flex-wrap">
                                <h3 className="font-black text-stone-800 text-lg font-display">Send an email</h3>
                                <div className="flex items-center gap-2">
                                    <button type="button" onClick={() => setShowAutomatedModal(true)} title="Daily lunch & weekly summary emails — copy and schedule" className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors">📧 Automated</button>
                                    {currentUser?.role === Role.SUPER_ADMIN && (
                                        <button type="button" onClick={() => setShowBrandingModal(true)} title="Logo, colors & footer for every email" className="shrink-0 flex items-center gap-1.5 px-3 py-2 rounded-xl text-[11px] font-black uppercase tracking-wide bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors">🎨 Branding</button>
                                    )}
                                </div>
                            </div>

                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Subject</label>
                                <input value={emailBlast.subject} onChange={e => setEmailBlast(b => ({ ...b, subject: e.target.value }))} placeholder="No school lunch this Friday" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
                            </div>

                            {/* To / Cc — type recipients directly (for staff who'd rather not use the
                                audience list), or they fill in from the ✉ icons on Customers / Leads. */}
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">To <span className="normal-case tracking-normal text-stone-300">· type an email, or use the ✉ icons on Customers / Leads</span></label>
                                    {!showCc && <button type="button" onClick={() => setShowCc(true)} className="text-[10px] font-black uppercase tracking-wide text-brand-green hover:text-brand-greenDark">+ Cc</button>}
                                </div>
                                <div className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-2.5 flex flex-wrap items-center gap-1.5 focus-within:ring-2 focus-within:ring-brand-green">
                                    {manualTo.map(r => (
                                        <span key={r.email} title={r.email} className="inline-flex items-center gap-1 bg-white border border-stone-200 rounded-lg pl-2 pr-1 py-1 text-[12px] font-bold text-stone-700 max-w-full">
                                            <span className="truncate">{r.name || r.email}</span>
                                            <button type="button" onClick={() => removeRecipient('to', r.email)} aria-label={`Remove ${r.email}`} className="text-stone-300 hover:text-brand-red px-0.5 leading-none text-base">×</button>
                                        </span>
                                    ))}
                                    <input value={toInput} onChange={e => setToInput(e.target.value)}
                                        onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (addRecipient('to', toInput)) setToInput(''); } else if (e.key === 'Backspace' && !toInput && manualTo.length) { removeRecipient('to', manualTo[manualTo.length - 1].email); } }}
                                        onBlur={() => { if (toInput.trim() && addRecipient('to', toInput)) setToInput(''); }}
                                        placeholder={manualTo.length ? 'Add another…' : 'name@example.com'} className="flex-1 min-w-[140px] bg-transparent py-1 px-1 text-sm font-bold text-stone-800 outline-none" />
                                </div>
                                {toInput && !parseRecipient(toInput) && <p className="text-[11px] font-bold text-brand-red mt-1">Enter a valid email like name@example.com</p>}
                                {showCc && (
                                    <div className="mt-2">
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Cc <span className="normal-case tracking-normal text-stone-300">· they get one shared copy</span></label>
                                            <button type="button" onClick={() => { setShowCc(false); setManualCc([]); setCcInput(''); }} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red">Remove Cc</button>
                                        </div>
                                        <div className="w-full bg-stone-50 border border-stone-200 rounded-xl py-2 px-2.5 flex flex-wrap items-center gap-1.5 focus-within:ring-2 focus-within:ring-brand-green">
                                            {manualCc.map(r => (
                                                <span key={r.email} title={r.email} className="inline-flex items-center gap-1 bg-white border border-stone-200 rounded-lg pl-2 pr-1 py-1 text-[12px] font-bold text-stone-700 max-w-full">
                                                    <span className="truncate">{r.name || r.email}</span>
                                                    <button type="button" onClick={() => removeRecipient('cc', r.email)} aria-label={`Remove ${r.email}`} className="text-stone-300 hover:text-brand-red px-0.5 leading-none text-base">×</button>
                                                </span>
                                            ))}
                                            <input value={ccInput} onChange={e => setCcInput(e.target.value)}
                                                onKeyDown={e => { if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); if (addRecipient('cc', ccInput)) setCcInput(''); } else if (e.key === 'Backspace' && !ccInput && manualCc.length) { removeRecipient('cc', manualCc[manualCc.length - 1].email); } }}
                                                onBlur={() => { if (ccInput.trim() && addRecipient('cc', ccInput)) setCcInput(''); }}
                                                placeholder="cc@example.com" className="flex-1 min-w-[140px] bg-transparent py-1 px-1 text-sm font-bold text-stone-800 outline-none" />
                                        </div>
                                        {ccInput && !parseRecipient(ccInput) && <p className="text-[11px] font-bold text-brand-red mt-1">Enter a valid email like name@example.com</p>}
                                    </div>
                                )}
                                {hasManualRecipients && <p className="text-[11px] font-medium text-stone-400 mt-1.5">Sending to the people above — the audience list on the right is ignored. Clear To/Cc to email a whole audience instead.</p>}
                            </div>

                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Message <span className="normal-case tracking-normal text-stone-300">· format it, add a button, or insert {'{firstName}'}</span></label>
                                <Suspense fallback={<div className="border border-stone-200 rounded-xl bg-stone-50 min-h-[200px] flex items-center justify-center text-sm font-bold text-stone-400">Loading editor…</div>}>
                                    <RichTextEditor key={emailComposerKey} value={emailBlast.body} onChange={html => setEmailBlast(b => ({ ...b, body: html }))} placeholder="Hi {firstName}, a quick heads-up about lunch this week…" aiRun={aiRun} onAiSubject={(s) => setEmailBlast(b => ({ ...b, subject: s }))} onTemplates={() => setShowEmailTemplates(true)} />
                                </Suspense>
                            </div>

                            <label className="flex items-center gap-2.5 cursor-pointer">
                                <input type="checkbox" checked={emailBlastCopyMe} onChange={e => setEmailBlastCopyMe(e.target.checked)} className="w-4 h-4 rounded accent-brand-green" />
                                <span className="text-sm font-bold text-stone-600">Email a copy to me</span>
                            </label>

                            {/* My signature — appended to the bottom of emails YOU send. */}
                            <div className="rounded-2xl border border-stone-100 bg-stone-50 p-3.5">
                                <label className="flex items-center justify-between gap-3 cursor-pointer">
                                    <span className="min-w-0">
                                        <span className="text-sm font-black text-stone-700">Add my signature</span>
                                        <span className="block text-[12px] font-medium text-stone-500 mt-0.5">Appends your saved signature to the bottom of this email.</span>
                                    </span>
                                    <button type="button" onClick={() => setEmailSigEnabled(v => !v)} aria-label="Add my signature" className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${emailSigEnabled ? 'bg-brand-green' : 'bg-stone-300'}`}>
                                        <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${emailSigEnabled ? 'translate-x-5' : ''}`} />
                                    </button>
                                </label>
                                <button type="button" onClick={() => setShowSigEditor(s => !s)} className="mt-2 text-[11px] font-black uppercase tracking-wide text-brand-green hover:text-brand-greenDark">{showSigEditor ? 'Close editor' : (emailSignature.trim() ? 'Edit signature' : 'Set up signature')}</button>
                                {showSigEditor && (
                                    <div className="mt-2.5 space-y-2">
                                        <div className="inline-flex bg-stone-100 rounded-lg p-0.5 text-[10px] font-black uppercase tracking-wide">
                                            <button type="button" onClick={() => { setSigHtmlMode(false); setSigKey(k => k + 1); }} className={`px-2.5 py-1 rounded-md transition-colors ${!sigHtmlMode ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>Editor</button>
                                            <button type="button" onClick={() => setSigHtmlMode(true)} className={`px-2.5 py-1 rounded-md transition-colors ${sigHtmlMode ? 'bg-white shadow-sm text-stone-800' : 'text-stone-400 hover:text-stone-600'}`}>HTML</button>
                                        </div>
                                        {sigHtmlMode ? (
                                            <>
                                                <div className="flex items-center gap-2">
                                                    <button type="button" onClick={() => sigFileRef.current?.click()} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-black uppercase tracking-wide bg-stone-100 text-stone-600 hover:bg-stone-200 transition-colors">
                                                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth={2.2} viewBox="0 0 24 24" aria-hidden="true"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16v2a2 2 0 002 2h12a2 2 0 002-2v-2M12 4v12m0-12L8 8m4-4l4 4" /></svg>
                                                        Upload .html
                                                    </button>
                                                    <span className="text-[11px] font-medium text-stone-400">or paste below</span>
                                                </div>
                                                <input ref={sigFileRef} type="file" accept=".html,.htm,text/html" className="hidden" onChange={e => { onSigFile(e.target.files?.[0]); e.target.value = ''; }} />
                                                <textarea value={emailSignature} onChange={e => setEmailSignature(e.target.value)} onPaste={onSigPaste} rows={6} placeholder="Paste your signature HTML here — or copy your signature from Gmail/Outlook and paste it; the formatting is kept." className="w-full bg-white border border-stone-200 rounded-xl py-2.5 px-3 font-mono text-[12px] text-stone-700 resize-y outline-none focus:ring-2 focus:ring-brand-green leading-snug" />
                                                {/* Faithful preview — renders the raw HTML exactly as it'll appear in emails. */}
                                                {emailSignature.trim() && (
                                                    <div>
                                                        <p className="text-[10px] font-black uppercase tracking-widest text-stone-400 mb-1">Preview</p>
                                                        <div className="bg-white border border-stone-200 rounded-xl p-3 overflow-x-auto" dangerouslySetInnerHTML={{ __html: emailSignature }} />
                                                    </div>
                                                )}
                                                <p className="text-[11px] font-medium text-stone-400">Upload an exported .html signature, or paste a copied one to keep its exact formatting. (The Editor tab is for simple typed signatures — it flattens pasted designs, so keep complex ones here in HTML.)</p>
                                            </>
                                        ) : (
                                            <>
                                            <Suspense fallback={<div className="border border-stone-200 rounded-xl bg-white min-h-[140px] flex items-center justify-center text-sm font-bold text-stone-400">Loading…</div>}>
                                                <RichTextEditor key={`sig-${sigKey}`} value={emailSignature} onChange={setEmailSignature} placeholder={"Jane Doe\nKitchen Manager · CaterTots\njane@catertots.com"} />
                                            </Suspense>
                                            <p className="text-[11px] font-medium text-stone-400">Typing a simple signature here is fine. Pasting a designed signature (logo, social icons, columns)? Use the <b className="font-black text-stone-500">HTML</b> tab so the layout is kept.</p>
                                            </>
                                        )}
                                        <div className="flex items-center gap-2">
                                            <button onClick={saveSignature} disabled={sigBusy} className="px-4 py-2 bg-stone-900 text-white rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-black transition-colors disabled:opacity-40">{sigBusy ? 'Saving…' : 'Save signature'}</button>
                                            {sigMsg && <span className={`text-[11px] font-bold ${sigMsg.startsWith('✓') ? 'text-emerald-600' : 'text-brand-red'}`}>{sigMsg}</span>}
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* When to send — blank = send now */}
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">When to send <span className="normal-case tracking-normal text-stone-300">· leave blank to send now</span></label>
                                <div className="flex items-center gap-2">
                                    <input type="datetime-local" value={emailBlastSendAt} onChange={e => setEmailBlastSendAt(e.target.value)} className={`flex-1 bg-stone-50 border rounded-xl py-2.5 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green ${emailBlastSendAt ? 'border-brand-green' : 'border-stone-200'}`} />
                                    {emailBlastSendAt && <button type="button" onClick={() => setEmailBlastSendAt('')} title="Clear (send now instead)" className="px-3 py-2.5 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red border border-stone-200 hover:border-rose-200 transition-colors">Clear</button>}
                                </div>
                                {emailBlastSendAt && <p className="text-[11px] font-bold text-brand-green mt-1.5">⏰ Will send {new Date(emailBlastSendAt).toLocaleString()}</p>}
                            </div>

                            {emailBlastMsg && <p className={`text-sm font-bold ${emailBlastMsg.startsWith('✓') || emailBlastMsg.startsWith('⏰') ? 'text-emerald-600' : 'text-brand-red'}`}>{emailBlastMsg}</p>}

                            <div className="flex gap-2">
                                <button onClick={() => sendEmailBlast(true)} disabled={!!emailBlastBusy} className="px-4 py-3.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-2xl font-black uppercase text-xs tracking-widest transition-colors disabled:opacity-40">
                                    {emailBlastBusy === 'test' ? 'Sending…' : 'Send test to me'}
                                </button>
                                <button onClick={() => sendEmailBlast(false)} disabled={!!emailBlastBusy || !emailBlast.subject.trim() || !emailBlast.body.trim()} className={`flex-1 py-3.5 text-white rounded-2xl font-black uppercase text-xs tracking-widest shadow-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${emailBlastSendAt ? 'bg-stone-900 hover:bg-black shadow-stone-900/20' : 'bg-brand-red hover:bg-red-600 shadow-red-500/20'}`}>
                                    {emailBlastBusy === 'send' ? (emailBlastSendAt ? 'Scheduling…' : 'Sending…') : emailBlastSendAt ? `⏰ Schedule for ${emailBlastRecipients}` : `Send to ${emailBlastRecipients} recipient${emailBlastRecipients === 1 ? '' : 's'}`}
                                </button>
                            </div>
                        </div>

                        {/* Side rail — recipient count + audience targeting. On mobile this
                            column sits ABOVE the compose card so the Send button stays last. */}
                        <div className="order-1 lg:order-2 min-w-0 space-y-4">
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-5 shadow-sm text-center">
                                <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Will reach</p>
                                <p className="text-4xl font-black font-display text-stone-800 mt-1">{emailBlastRecipients}</p>
                                <p className="text-[11px] font-bold text-stone-400 mt-0.5">recipient{emailBlastRecipients === 1 ? '' : 's'}{emailPickPeople ? ' selected' : ''}</p>
                            </div>

                            {/* Manual To/Cc set above — those are the recipients; audience is bypassed. */}
                            {hasManualRecipients && (
                                <div className="bg-white rounded-[2rem] border border-brand-green/30 p-5 shadow-sm">
                                    <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5">Emailing your To list</p>
                                    <p className="text-sm font-bold text-stone-600">{manualTo.length} recipient{manualTo.length === 1 ? '' : 's'}{manualCc.length ? ` · ${manualCc.length} cc` : ''}, set above the message.</p>
                                    <button onClick={() => { setManualTo([]); setManualCc([]); setToInput(''); setCcInput(''); setShowCc(false); }} className="mt-3 text-[11px] font-black uppercase tracking-wide text-brand-green hover:text-brand-greenDark">← Email an audience instead</button>
                                </div>
                            )}

                            {/* Who gets it — audience, school targeting & specific people */}
                            {!hasManualRecipients && (
                            <div className="bg-white rounded-[2rem] border border-stone-100 p-5 shadow-sm space-y-4">
                                <h4 className="text-sm font-black text-stone-700 font-display">Who gets it</h4>

                                <div>
                                    <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest mb-1.5 block">Audience</label>
                                    <select value={emailBlast.audience} onChange={e => setEmailBlast(b => ({ ...b, audience: e.target.value as MarketingAudience }))} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green">
                                        <option value="all">Everyone (parents &amp; schools)</option>
                                        <option value="parent">Parents only</option>
                                        <option value="school">Schools only</option>
                                        <option value="leads">Leads (waitlist &amp; enquiries)</option>
                                    </select>
                                </div>

                                {/* Per-school targeting (leave empty = all schools) */}
                                {emailBlast.audience !== 'school' && emailBlast.audience !== 'leads' && schools.length > 0 && (
                                    <div>
                                        <div className="flex items-center justify-between mb-1.5">
                                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Schools <span className="normal-case tracking-normal text-stone-300">· empty = all</span></label>
                                            {emailBlast.schoolIds.length > 0 && (
                                                <button onClick={() => setEmailBlast(b => ({ ...b, schoolIds: [] }))} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red">Clear ({emailBlast.schoolIds.length})</button>
                                            )}
                                        </div>
                                        <div className="max-h-36 overflow-y-auto border border-stone-200 rounded-xl p-1.5 bg-stone-50 grid gap-1">
                                            {schools.map(s => {
                                                const on = emailBlast.schoolIds.includes(s.id);
                                                return (
                                                    <button
                                                        key={s.id}
                                                        onClick={() => setEmailBlast(b => ({ ...b, schoolIds: on ? b.schoolIds.filter(id => id !== s.id) : [...b.schoolIds, s.id] }))}
                                                        className={`flex items-center gap-2 px-2.5 py-2 rounded-lg text-left text-xs font-bold transition-colors ${on ? 'bg-brand-green text-white' : 'bg-white text-stone-600 hover:bg-stone-100'}`}
                                                    >
                                                        <span className={`w-3.5 h-3.5 rounded border flex items-center justify-center text-[9px] shrink-0 ${on ? 'bg-white text-brand-green border-white' : 'border-stone-300'}`}>{on ? '✓' : ''}</span>
                                                        <span className="truncate">{s.name}</span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                {/* Choose specific people — narrow the audience (incl. leads) down to individuals */}
                                <div className="rounded-2xl border border-stone-100 bg-stone-50 p-3.5">
                                    <label className="flex items-center justify-between gap-3 cursor-pointer">
                                        <span className="min-w-0">
                                            <span className="text-sm font-black text-stone-700">Choose specific {emailBlast.audience === 'leads' ? 'leads' : 'people'}</span>
                                            <span className="block text-[12px] font-medium text-stone-500 mt-0.5">Off = email the whole {emailBlast.audience === 'school' ? 'school list' : emailBlast.audience === 'leads' ? 'leads list' : 'audience'} above. On = pick exactly who gets it.</span>
                                        </span>
                                        <button type="button" onClick={() => setEmailPickPeople(v => !v)} aria-label="Choose specific people" className={`relative w-11 h-6 rounded-full shrink-0 transition-colors ${emailPickPeople ? 'bg-brand-green' : 'bg-stone-300'}`}>
                                            <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${emailPickPeople ? 'translate-x-5' : ''}`} />
                                        </button>
                                    </label>
                                    {emailPickPeople && (
                                        <div className="mt-3">
                                            <div className="flex items-center gap-2 mb-2">
                                                <input value={emailPeopleSearch} onChange={e => setEmailPeopleSearch(e.target.value)} placeholder="Search by name or email…" className="flex-1 bg-white border border-stone-200 rounded-xl py-2 px-3 text-sm font-bold text-stone-800 outline-none focus:ring-2 focus:ring-brand-green" />
                                                <button type="button" onClick={() => setEmailDeselected(new Set())} className="text-[10px] font-black uppercase tracking-wide text-brand-green hover:text-brand-greenDark px-2">All</button>
                                                <button type="button" onClick={() => setEmailDeselected(new Set(emailBlastCandidates.map(u => u.id)))} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red px-2">None</button>
                                            </div>
                                            <div className="max-h-56 overflow-y-auto border border-stone-200 rounded-xl bg-white divide-y divide-stone-50">
                                                {emailBlastCandidates.length === 0 ? (
                                                    <p className="text-xs text-stone-400 font-medium text-center py-6">No people match this audience yet.</p>
                                                ) : emailBlastCandidates
                                                    .filter(u => { const q = emailPeopleSearch.trim().toLowerCase(); return !q || (u.name || '').toLowerCase().includes(q) || (u.email || '').toLowerCase().includes(q); })
                                                    .map(u => {
                                                        const on = !emailDeselected.has(u.id);
                                                        const sub = String(u.role) === 'SCHOOL_ADMIN' ? (u.schoolName || 'School') : (schools.find(s => (u.students || []).some((st: any) => String(st.schoolId) === s.id))?.name || u.email);
                                                        return (
                                                            <button key={u.id} type="button" onClick={() => setEmailDeselected(prev => { const n = new Set(prev); on ? n.add(u.id) : n.delete(u.id); return n; })} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-stone-50 transition-colors">
                                                                <span className={`w-4 h-4 rounded border flex items-center justify-center text-[9px] shrink-0 ${on ? 'bg-brand-green text-white border-brand-green' : 'border-stone-300'}`}>{on ? '✓' : ''}</span>
                                                                <span className="min-w-0 flex-1">
                                                                    <span className="block text-sm font-bold text-stone-800 truncate">{u.name || u.email}</span>
                                                                    <span className="block text-[11px] font-medium text-stone-400 truncate">{u.email}{sub && sub !== u.email ? ` · ${sub}` : ''}</span>
                                                                </span>
                                                            </button>
                                                        );
                                                    })}
                                            </div>
                                            <p className="text-[11px] font-bold text-stone-400 mt-1.5">{emailBlastRecipients} of {emailBlastCandidates.length} selected</p>
                                        </div>
                                    )}
                                </div>
                            </div>
                            )}
                        </div>
                    </div>
                    {/* Scheduled & recently-sent blasts — so the team doesn't double-send. */}
                    {(blastScheduled.length > 0 || blastRecent.length > 0) && (
                        <div className="bg-white rounded-[2rem] border border-stone-100 p-6 shadow-sm">
                            {blastScheduled.length > 0 && (
                                <div className="mb-5">
                                    <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-3 flex items-center gap-2">⏰ Scheduled <span className="text-stone-300">{blastScheduled.length}</span></h3>
                                    <div className="space-y-2">
                                        {blastScheduled.map(s => (
                                            <div key={s.id} className="flex items-center gap-3 bg-amber-50/60 border border-amber-100 rounded-2xl px-4 py-3">
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-black text-stone-800 truncate">{s.subject}</p>
                                                    <p className="text-[11px] font-bold text-stone-400">{s.sendAt ? new Date(s.sendAt).toLocaleString() : ''} · {audienceLabel(s.audience)}{s.schoolIds?.length ? ` · ${s.schoolIds.length} school${s.schoolIds.length === 1 ? '' : 's'}` : ''} · by {s.sentByName}</p>
                                                </div>
                                                <button onClick={() => cancelScheduledBlast(s.id)} className="shrink-0 px-3 py-1.5 rounded-lg text-[10px] font-black uppercase tracking-wide bg-white border border-stone-200 text-stone-400 hover:text-brand-red hover:border-rose-200 transition-colors">Cancel</button>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                            {blastRecent.length > 0 && (
                                <div>
                                    <h3 className="text-sm font-black text-stone-800 uppercase tracking-wide mb-3">Recently sent</h3>
                                    <div className="divide-y divide-stone-50">
                                        {blastRecent.map(s => (
                                            <div key={s.id} className="flex items-center gap-3 py-2.5">
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-sm font-bold text-stone-700 truncate">{s.subject}</p>
                                                    <p className="text-[11px] font-medium text-stone-400">{s.sentAt ? new Date(s.sentAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : ''} · {audienceLabel(s.audience)} · {s.sent}/{s.recipients} sent{s.failed ? ` · ${s.failed} failed` : ''} · by {s.sentByName}</p>
                                                </div>
                                                {s.scheduled && <span className="shrink-0 text-[9px] font-black uppercase tracking-wide text-amber-600 bg-amber-50 px-2 py-0.5 rounded-md">Scheduled</span>}
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            )}
                        </div>
                    )}
                    </div>
                )}

                {/* HELP CENTER — author the in-app tutorials parents read */}
                {marketingView === 'help' && (
                    <div className="max-w-3xl animate-in fade-in">
                        <HelpArticlesAdmin />
                    </div>
                )}
            </div>
        )}


        {/* Email templates manager (card-based CRUD; loads a template into the composer) */}
        {showEmailTemplates && (
            <Suspense fallback={<div className="fixed inset-0 z-[120] bg-stone-900/50 flex items-center justify-center text-white font-bold">Loading…</div>}>
                <EmailTemplatesModal
                    currentSubject={emailBlast.subject}
                    currentBody={emailBlast.body}
                    onApply={applyEmailContent}
                    onClose={() => setShowEmailTemplates(false)}
                />
            </Suspense>
        )}

        {/* Email branding — opened from the blast composer */}
        {showBrandingModal && (
            <div className="fixed inset-0 z-[110] flex items-start justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in overflow-y-auto" onClick={() => setShowBrandingModal(false)}>
                <div className="relative w-full max-w-4xl my-8 bg-stone-50 rounded-[2rem] shadow-2xl border border-stone-100 p-6 animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                    <button onClick={() => setShowBrandingModal(false)} className="absolute top-5 right-5 w-8 h-8 rounded-full bg-white hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors z-10">✕</button>
                    <EmailBrandingPanel />
                </div>
            </div>
        )}

        {/* Automated emails (copy + schedule) — opened from the blast composer */}
        {showAutomatedModal && (
            <div className="fixed inset-0 z-[110] flex items-start justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in overflow-y-auto" onClick={() => setShowAutomatedModal(false)}>
                <div className="relative w-full max-w-5xl my-8 bg-stone-50 rounded-[2rem] shadow-2xl border border-stone-100 p-6 animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                    <button onClick={() => setShowAutomatedModal(false)} className="absolute top-5 right-5 w-8 h-8 rounded-full bg-white hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors z-10">✕</button>
                    <AutomatedEmailsPanel />
                </div>
            </div>
        )}

        {/* Customer 360 drawer — orders, contracts, invoices in one place */}
        {customerDrawer && (() => {
            const u = customerDrawer;
            const isSchool = u.role === Role.SCHOOL_ADMIN;
            const myOrders = (isSchool ? (bulkOrders || []).filter(o => o.schoolId === u.id) : (orders || []).filter(o => o.userId === u.id))
                .slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).slice(0, 25);
            const invoices = isSchool ? (bulkOrders || []).filter(o => o.schoolId === u.id && (o.paymentStatus === 'invoiced' || o.paymentStatus === 'paid')).slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))) : [];
            const outstanding = invoices.filter(o => o.paymentStatus === 'invoiced').reduce((s, o) => s + (o.totalPrice || 0), 0);
            const tabs: ('overview' | 'orders' | 'contracts' | 'invoices')[] = isSchool ? ['overview', 'orders', 'contracts', 'invoices'] : ['overview', 'orders'];
            const end = drawerAgreement?.terms?.serviceEndDate || drawerAgreement?.termsSnapshot?.serviceEndDate;
            const endDays = end ? Math.ceil((new Date(end + 'T12:00:00').getTime() - Date.now()) / 86400000) : null;
            const fmtD = (d?: string) => d ? new Date(d + (d.length === 10 ? 'T12:00:00' : '')).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
            const Row: React.FC<{ k: string; v: React.ReactNode }> = ({ k, v }) => <div className="flex justify-between gap-3 py-1.5 border-b border-stone-50 last:border-0"><span className="text-[12px] font-bold text-stone-400">{k}</span><span className="text-[13px] font-bold text-stone-700 text-right">{v}</span></div>;
            return (
                <div className="fixed inset-0 z-[115] flex justify-end bg-stone-900/40 backdrop-blur-sm animate-in fade-in" onClick={() => setCustomerDrawer(null)}>
                    <div className="w-full max-w-md h-full bg-white shadow-2xl border-l border-stone-100 flex flex-col animate-in slide-in-from-right" onClick={e => e.stopPropagation()}>
                        <div className="px-6 py-5 border-b border-stone-100 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                                <div className="flex items-center gap-2 flex-wrap"><h3 className="font-black text-stone-800 text-lg font-display truncate">{isSchool ? (u.schoolName || u.name) : u.name}</h3><span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wide ${roleStyle(u.role).cls}`}>{roleStyle(u.role).label}</span></div>
                                <p className="text-[12px] font-medium text-stone-400 truncate">{u.email || 'No email'}{u.phone ? ` · ${u.phone}` : ''}</p>
                            </div>
                            <button onClick={() => setCustomerDrawer(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center shrink-0">✕</button>
                        </div>
                        <div className="px-6 py-3 border-b border-stone-50 flex flex-wrap gap-2">
                            {u.email && <button onClick={() => { composeEmailTo(u.email!, u.name); setCustomerDrawer(null); }} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg text-[11px] font-black uppercase tracking-wide transition-colors">✉ Email</button>}
                            <button onClick={() => onImpersonate(u.id)} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg text-[11px] font-black uppercase tracking-wide transition-colors">View as →</button>
                            {isSchool && <button onClick={() => { setCustomerDrawer(null); openBillingModal(u); }} className="px-3 py-1.5 bg-stone-100 hover:bg-stone-200 text-stone-700 rounded-lg text-[11px] font-black uppercase tracking-wide transition-colors">Billing</button>}
                        </div>
                        <div className="px-6 pt-3 flex gap-1 border-b border-stone-100">
                            {tabs.map(t => <button key={t} onClick={() => setDrawerTab(t)} className={`px-3 py-2 text-[11px] font-black uppercase tracking-wide transition-colors ${drawerTab === t ? 'text-stone-800 border-b-2 border-brand-green' : 'text-stone-400 hover:text-stone-600'}`}>{t}</button>)}
                        </div>
                        <div className="flex-1 overflow-y-auto p-6 space-y-4">
                            {drawerTab === 'overview' && (
                                <div className="bg-stone-50 rounded-2xl p-4">
                                    {isSchool ? (<>
                                        <Row k="School code" v={u.schoolCode || '—'} />
                                        <Row k="Billing method" v={(u.billingMethod || 'both')} />
                                        <Row k="Pay by check" v={u.allowCheck ? 'Allowed' : 'No'} />
                                        {(u.dietaryCertifications || []).length > 0 && <Row k="Certifications" v={u.dietaryCertifications!.join(' · ')} />}
                                        <Row k="Outstanding" v={<span className={outstanding > 0 ? 'text-brand-red' : 'text-emerald-600'}>${outstanding.toFixed(2)}</span>} />
                                        <Row k="Agreement" v={drawerAgreement ? (drawerAgreement.status === 'signed' ? '✅ Signed' : drawerAgreement.status === 'sent' ? '✍️ Awaiting' : 'Draft') : '—'} />
                                    </>) : (<>
                                        <Row k="Credit balance" v={`$${(u.creditBalance || 0).toFixed(2)}`} />
                                        <Row k="Students" v={(u.students || []).length} />
                                        {(u.students || []).map(s => <Row key={s.id} k={s.name || 'Student'} v={`${s.grade ?? ''}${s.subscription?.status === 'active' ? ' · ★ Club' : ''}`} />)}
                                    </>)}
                                </div>
                            )}
                            {drawerTab === 'orders' && (
                                myOrders.length === 0 ? <p className="text-sm text-stone-400 font-medium text-center py-10">No orders yet.</p> :
                                <div className="divide-y divide-stone-50">
                                    {myOrders.map((o: any) => (
                                        <div key={o.id} className="flex items-center justify-between gap-3 py-2.5">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-stone-800 truncate">{isSchool ? `${(o.items || []).reduce((s: number, it: any) => s + (Number(it.quantity) || 0), 0)} meals` : (o.entreeName || 'Meal')}{o.invoiceNumber ? <span className="text-stone-400"> · {o.invoiceNumber}</span> : ''}</p>
                                                <p className="text-[11px] font-bold text-stone-400">{fmtD(o.date)} · <span className={o.status === 'cancelled' ? 'text-rose-500' : o.status === 'confirmed' || o.status === 'delivered' ? 'text-emerald-600' : 'text-amber-600'}>{o.status}</span>{o.paymentStatus ? ` · ${o.paymentStatus}` : ''}</p>
                                            </div>
                                            <span className="font-black text-stone-800 text-sm shrink-0">${(o.totalPrice || 0).toFixed(2)}</span>
                                        </div>
                                    ))}
                                </div>
                            )}
                            {drawerTab === 'contracts' && isSchool && (
                                <div className="space-y-3">
                                    {drawerAgreement ? (
                                        <div className="bg-stone-50 rounded-2xl p-4">
                                            <Row k="Status" v={drawerAgreement.status === 'signed' ? '✅ Signed' : drawerAgreement.status === 'sent' ? '✍️ Awaiting signature' : 'Draft'} />
                                            <Row k="Service period" v={drawerAgreement.terms?.servicePeriod || '—'} />
                                            {drawerAgreement.signerName && <Row k="Signed by" v={`${drawerAgreement.signerName}${drawerAgreement.signedAt ? ` · ${fmtD(drawerAgreement.signedAt)}` : ''}`} />}
                                            {end && <Row k="Expires" v={<span className={endDays != null && endDays < 0 ? 'text-brand-red' : endDays != null && endDays <= 30 ? 'text-amber-600' : 'text-stone-700'}>{fmtD(end)}{endDays != null ? ` · ${endDays < 0 ? `expired ${-endDays}d` : `${endDays}d left`}` : ''}</span>} />}
                                        </div>
                                    ) : <p className="text-sm text-stone-400 font-medium text-center py-6">No agreement yet.</p>}
                                    <button onClick={() => { setCustomerDrawer(null); openAgreementAdmin(u); }} className="w-full py-3 bg-stone-900 hover:bg-black text-white rounded-2xl text-[11px] font-black uppercase tracking-widest transition-colors">{drawerAgreement?.status === 'signed' ? 'Renew / view agreement' : 'Set up agreement'}</button>
                                </div>
                            )}
                            {drawerTab === 'invoices' && isSchool && (
                                invoices.length === 0 ? <p className="text-sm text-stone-400 font-medium text-center py-10">No invoices yet.</p> :
                                <div className="divide-y divide-stone-50">
                                    {invoices.map((o: any) => (
                                        <div key={o.id} className="flex items-center justify-between gap-3 py-2.5">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-stone-800 truncate">{o.invoiceNumber || o.stripeInvoiceNumber || fmtD(o.date)}</p>
                                                <p className="text-[11px] font-bold text-stone-400">{fmtD(o.date)}{o.dueDate ? ` · due ${fmtD(o.dueDate)}` : ''}</p>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <span className="font-black text-stone-800 text-sm">${(o.totalPrice || 0).toFixed(2)}</span>
                                                <p className={`text-[10px] font-black uppercase tracking-wide ${o.paymentStatus === 'paid' ? 'text-emerald-600' : 'text-amber-600'}`}>{o.paymentStatus}</p>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            );
        })()}

        {/* School team management (CaterTots admin) */}
        {teamSchoolId && (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={() => setTeamSchoolId(null)}>
                <div className="relative w-full max-w-lg bg-white rounded-[2rem] shadow-2xl border border-stone-100 p-7 max-h-[90vh] overflow-y-auto animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                    <button onClick={() => setTeamSchoolId(null)} className="absolute top-5 right-5 w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    <SchoolTeam schoolId={teamSchoolId} bare />
                </div>
            </div>
        )}

        {/* Service agreement — set terms / view signed copy (CaterTots admin) */}
        {agreementSchool && (() => {
            const signed = agreementData?.status === 'signed';
            const setLine = (i: number, k: keyof SchoolAgreementTerms['priceLines'][number], v: string) => setAgreementTerms(t => ({ ...t, priceLines: t.priceLines.map((l, idx) => idx === i ? { ...l, [k]: v } : l) }));
            const inputCls = "bg-stone-50 border border-stone-200 rounded-xl py-2 px-3 font-bold text-stone-800 text-sm outline-none focus:ring-2 focus:ring-emerald-200 w-full";
            return (
            <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-stone-900/50 backdrop-blur-sm animate-in fade-in" onClick={() => !agreementBusy && setAgreementSchool(null)}>
                <div className="relative w-full max-w-2xl bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-h-[92vh] overflow-y-auto custom-scrollbar animate-in zoom-in-95" onClick={e => e.stopPropagation()}>
                    <div className="sticky top-0 bg-white/95 backdrop-blur border-b border-stone-100 px-6 py-4 flex items-center justify-between z-10">
                        <div>
                            <h3 className="font-black text-stone-800 font-display text-lg">Service agreement</h3>
                            <p className="text-[11px] font-bold text-stone-400">{agreementSchool.schoolName || agreementSchool.name}</p>
                        </div>
                        <button onClick={() => setAgreementSchool(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center">✕</button>
                    </div>
                    <div className="p-6 space-y-4">
                        {signed && agreementData && (
                            <div className="rounded-2xl border-2 border-emerald-200 bg-emerald-50 p-4 flex items-center justify-between gap-3">
                                <div>
                                    <p className="text-[11px] font-black uppercase tracking-widest text-emerald-700">✅ Signed</p>
                                    <p className="font-black text-stone-800 mt-0.5">{agreementData.signerName}{agreementData.signerTitle ? `, ${agreementData.signerTitle}` : ''}</p>
                                    <p className="text-[11px] text-stone-500">{agreementData.signedAt ? new Date(agreementData.signedAt).toLocaleString() : ''} · IP {agreementData.ip || '—'} · v{agreementData.version}</p>
                                    {(() => {
                                        const end = agreementData.terms?.serviceEndDate || agreementData.termsSnapshot?.serviceEndDate;
                                        if (!end) return null;
                                        const days = Math.ceil((new Date(end + 'T12:00:00').getTime() - Date.now()) / 86400000);
                                        const cls = days < 0 ? 'text-brand-red' : days <= 30 ? 'text-amber-600' : 'text-stone-500';
                                        return <p className={`text-[11px] font-bold mt-0.5 ${cls}`}>Expires {new Date(end + 'T12:00:00').toLocaleDateString()} · {days < 0 ? `expired ${-days}d ago — renew` : days <= 30 ? `renew in ${days}d` : `${days}d left`}</p>;
                                    })()}
                                </div>
                                <button onClick={() => printAgreement(agreementData, agreementSchool.schoolName || agreementSchool.name || 'School', agreementHistory)} title="Signed contract + ESIGN audit trail — use Save as PDF" className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors shrink-0">⬇ PDF + audit</button>
                            </div>
                        )}
                        {agreementHistory.length > 0 && (
                            <div className="rounded-2xl border border-stone-100 p-4">
                                <p className="text-[11px] font-black uppercase tracking-widest text-stone-400 mb-2">Signed history · {agreementHistory.length}</p>
                                <div className="divide-y divide-stone-50">
                                    {agreementHistory.map(h => (
                                        <div key={(h as any).id} className="flex items-center justify-between gap-3 py-2">
                                            <div className="min-w-0">
                                                <p className="text-sm font-bold text-stone-800 truncate">{h.signerName}{h.signerTitle ? `, ${h.signerTitle}` : ''}</p>
                                                <p className="text-[11px] font-bold text-stone-400">{h.signedAt ? new Date(h.signedAt).toLocaleString() : ''} · {(h.termsSnapshot?.servicePeriod || h.terms?.servicePeriod || 'service period —')} · v{h.version}</p>
                                            </div>
                                            <button onClick={() => printAgreement(h, agreementSchool.schoolName || agreementSchool.name || 'School')} title="This signed copy + its certificate — use Save as PDF" className="px-3 py-1.5 bg-white border border-stone-200 rounded-lg text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors shrink-0">⬇ PDF</button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                        {!agreementData && <p className="text-xs font-bold text-stone-400">No agreement yet — set the terms below and send it for signature.</p>}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Service period</label><input value={agreementTerms.servicePeriod} onChange={e => setAgreementTerms(t => ({ ...t, servicePeriod: e.target.value }))} placeholder="e.g. 2026–27 School Year" className={inputCls} /></div>
                            <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Service days</label><input value={agreementTerms.serviceDays} onChange={e => setAgreementTerms(t => ({ ...t, serviceDays: e.target.value }))} className={inputCls} /></div>
                            <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Daily service minimum</label><input type="number" min={0} value={agreementTerms.serviceMinimum} onChange={e => setAgreementTerms(t => ({ ...t, serviceMinimum: Number(e.target.value) }))} className={inputCls} /></div>
                            <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Termination notice (days)</label><input type="number" min={0} value={agreementTerms.terminationNoticeDays} onChange={e => setAgreementTerms(t => ({ ...t, terminationNoticeDays: Number(e.target.value) }))} className={inputCls} /></div>
                            <div><label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">Service end date <span className="normal-case tracking-normal text-stone-300">· for renewal reminders</span></label><input type="date" value={agreementTerms.serviceEndDate || ''} onChange={e => setAgreementTerms(t => ({ ...t, serviceEndDate: e.target.value }))} className={inputCls} /></div>
                        </div>

                        {/* School logo (the other party's logo on the contract) */}
                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest block mb-1">School logo</label>
                            <div className="flex items-center gap-3">
                                <div className="w-16 h-16 rounded-xl border border-stone-200 bg-stone-50 flex items-center justify-center overflow-hidden shrink-0">
                                    {agreementTerms.schoolLogoUrl ? <img src={agreementTerms.schoolLogoUrl} alt="logo" className="w-full h-full object-contain" /> : <span className="text-[10px] font-bold text-stone-300">No logo</span>}
                                </div>
                                <div className="flex-1 min-w-0 space-y-2">
                                    <div className="flex items-center gap-2">
                                        <label className="px-3 py-2 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors cursor-pointer">
                                            ⬆ Upload<input type="file" accept="image/*" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) uploadSchoolLogo(f); }} />
                                        </label>
                                        {agreementTerms.schoolLogoUrl && <button onClick={() => setAgreementTerms(t => ({ ...t, schoolLogoUrl: '' }))} className="text-[11px] font-black uppercase tracking-wide text-rose-400 hover:text-rose-600">Remove</button>}
                                    </div>
                                    <input value={agreementTerms.schoolLogoUrl || ''} onChange={e => setAgreementTerms(t => ({ ...t, schoolLogoUrl: e.target.value }))} placeholder="…or paste an image URL" className={inputCls} />
                                </div>
                            </div>
                            <p className="text-[10px] font-medium text-stone-400 mt-1">CaterTots' logo is added automatically — this is the school's.</p>
                        </div>

                        <div>
                            <div className="flex items-center justify-between mb-2">
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Price lines</label>
                                <button onClick={() => setAgreementTerms(t => ({ ...t, priceLines: [...t.priceLines, { item: '', portion: 'Reg', price: '', offeredTo: 'Students & Faculty' }] }))} className="text-[10px] font-black uppercase tracking-wide text-emerald-600 hover:text-emerald-800">+ Add line</button>
                            </div>
                            <div className="space-y-2">
                                {agreementTerms.priceLines.map((l, i) => (
                                    <div key={i} className="grid grid-cols-12 gap-2 items-center">
                                        <input value={l.item} onChange={e => setLine(i, 'item', e.target.value)} placeholder="Item" className={`${inputCls} col-span-4`} />
                                        <input value={l.portion} onChange={e => setLine(i, 'portion', e.target.value)} placeholder="Portion" className={`${inputCls} col-span-2`} />
                                        <input value={l.price} onChange={e => setLine(i, 'price', e.target.value)} placeholder="$0.00" className={`${inputCls} col-span-2`} />
                                        <input value={l.offeredTo} onChange={e => setLine(i, 'offeredTo', e.target.value)} placeholder="Offered to" className={`${inputCls} col-span-3`} />
                                        <button onClick={() => setAgreementTerms(t => ({ ...t, priceLines: t.priceLines.filter((_, idx) => idx !== i) }))} className="col-span-1 text-rose-400 hover:text-rose-600 font-black">✕</button>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <details className="rounded-2xl border border-stone-100 bg-stone-50 p-4">
                            <summary className="text-[11px] font-black uppercase tracking-widest text-stone-400 cursor-pointer">Preview contract</summary>
                            <div className="mt-3 bg-white rounded-xl p-4 border border-stone-100"><AgreementContract terms={agreementTerms} schoolName={agreementSchool.schoolName || agreementSchool.name || 'School'} /></div>
                        </details>

                        <div className="flex gap-3 pt-1">
                            <button onClick={() => setAgreementSchool(null)} disabled={agreementBusy} className="flex-1 py-3 bg-stone-100 text-stone-500 font-black rounded-2xl uppercase text-xs hover:bg-stone-200 transition-colors">Close</button>
                            <button onClick={saveAgreementTerms} disabled={agreementBusy} className="flex-1 py-3 bg-stone-900 text-white font-black rounded-2xl uppercase text-xs hover:bg-black transition-colors disabled:opacity-40">{agreementBusy ? 'Saving…' : signed ? 'Re-issue for signature' : 'Send for signature'}</button>
                        </div>
                    </div>
                </div>
            </div>
            );
        })()}

        {/* Promo code editor */}
        {editingCoupon && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-w-lg w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
                    <div className="px-7 py-5 border-b border-stone-100 flex justify-between items-center">
                        <h3 className="text-xl font-black text-stone-800 font-display">{editingCoupon.id ? 'Edit Promo Code' : 'New Promo Code'}</h3>
                        <button onClick={() => setEditingCoupon(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    </div>
                    <div className="p-7 space-y-5 overflow-y-auto custom-scrollbar min-h-0">
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Code</label>
                                <input value={editingCoupon.code} onChange={e => setEditingCoupon({ ...editingCoupon, code: e.target.value.toUpperCase() })} placeholder="JULY4" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-mono font-black text-stone-800 uppercase tracking-wide outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Audience</label>
                                <select value={editingCoupon.audience} onChange={e => setEditingCoupon({ ...editingCoupon, audience: e.target.value as MarketingAudience })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200">
                                    <option value="parent">Parents</option>
                                    <option value="school">Schools</option>
                                    <option value="all">Everyone</option>
                                </select>
                            </div>
                        </div>
                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Internal label (optional)</label>
                            <input value={editingCoupon.description || ''} onChange={e => setEditingCoupon({ ...editingCoupon, description: e.target.value })} placeholder="July 4th Sale" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Discount type</label>
                                <select value={editingCoupon.discountType} onChange={e => setEditingCoupon({ ...editingCoupon, discountType: e.target.value as 'percent' | 'fixed' })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200">
                                    <option value="percent">Percent (%)</option>
                                    <option value="fixed">Fixed ($)</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Value</label>
                                <div className="relative">
                                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-400 font-bold">{editingCoupon.discountType === 'percent' ? '%' : '$'}</span>
                                    <input type="number" min={0} value={editingCoupon.value} onChange={e => setEditingCoupon({ ...editingCoupon, value: parseFloat(e.target.value) || 0 })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 pl-8 pr-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                                </div>
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Min subtotal ($)</label>
                                <input type="number" min={0} value={editingCoupon.minSubtotal || 0} onChange={e => setEditingCoupon({ ...editingCoupon, minSubtotal: parseFloat(e.target.value) || 0 })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Usage limit (0 = ∞)</label>
                                <input type="number" min={0} value={editingCoupon.usageLimit || 0} onChange={e => setEditingCoupon({ ...editingCoupon, usageLimit: parseInt(e.target.value) || 0 })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Starts (optional)</label>
                                <input type="date" value={editingCoupon.startsAt ? editingCoupon.startsAt.slice(0, 10) : ''} onChange={e => setEditingCoupon({ ...editingCoupon, startsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Expires (optional)</label>
                                <input type="date" value={editingCoupon.expiresAt ? editingCoupon.expiresAt.slice(0, 10) : ''} onChange={e => setEditingCoupon({ ...editingCoupon, expiresAt: e.target.value ? new Date(e.target.value + 'T23:59:59').toISOString() : undefined })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                        </div>
                        <label className="flex items-center justify-between bg-stone-50 rounded-xl px-4 py-3 cursor-pointer">
                            <span className="font-black text-stone-700 text-sm">Active</span>
                            <input type="checkbox" checked={editingCoupon.active} onChange={e => setEditingCoupon({ ...editingCoupon, active: e.target.checked })} className="w-5 h-5 accent-emerald-500" />
                        </label>
                    </div>
                    <div className="px-7 py-5 border-t border-stone-100 flex gap-3">
                        <button onClick={() => setEditingCoupon(null)} className="flex-1 py-3 bg-stone-100 hover:bg-stone-200 text-stone-600 font-black rounded-xl uppercase text-xs tracking-widest transition-colors">Cancel</button>
                        <button onClick={saveCouponFromEditor} className="flex-1 py-3 bg-brand-red hover:bg-red-600 text-white font-black rounded-xl uppercase text-xs tracking-widest shadow-lg shadow-red-500/20 transition-colors">Save Code</button>
                    </div>
                </div>
            </div>
        )}

        {/* Announcement editor */}
        {editingAnnouncement && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-w-lg w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
                    <div className="px-7 py-5 border-b border-stone-100 flex justify-between items-center">
                        <h3 className="text-xl font-black text-stone-800 font-display">{editingAnnouncement.id ? 'Edit Announcement' : 'New Announcement'}</h3>
                        <button onClick={() => setEditingAnnouncement(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    </div>
                    <div className="p-7 space-y-5 overflow-y-auto custom-scrollbar min-h-0">
                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Title (optional)</label>
                            <input value={editingAnnouncement.title || ''} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, title: e.target.value })} placeholder="4th of July Sale! 🎉" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                        </div>
                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Message</label>
                            <textarea value={editingAnnouncement.message} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, message: e.target.value })} placeholder="Use code JULY for 5% off all lunches this week." rows={3} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200 resize-none" />
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Style</label>
                                <select value={editingAnnouncement.style} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, style: e.target.value as Announcement['style'] })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-3 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200">
                                    <option value="sale">Sale</option>
                                    <option value="info">Info</option>
                                    <option value="alert">Alert</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Display</label>
                                <select value={editingAnnouncement.display} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, display: e.target.value as Announcement['display'] })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-3 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200">
                                    <option value="banner">Banner</option>
                                    <option value="popup">Popup</option>
                                </select>
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Audience</label>
                                <select value={editingAnnouncement.audience} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, audience: e.target.value as MarketingAudience })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-3 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200">
                                    <option value="all">Everyone</option>
                                    <option value="parent">Parents</option>
                                    <option value="school">Schools</option>
                                </select>
                            </div>
                        </div>
                        {/* Per-school targeting — leave all unchecked to show to every school. */}
                        <div>
                            <div className="flex items-center justify-between ml-1 mb-1.5">
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Target schools (optional)</label>
                                {(editingAnnouncement.schoolIds?.length || 0) > 0 && (
                                    <button onClick={() => setEditingAnnouncement({ ...editingAnnouncement, schoolIds: [] })} className="text-[10px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red transition-colors">Clear</button>
                                )}
                            </div>
                            <div className="bg-stone-50 border border-stone-200 rounded-xl p-2 max-h-36 overflow-y-auto custom-scrollbar space-y-0.5">
                                {schools.length === 0 ? (
                                    <p className="text-xs text-stone-400 font-medium px-2 py-1">No schools yet.</p>
                                ) : schools.map(s => {
                                    const on = (editingAnnouncement.schoolIds || []).includes(s.id);
                                    return (
                                        <label key={s.id} className="flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-white cursor-pointer">
                                            <span className="text-xs font-bold text-stone-700 truncate">{s.name}</span>
                                            <input
                                                type="checkbox"
                                                checked={on}
                                                onChange={() => setEditingAnnouncement({
                                                    ...editingAnnouncement,
                                                    schoolIds: on
                                                        ? (editingAnnouncement.schoolIds || []).filter(id => id !== s.id)
                                                        : [...(editingAnnouncement.schoolIds || []), s.id],
                                                })}
                                                className="w-4 h-4 accent-brand-red shrink-0"
                                            />
                                        </label>
                                    );
                                })}
                            </div>
                            <p className="text-[10px] text-stone-400 mt-1 ml-1">
                                {(editingAnnouncement.schoolIds?.length || 0) === 0
                                    ? 'Showing to every school. Check schools to target only them.'
                                    : `Targeting ${editingAnnouncement.schoolIds!.length} school${editingAnnouncement.schoolIds!.length > 1 ? 's' : ''}.`}
                            </p>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Button label (optional)</label>
                                <input value={editingAnnouncement.ctaLabel || ''} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, ctaLabel: e.target.value })} placeholder="Order now" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Button link (optional)</label>
                                <input value={editingAnnouncement.ctaUrl || ''} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, ctaUrl: e.target.value })} placeholder="/ or https://…" className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                        </div>
                        <div className="grid grid-cols-2 gap-4">
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Starts (optional)</label>
                                <input type="date" value={editingAnnouncement.startsAt ? editingAnnouncement.startsAt.slice(0, 10) : ''} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, startsAt: e.target.value ? new Date(e.target.value).toISOString() : undefined })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                            <div>
                                <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-1.5 block">Ends (optional)</label>
                                <input type="date" value={editingAnnouncement.endsAt ? editingAnnouncement.endsAt.slice(0, 10) : ''} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, endsAt: e.target.value ? new Date(e.target.value + 'T23:59:59').toISOString() : undefined })} className="w-full bg-stone-50 border border-stone-200 rounded-xl py-3 px-4 font-bold text-stone-800 outline-none focus:bg-white focus:ring-2 focus:ring-stone-200" />
                            </div>
                        </div>
                        <div className="flex gap-3">
                            <label className="flex-1 flex items-center justify-between bg-stone-50 rounded-xl px-4 py-3 cursor-pointer">
                                <span className="font-black text-stone-700 text-sm">Active</span>
                                <input type="checkbox" checked={editingAnnouncement.active} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, active: e.target.checked })} className="w-5 h-5 accent-emerald-500" />
                            </label>
                            <label className="flex-1 flex items-center justify-between bg-stone-50 rounded-xl px-4 py-3 cursor-pointer">
                                <span className="font-black text-stone-700 text-sm">Dismissible</span>
                                <input type="checkbox" checked={editingAnnouncement.dismissible} onChange={e => setEditingAnnouncement({ ...editingAnnouncement, dismissible: e.target.checked })} className="w-5 h-5 accent-emerald-500" />
                            </label>
                        </div>
                    </div>
                    <div className="px-7 py-5 border-t border-stone-100 flex gap-3">
                        <button onClick={() => setEditingAnnouncement(null)} className="flex-1 py-3 bg-stone-100 hover:bg-stone-200 text-stone-600 font-black rounded-xl uppercase text-xs tracking-widest transition-colors">Cancel</button>
                        <button onClick={saveAnnouncementFromEditor} className="flex-1 py-3 bg-brand-red hover:bg-red-600 text-white font-black rounded-xl uppercase text-xs tracking-widest shadow-lg shadow-red-500/20 transition-colors">Save</button>
                    </div>
                </div>
            </div>
        )}

        {/* Beautiful Modern Pop-Up Overlay for Save Weekly Menu Template */}
        {showSaveTemplate && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2.5rem] shadow-2xl border border-stone-100 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col p-8">
                    <div className="flex justify-between items-start mb-6">
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full">Save Template</span>
                            <h3 className="text-2xl font-black text-stone-800 font-display mt-2">Save Weekly Menu</h3>
                        </div>
                        <button onClick={() => { setShowSaveTemplate(false); setTemplateName(''); }} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    </div>
                    
                    <div className="space-y-6">
                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-2 block">Source Context</label>
                            <div className="bg-stone-50 rounded-2xl p-4 border border-stone-100">
                                <p className="font-bold text-stone-800 text-sm">
                                    {menuContext === 'GLOBAL' ? '🌍 Global Menu (Default)' : `🏫 ${schools.find(s => s.id === menuContext)?.name || 'School Menu'}`}
                                </p>
                                <p className="text-xs text-stone-400 mt-1">Creating a custom weekly schedule from this view.</p>
                            </div>
                        </div>

                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-2 block">Template Name</label>
                            <input 
                                required 
                                type="text"
                                placeholder="e.g. Standard Fall Week 1" 
                                value={templateName} 
                                onChange={e => setTemplateName(e.target.value)} 
                                className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3.5 px-4 font-bold text-stone-800 text-sm focus:ring-2 focus:ring-stone-200 focus:bg-white outline-none transition-all" 
                            />
                        </div>
                    </div>

                    <div className="flex gap-3 mt-8">
                        <button 
                            type="button" 
                            onClick={() => { setShowSaveTemplate(false); setTemplateName(''); }} 
                            className="flex-1 py-3.5 bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold rounded-2xl uppercase text-xs transition-colors"
                        >
                            Cancel
                        </button>
                        <button 
                            type="button"
                            disabled={!templateName.trim()}
                            onClick={handleSaveTemplateAction} 
                            className="flex-1 py-3.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold rounded-2xl uppercase text-xs tracking-wider transition-colors shadow-lg shadow-emerald-600/20"
                        >
                            Save Template
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* Beautiful Modern Pop-Up Overlay for Rename Weekly Menu Template */}
        {showRenameModal && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2.5rem] shadow-2xl border border-stone-100 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col p-8">
                    <div className="flex justify-between items-start mb-6">
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-widest text-orange-600 bg-orange-50 px-2.5 py-1 rounded-full">Rename Template</span>
                            <h3 className="text-2xl font-black text-stone-800 font-display mt-2">Rename Template</h3>
                        </div>
                        <button onClick={() => { setShowRenameModal(false); setTemplateName(''); setEditingTemplateId(null); }} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    </div>
                    
                    <div className="space-y-6">
                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-2 block">New Template Name</label>
                            <input 
                                required 
                                type="text"
                                placeholder="e.g. Updated Fall Week" 
                                value={templateName} 
                                onChange={e => setTemplateName(e.target.value)} 
                                className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3.5 px-4 font-bold text-stone-800 text-sm focus:ring-2 focus:ring-stone-200 focus:bg-white outline-none transition-all" 
                            />
                        </div>
                    </div>

                    <div className="flex gap-3 mt-8">
                        <button 
                            type="button" 
                            onClick={() => { setShowRenameModal(false); setTemplateName(''); setEditingTemplateId(null); }} 
                            className="flex-1 py-3.5 bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold rounded-2xl uppercase text-xs transition-colors"
                        >
                            Cancel
                        </button>
                        <button 
                            type="button"
                            disabled={!templateName.trim()}
                            onClick={handleRenameAction} 
                            className="flex-1 py-3.5 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-bold rounded-2xl uppercase text-xs tracking-wider transition-colors shadow-lg shadow-orange-500/20"
                        >
                            Rename
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* Robust Directed CSV Importer Modal (Wizard overlay) */}
        {showImportModal && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2.5rem] shadow-2xl border border-stone-100 max-w-4xl w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]">
                    {/* Header */}
                    <div className="flex justify-between items-center px-10 pt-8 pb-4 border-b border-stone-100">
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-3 py-1 rounded-full">Robust Menu Uploader</span>
                            <h3 className="text-3xl font-black text-stone-800 font-display mt-2">CSV / Spreadsheet</h3>
                        </div>
                        <button 
                            onClick={() => { 
                                setShowImportModal(false); 
                                setImportWizardStep(1); 
                                setRawHeaders([]); 
                                setRawRows([]); 
                                setCsvText(''); 
                            }} 
                            className="w-10 h-10 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors"
                        >
                            ✕
                        </button>
                    </div>

                    {/* Progress Indicator */}
                    <div className="px-10 py-4 bg-stone-50 border-b border-stone-100 flex items-center justify-between">
                        <div className="flex items-center gap-8 w-full max-w-2xl mx-auto">
                            <div className="flex-1 flex items-center gap-3">
                                <span className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black transition-all ${importWizardStep >= 1 ? 'bg-emerald-600 text-white font-mono shadow-md shadow-emerald-600/15' : 'bg-stone-200 text-stone-500'}`}>1</span>
                                <span className={`text-xs font-black uppercase tracking-wider ${importWizardStep === 1 ? 'text-stone-800' : 'text-stone-400'}`}>Upload & Format</span>
                            </div>
                            <div className="h-0.5 bg-stone-200 flex-1"></div>
                            <div className="flex-1 flex items-center gap-3">
                                <span className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black transition-all ${importWizardStep >= 2 ? 'bg-emerald-600 text-white font-mono shadow-md shadow-emerald-600/15' : 'bg-stone-200 text-stone-500'}`}>2</span>
                                <span className={`text-xs font-black uppercase tracking-wider ${importWizardStep === 2 ? 'text-stone-800' : 'text-stone-400'}`}>Map Columns</span>
                            </div>
                            <div className="h-0.5 bg-stone-200 flex-1"></div>
                            <div className="flex-1 flex items-center gap-3">
                                <span className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-black transition-all ${importWizardStep >= 3 ? 'bg-emerald-600 text-white font-mono shadow-md shadow-emerald-600/15' : 'bg-stone-200 text-stone-500'}`}>3</span>
                                <span className={`text-xs font-black uppercase tracking-wider ${importWizardStep === 3 ? 'text-stone-800' : 'text-stone-400'}`}>Validate & Preview</span>
                            </div>
                        </div>
                    </div>

                    {/* Step Content */}
                    <div className="flex-1 overflow-y-auto custom-scrollbar p-10 min-h-0">
                        {importWizardStep === 1 && (
                            <div className="space-y-8 max-w-3xl mx-auto">
                                <div className="bg-stone-50 border border-stone-200/60 rounded-2xl p-6">
                                    <h4 className="font-bold text-stone-800 text-sm mb-3">💡 How to format your files</h4>
                                    <p className="text-xs text-stone-500 leading-relaxed mb-4">
                                        Our intelligent column mapping system accepts **any shape or format of columns**! When you upload a file, we auto-detect titles like "Name", "Cost" or "Category" and let you manually align any mismatched headers so your data loads successfully.
                                    </p>
                                    <div className="flex flex-wrap gap-2 items-center text-xs">
                                        <span className="font-bold text-stone-400 mr-2 uppercase tracking-wider text-[10px]">Recommended Column Keys:</span>
                                        {['Name', 'Category', 'Price', 'Description', 'Tags', 'Junior Price', 'Calories', 'Image URL'].map(col => (
                                            <span key={col} className="bg-white border border-stone-200 text-stone-600 px-2.5 py-1 rounded-lg font-bold shadow-sm">{col}</span>
                                        ))}
                                    </div>
                                    <div className="mt-4 pt-4 border-t border-stone-200/50 flex justify-between items-center">
                                        <div className="text-xs text-stone-400">
                                            Supported values for <strong className="text-stone-600">Category</strong>: entree, side, drink, snack, condiment, family_tray.
                                        </div>
                                        <button 
                                            type="button" 
                                            onClick={() => downloadTemplate('menu')} 
                                            className="text-xs font-black text-emerald-600 hover:text-emerald-700 bg-white border border-emerald-200/60 px-4 py-2 rounded-xl transition-all shadow-sm flex items-center gap-2"
                                        >
                                            📥 Download Sample CSV Template
                                        </button>
                                    </div>
                                </div>

                                {/* Drag and Drop Box */}
                                <div 
                                    onDragEnter={handleDrag}
                                    onDragOver={handleDrag}
                                    onDragLeave={handleDrag}
                                    onDrop={handleDrop}
                                    className={`border-2 border-dashed rounded-[2rem] p-12 text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                                        dragActive 
                                            ? 'border-emerald-500 bg-emerald-50/50' 
                                            : 'border-stone-200 bg-stone-50/30 hover:border-emerald-400 hover:bg-stone-50'
                                    }`}
                                >
                                    <div className="w-16 h-16 bg-white border border-stone-100 rounded-2xl flex items-center justify-center shadow-lg shadow-stone-100 mb-4 text-3xl">
                                        📄
                                    </div>
                                    <h5 className="font-black text-stone-800 text-lg mb-1">Drag and drop your CSV file here</h5>
                                    <p className="text-xs text-stone-400 font-bold mb-4">or click below to browse items on your computer</p>
                                    <label htmlFor="csv-upload-field" className="px-6 py-3 bg-stone-900 hover:bg-black text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all cursor-pointer shadow-lg shadow-stone-900/15">
                                        Choose Local CSV File
                                    </label>
                                    <input 
                                        type="file" 
                                        id="csv-upload-field" 
                                        className="hidden" 
                                        accept=".csv" 
                                        onChange={(e) => {
                                            if (e.target.files && e.target.files[0]) {
                                                readAndParseCsvFile(e.target.files[0]);
                                            }
                                        }}
                                    />
                                </div>

                                <div className="text-center">
                                    <button 
                                        type="button" 
                                        onClick={() => setIsRawPasteOpen(!isRawPasteOpen)} 
                                        className="text-stone-400 hover:text-stone-800 font-bold text-xs underline underline-offset-4"
                                    >
                                        {isRawPasteOpen ? 'Hide Manual Text Area' : 'Or paste manual raw CSV text instead'}
                                    </button>
                                </div>

                                {isRawPasteOpen && (
                                    <div className="space-y-3 animate-in slide-in-from-top-6 duration-200">
                                        <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1">Paste CSV content (with comma delimiters)</label>
                                        <textarea 
                                            rows={6}
                                            placeholder="Name,Category,Price,Description,Tags&#10;Cheese Pizza,entree,5.50,Classic slice,Vegetarian|Popular&#10;Fresh Apple,side,1.50,Glala apple,Gluten-free|Organic" 
                                            value={csvText}
                                            onChange={e => setCsvText(e.target.value)}
                                            className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3 px-4 font-mono text-xs focus:ring-2 focus:ring-stone-200 text-stone-800 outline-none"
                                        />
                                        <div className="flex justify-end">
                                            <button 
                                                type="button" 
                                                onClick={() => parseAndAdvance(csvText)}
                                                disabled={!csvText.trim()}
                                                className="px-6 py-3 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white rounded-xl font-black text-xs uppercase tracking-widest transition-all shadow-lg shadow-emerald-600/15"
                                            >
                                                Parse Paste String
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </div>
                        )}

                        {importWizardStep === 2 && (
                            <div className="space-y-8 max-w-2xl mx-auto">
                                <div className="bg-orange-50 border border-orange-100 rounded-2xl p-6 flex gap-4">
                                    <div className="text-2xl mt-0.5">🗺️</div>
                                    <div>
                                        <h4 className="font-black text-orange-800 text-sm mb-1">Interactive Column Alignments</h4>
                                        <p className="text-xs text-orange-700 leading-relaxed font-semibold">
                                            We analyzed the headers in your uploaded CSV. Please align our database fields with your CSV columns below. If you don't have a column, skip it.
                                        </p>
                                    </div>
                                </div>

                                <div className="space-y-4">
                                    <div className="grid grid-cols-12 gap-4 pb-2 border-b border-stone-100 text-[10px] font-black uppercase tracking-wider text-stone-400">
                                        <div className="col-span-5 pl-2">System Field</div>
                                        <div className="col-span-7">Associated CSV Column Header</div>
                                    </div>

                                    {[
                                        { key: 'name', label: 'Item Name', desc: 'The public title of the food item', required: true },
                                        { key: 'category', label: 'Category', desc: 'Choice of entree, side, drink, snack, condiment, etc.', required: true },
                                        { key: 'price', label: 'Price (Regular)', desc: 'Numeric pricing in dollars', required: true },
                                        { key: 'description', label: 'Description', desc: 'Product info text', required: false },
                                        { key: 'tags', label: 'Tags / Labels', desc: 'Dietary info (eg Vegetarian) split by pipe', required: false },
                                        { key: 'image', label: 'Image URL', desc: 'Https web address link to product image', required: false },
                                        { key: 'juniorPrice', label: 'Junior Price', desc: 'Price for junior portion sizing', required: false },
                                        { key: 'superPrice', label: 'Super Price', desc: 'Price for larger super portion', required: false },
                                        { key: 'allergens', label: 'Allergens', desc: 'Dairy, Gluten, etc. — split by pipe (or let AI fill)', required: false },
                                        { key: 'nutritionCalories', label: 'Calories', desc: 'Calories — or let AI estimate', required: false },
                                    ].map(field => (
                                        <div key={field.key} className="grid grid-cols-12 gap-4 items-center bg-stone-50/50 p-4 rounded-2xl border border-stone-100 hover:bg-stone-50 transition-colors">
                                            <div className="col-span-5">
                                                <div className="flex items-center gap-2">
                                                    <span className="font-bold text-stone-800 text-sm">{field.label}</span>
                                                    {field.required ? (
                                                        <span className="text-[9px] font-black tracking-widest text-orange-500 uppercase">Required</span>
                                                    ) : (
                                                        <span className="text-[9px] font-bold text-stone-400 uppercase">Optional</span>
                                                    )}
                                                </div>
                                                <p className="text-[10px] text-stone-400 font-medium mt-0.5">{field.desc}</p>
                                            </div>
                                            <div className="col-span-7">
                                                <select 
                                                    value={columnMappings[field.key]} 
                                                    onChange={(e) => setColumnMappings(prev => ({ ...prev, [field.key]: e.target.value }))}
                                                    className="w-full bg-white border border-stone-200 rounded-xl py-2 px-3 text-xs font-bold text-stone-700 shadow-sm focus:ring-2 focus:ring-stone-200"
                                                >
                                                    <option value="">-- {field.required ? 'Select Column Header' : 'Skip / Ignore Column'} --</option>
                                                    {rawHeaders.map(h => (
                                                        <option key={h} value={h}>{h}</option>
                                                    ))}
                                                </select>
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div className="flex gap-4 pt-6">
                                    <button 
                                        type="button" 
                                        onClick={() => setImportWizardStep(1)} 
                                        className="py-3.5 px-6 bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold rounded-2xl uppercase text-xs transition-colors"
                                    >
                                        Back to Upload
                                    </button>
                                    <button 
                                        type="button" 
                                        disabled={!columnMappings.name || !columnMappings.category || !columnMappings.price}
                                        onClick={() => setImportWizardStep(3)} 
                                        className="flex-1 py-3.5 bg-stone-900 hover:bg-black disabled:opacity-50 text-white font-bold rounded-2xl uppercase text-xs tracking-wider transition-colors shadow-lg shadow-stone-900/10"
                                    >
                                        Next: Validate & Preview
                                    </button>
                                </div>
                            </div>
                        )}

                        {importWizardStep === 3 && (
                            <div className="space-y-8">
                                <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-6 flex justify-between items-center gap-6">
                                    <div>
                                        <h4 className="font-black text-emerald-800 text-base mb-1">Validation Completed successfully!</h4>
                                        <p className="text-xs text-emerald-700 leading-relaxed font-semibold">
                                            Below is a full preview of the items we compiled from your settings. Green markers indicate perfect loads, yellow markers show default accommodations, and red rows will be skipped automatically to safeguard the format.
                                        </p>
                                    </div>
                                    <div className="shrink-0 flex gap-4 text-center">
                                        <div className="bg-white px-5 py-3 rounded-xl border border-emerald-100 shadow-sm">
                                            <p className="text-[10px] font-black text-stone-400 uppercase tracking-widest">Total Rows</p>
                                            <p className="text-2xl font-black text-stone-800 mt-0.5">{rawRows.length}</p>
                                        </div>
                                        <div className="bg-white px-5 py-3 rounded-xl border border-emerald-100 shadow-sm">
                                            <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest">Valid Rows</p>
                                            <p className="text-2xl font-black text-emerald-700 mt-0.5">
                                                {getMappedItems().filter(i => i.isValid).length}
                                            </p>
                                        </div>
                                    </div>
                                </div>

                                {/* AI enrichment — fill nutrition & photos without mapping columns */}
                                <div className="rounded-2xl border border-violet-100 bg-violet-50/40 p-4 flex items-center justify-between gap-3 flex-wrap">
                                    <div className="min-w-0">
                                        <p className="font-black text-stone-800 text-sm">✨ Let AI fill the rest</p>
                                        <p className="text-[12px] text-stone-500 font-medium">{csvAiMsg || 'Estimate nutrition facts and generate a photo for each item — no columns needed.'}</p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                        <button type="button" onClick={estimateCsvNutrition} disabled={!!csvAiBusy} className="px-3.5 py-2 bg-brand-green hover:bg-brand-greenDark disabled:opacity-50 text-white font-bold rounded-xl text-xs">{csvAiBusy === 'nutrition' ? 'Estimating…' : '✨ Estimate nutrition'}</button>
                                        <button type="button" onClick={generateCsvPhotos} disabled={!!csvAiBusy} className="px-3.5 py-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-50 text-white font-bold rounded-xl text-xs">{csvAiBusy === 'photos' ? 'Generating…' : '🎨 Generate photos'}</button>
                                    </div>
                                </div>
                                {(() => {
                                    const valid = getMappedItems().filter(i => i.isValid);
                                    const res = consolidateVariants(valid as any);
                                    return (
                                        <label className="mt-3 flex items-center gap-2 cursor-pointer rounded-xl bg-white border border-stone-200 px-3 py-2">
                                            <input type="checkbox" checked={mergeVariants} onChange={e => setMergeVariants(e.target.checked)} className="w-4 h-4 accent-emerald-600" />
                                            <span className="text-[12px] font-bold text-stone-700">Merge Organic / Halal / Kosher variants into upgrades</span>
                                            {mergeVariants && res.mergedCount > 0 && <span className="text-[11px] font-semibold text-emerald-600">{valid.length} → {res.items.length} items · {res.mergedCount} folded into {res.affected} item{res.affected === 1 ? '' : 's'}</span>}
                                        </label>
                                    );
                                })()}

                                <div className="border border-stone-200/60 rounded-[2rem] overflow-hidden bg-white">
                                    <div className="px-6 py-4 bg-stone-50 border-b border-stone-100 grid grid-cols-12 gap-4 text-[10px] font-black uppercase tracking-wider text-stone-400">
                                        <div className="col-span-1 text-center">Status</div>
                                        <div className="col-span-3">Item Name & Details</div>
                                        <div className="col-span-2">Category</div>
                                        <div className="col-span-2 text-right">Price (Reg / Jun)</div>
                                        <div className="col-span-4 pl-4">Accommodations & Adjustments</div>
                                    </div>

                                    <div className="divide-y divide-stone-100 max-h-[350px] overflow-y-auto custom-scrollbar">
                                        {getMappedItems().map((item, idx) => (
                                            <div key={idx} className={`px-6 py-4 grid grid-cols-12 gap-4 items-center transition-colors hover:bg-stone-50/50 ${!item.isValid ? 'bg-rose-50/20' : ''}`}>
                                                <div className="col-span-1 flex justify-center">
                                                    {item.errors.length > 0 ? (
                                                        <span className="w-5 h-5 rounded-full bg-rose-100 text-rose-600 flex items-center justify-center text-[10px] font-bold" title="Skipped: missing name">✕</span>
                                                    ) : item.warnings.length > 0 ? (
                                                        <span className="w-5 h-5 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center text-[10px] font-bold" title="Import with accommodate default">⚠</span>
                                                    ) : (
                                                        <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center text-[10px] font-bold" title="Valid">✓</span>
                                                    )}
                                                </div>
                                                <div className="col-span-3">
                                                    <div className="flex items-center gap-3">
                                                        <img src={item.image} className="w-8 h-8 rounded-lg object-cover bg-stone-100 shrink-0" onError={(e) => { (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1546069901-ba9599a7e63c'; }} />
                                                        <div className="min-w-0">
                                                            <p className="font-bold text-xs truncate text-stone-800">{item.name}</p>
                                                            <p className="text-[10px] text-stone-400 truncate font-medium">{item.description || 'No description'}</p>
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="col-span-2">
                                                    <span className={`px-2 py-0.5 rounded text-[9px] font-black uppercase tracking-wide ${getItemColor(item.category)}`}>
                                                        {item.category}
                                                    </span>
                                                </div>
                                                <div className="col-span-2 text-right">
                                                    <p className="font-bold text-xs text-stone-800">${item.price.toFixed(2)}</p>
                                                    {item.juniorPrice !== undefined && (
                                                        <p className="text-[10px] text-stone-400 font-bold">Jun: ${item.juniorPrice.toFixed(2)}</p>
                                                    )}
                                                </div>
                                                <div className="col-span-4 pl-4 space-y-1">
                                                    {item.errors.map((err, eIdx) => (
                                                        <p key={eIdx} className="text-[10px] text-rose-500 font-bold flex items-center gap-1">❌ {err}</p>
                                                    ))}
                                                    {item.warnings.map((warn, wIdx) => (
                                                        <p key={wIdx} className="text-[10px] text-amber-600 font-semibold flex items-center gap-1">⚡ {warn}</p>
                                                    ))}
                                                    {item.errors.length === 0 && item.warnings.length === 0 && (
                                                        <p className="text-[9px] text-emerald-600 font-bold uppercase tracking-widest flex items-center gap-1">✓ Perfect Format</p>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>

                                <div className="flex gap-4 pt-4">
                                    <button 
                                        type="button" 
                                        onClick={() => setImportWizardStep(2)} 
                                        className="py-3.5 px-6 bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold rounded-2xl uppercase text-xs transition-colors"
                                    >
                                        Back to Mapping
                                    </button>
                                    <button 
                                        type="button" 
                                        disabled={getMappedItems().filter(i => i.isValid).length === 0}
                                        onClick={() => {
                                            const items = getMappedItems();
                                            let validItems: any[] = items.filter(i => i.isValid);
                                            if (mergeVariants) validItems = consolidateVariants(validItems).items;
                                            validItems.forEach(item => {
                                                onAddMenuItem({
                                                    id: item.id,
                                                    name: item.name,
                                                    category: item.category,
                                                    price: item.price,
                                                    description: item.description,
                                                    tags: item.tags,
                                                    image: item.image,
                                                    juniorPrice: item.juniorPrice,
                                                    superPrice: item.superPrice,
                                                    ...(item.options && item.options.length ? { options: item.options } : {}),
                                                    nutrition: item.nutrition
                                                });
                                            });
                                            alert(`Successfully imported ${validItems.length} menu items!`);
                                            setShowImportModal(false);
                                            setImportWizardStep(1);
                                            setRawHeaders([]);
                                            setRawRows([]);
                                            setCsvText('');
                                            setCsvNutrition({});
                                            setCsvPhotos({});
                                            setCsvAiMsg('');
                                        }}
                                        className="flex-1 py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl uppercase text-xs tracking-wider transition-colors shadow-lg shadow-emerald-600/25 flex items-center justify-center gap-2"
                                    >
                                        🚀 Complete Import of {getMappedItems().filter(i => i.isValid).length} Items
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        )}

        {showImportChooser && (
            <div className="fixed inset-0 z-[60] bg-black/50 flex items-center justify-center p-4" onClick={() => { setShowImportChooser(false); setChooserImages([]); }}>
                <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                    <div className="px-7 pt-7 pb-5 flex items-start justify-between">
                        <div>
                            <span className="inline-block text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 rounded-full px-3 py-1 mb-2">Guided importer</span>
                            <h2 className="text-2xl font-display font-black text-stone-800">Robust Menu Uploader</h2>
                            <p className="text-sm text-stone-500 mt-1">Upload a CSV, a menu PDF, or dish photos — we route it the right way.</p>
                        </div>
                        <button onClick={() => { setShowImportChooser(false); setChooserImages([]); }} className="w-9 h-9 rounded-full bg-stone-100 hover:bg-stone-200 flex items-center justify-center shrink-0"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} className="w-4 h-4 text-stone-500"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18 18 6M6 6l12 12" /></svg></button>
                    </div>

                    <div className="px-7 pb-7">
                        {chooserImages.length > 0 ? (
                            /* Images dropped — they could be a menu to read OR dish photos. Ask. */
                            <div className="rounded-2xl border border-stone-200 p-6 text-center">
                                <p className="font-black text-stone-800">{chooserImages.length} image{chooserImages.length === 1 ? '' : 's'} ready — what are these?</p>
                                <p className="text-[13px] text-stone-500 mt-1 mb-5">Tell us how to use them.</p>
                                <div className="grid sm:grid-cols-2 gap-3">
                                    <button onClick={imagesAsMenu} className="text-left rounded-2xl border-2 border-stone-200 hover:border-brand-green hover:bg-emerald-50/40 p-4 transition-colors">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green mb-2"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" /></svg>
                                        <div className="font-black text-stone-800 text-sm">A menu to read</div>
                                        <p className="text-[12px] text-stone-500 mt-1">AI reads the menu into items you review.</p>
                                    </button>
                                    <button onClick={imagesAsPhotos} className="text-left rounded-2xl border-2 border-stone-200 hover:border-brand-green hover:bg-emerald-50/40 p-4 transition-colors">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green mb-2"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 3h16.5A1.5 1.5 0 0121.75 4.5v15A1.5 1.5 0 0120.25 21H3.75A1.5 1.5 0 012.25 19.5v-15A1.5 1.5 0 013.75 3z" /></svg>
                                        <div className="font-black text-stone-800 text-sm">Dish photos to attach</div>
                                        <p className="text-[12px] text-stone-500 mt-1">Matched to existing items by filename.</p>
                                    </button>
                                </div>
                                <button onClick={() => setChooserImages([])} className="mt-4 text-[12px] font-bold text-stone-400 hover:text-stone-600">← back</button>
                            </div>
                        ) : (
                            <>
                                {/* One drop zone — accepts CSV, PDF or images and auto-routes */}
                                <label
                                    onDragOver={e => e.preventDefault()}
                                    onDrop={e => { e.preventDefault(); routeUpload(e.dataTransfer.files); }}
                                    className="block border-2 border-dashed border-stone-300 rounded-2xl p-8 text-center cursor-pointer hover:border-brand-green hover:bg-emerald-50/40 transition-colors">
                                    <input type="file" multiple accept=".csv,application/pdf,image/*" className="hidden" onChange={e => routeUpload(e.target.files || [])} />
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} className="w-9 h-9 text-brand-green mx-auto mb-2"><path strokeLinecap="round" strokeLinejoin="round" d="M3 16.5v2.25A2.25 2.25 0 005.25 21h13.5A2.25 2.25 0 0021 18.75V16.5M16.5 7.5 12 3m0 0L7.5 7.5M12 3v13.5" /></svg>
                                    <div className="font-black text-stone-800">Drop a file here, or click to choose</div>
                                    <div className="text-[13px] text-stone-500 mt-1">CSV · menu PDF/photo · dish photos — we detect which.</div>
                                </label>

                                <div className="flex items-center gap-3 my-5"><div className="flex-1 h-px bg-stone-100" /><span className="text-[11px] font-bold text-stone-400 uppercase tracking-widest">or pick</span><div className="flex-1 h-px bg-stone-100" /></div>

                                <div className="grid sm:grid-cols-3 gap-3">
                                    <button onClick={() => { setShowImportChooser(false); setShowImportModal(true); }} className="text-left rounded-2xl border-2 border-stone-200 hover:border-brand-green hover:bg-emerald-50/40 p-4 transition-colors">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green mb-2"><path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5" /></svg>
                                        <div className="font-black text-stone-800 text-sm">CSV / spreadsheet</div>
                                        <p className="text-[12px] text-stone-500 mt-1">Map columns, then add — with AI nutrition &amp; photos.</p>
                                    </button>
                                    <button onClick={() => { setShowImportChooser(false); setShowPdfImport(true); }} className="text-left rounded-2xl border-2 border-stone-200 hover:border-brand-green hover:bg-emerald-50/40 p-4 transition-colors">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green mb-2"><path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 00-3.375-3.375h-1.5A1.125 1.125 0 0113.5 7.125v-1.5a3.375 3.375 0 00-3.375-3.375H8.25m2.25 0H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 00-9-9z" /></svg>
                                        <div className="font-black text-stone-800 text-sm">Menu PDF or photo</div>
                                        <p className="text-[12px] text-stone-500 mt-1">AI reads the menu (calendar grids too) into items.</p>
                                    </button>
                                    <button onClick={() => { setShowImportChooser(false); setShowPhotoUpload(true); }} className="text-left rounded-2xl border-2 border-stone-200 hover:border-brand-green hover:bg-emerald-50/40 p-4 transition-colors">
                                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} className="w-7 h-7 text-brand-green mb-2"><path strokeLinecap="round" strokeLinejoin="round" d="M2.25 15.75l5.159-5.159a2.25 2.25 0 013.182 0l5.159 5.159m-1.5-1.5l1.409-1.409a2.25 2.25 0 013.182 0l2.909 2.909M3.75 3h16.5A1.5 1.5 0 0121.75 4.5v15A1.5 1.5 0 0120.25 21H3.75A1.5 1.5 0 012.25 19.5v-15A1.5 1.5 0 013.75 3z" /></svg>
                                        <div className="font-black text-stone-800 text-sm">Dish photos</div>
                                        <p className="text-[12px] text-stone-500 mt-1">Matched to existing items by filename &amp; attached.</p>
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        )}

        {showPdfImport && (
            <Suspense fallback={null}>
                <MenuPdfImporter
                    menuItems={menuItems}
                    onAddMenuItem={onAddMenuItem}
                    initialFile={pdfInitialFile}
                    onClose={() => { setShowPdfImport(false); setPdfInitialFile(null); }}
                />
            </Suspense>
        )}

        {showCalendarImport && (
            <Suspense fallback={null}>
                <MenuCalendarImporter
                    menuItems={menuItems}
                    menuContext={menuContext}
                    contextLabel={menuContext === 'GLOBAL' ? 'Global Menu' : (schools.find(s => s.id === menuContext)?.name || 'this menu')}
                    defaultYear={currentPlannerMonth.getFullYear()}
                    onAddMenuItem={onAddMenuItem}
                    onUpdateSchedule={onUpdateSchedule}
                    onClose={() => setShowCalendarImport(false)}
                />
            </Suspense>
        )}

        {showPhotoUpload && (
            <Suspense fallback={null}>
                <MenuPhotoUploader
                    menuItems={menuItems}
                    onUpdateMenuItem={onUpdateMenuItem}
                    initialFiles={photoInitialFiles}
                    onClose={() => { setShowPhotoUpload(false); setPhotoInitialFiles(null); }}
                />
            </Suspense>
        )}

        {showMediaLibrary && (
            <Suspense fallback={null}>
                <MenuMediaLibrary
                    menuItems={menuItems}
                    onUpdateMenuItem={onUpdateMenuItem}
                    onClose={() => setShowMediaLibrary(false)}
                />
            </Suspense>
        )}

        {cropTarget && (
            <Suspense fallback={null}>
                <ImageCropper
                    initialSrc={cropTarget.src}
                    onSaved={(url) => cropTarget.apply(url)}
                    onClose={() => setCropTarget(null)}
                />
            </Suspense>
        )}

        {/* Beautiful Modern Pop-Up Overlay for Adjusting Credit Balance */}
        {/* Customer order management */}
        {viewingOrdersUser && (() => {
            const u = users.find(x => x.id === viewingOrdersUser.id) || viewingOrdersUser;
            const theirOrders = orders
                .filter(o => o.userId === u.id)
                .sort((a, b) => b.date.localeCompare(a.date));
            const studentName = (id: string) => u.students?.find(s => s.id === id)?.name?.split(' ')[0] || 'Student';
            return (
                <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[105] flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={() => setViewingOrdersUser(null)}>
                    <div className="bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-w-2xl w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
                        <div className="px-7 py-5 border-b border-stone-100 flex justify-between items-center">
                            <div>
                                <h3 className="text-xl font-black text-stone-800 font-display">{u.name || 'Customer'}'s Orders</h3>
                                <p className="text-xs font-medium text-stone-400">{theirOrders.length} total • Wallet ${(u.creditBalance || 0).toFixed(2)}</p>
                            </div>
                            <button onClick={() => setViewingOrdersUser(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                        </div>
                        <div className="p-5 overflow-y-auto custom-scrollbar min-h-0 space-y-3">
                            {theirOrders.length === 0 && <p className="text-center text-stone-400 font-medium py-10">No orders yet.</p>}
                            {(() => {
                                // Group by month so a customer with hundreds of orders is browsable, like History.
                                const grouped = theirOrders.reduce((acc, o) => {
                                    const d = new Date(o.date);
                                    const k = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
                                    (acc[k] = acc[k] || []).push(o);
                                    return acc;
                                }, {} as Record<string, OrderDetail[]>);
                                const monthKeys = Object.keys(grouped).sort().reverse();
                                return monthKeys.map((mk, idx) => {
                                    const monthOrders = grouped[mk];
                                    const [y, m] = mk.split('-');
                                    const monthName = new Date(parseInt(y), parseInt(m) - 1, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
                                    // Latest month opens by default; once the user toggles anything, respect their choice.
                                    const isExpanded = expandedOrderMonths.has(mk) || (expandedOrderMonths.size === 0 && idx === 0);
                                    const spend = monthOrders.reduce((a, o) => a + (o.status !== 'cancelled' ? o.totalPrice : 0), 0);
                                    return (
                                        <div key={mk} className="rounded-2xl border border-stone-100 overflow-hidden">
                                            <button onClick={() => toggleOrderMonth(mk)} className="w-full flex items-center justify-between gap-3 px-4 py-3 bg-stone-50 hover:bg-stone-100 transition-colors text-left">
                                                <div>
                                                    <p className="font-black text-stone-800 text-sm">{monthName}</p>
                                                    <p className="text-[10px] font-bold text-stone-400 uppercase tracking-widest mt-0.5">{monthOrders.length} {monthOrders.length === 1 ? 'order' : 'orders'} • ${spend.toFixed(2)}</p>
                                                </div>
                                                <span className={`w-7 h-7 rounded-full bg-white border border-stone-100 flex items-center justify-center text-stone-400 transition-transform duration-300 shrink-0 ${isExpanded ? 'rotate-180' : ''}`}>
                                                    <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                                                </span>
                                            </button>
                                            {isExpanded && (
                                                <div className="p-3 space-y-2 bg-white animate-in slide-in-from-top-2">
                                                    {monthOrders.map(o => {
                                                        const entree = menuItems.find(i => i.id === o.entreeId);
                                                        const isCancelled = o.status === 'cancelled';
                                                        return (
                                                            <div key={o.id} className={`flex items-center gap-3 p-3 rounded-2xl border ${isCancelled ? 'bg-stone-50 border-stone-100 opacity-70' : 'bg-white border-stone-100'}`}>
                                                                <div className="w-12 h-12 rounded-xl bg-stone-50 border border-stone-100 flex flex-col items-center justify-center shrink-0">
                                                                    <span className="text-[8px] font-black uppercase text-stone-400">{new Date(o.date).toLocaleDateString('en-US', { month: 'short' })}</span>
                                                                    <span className="text-base font-black text-stone-700 leading-none">{new Date(o.date).getDate()}</span>
                                                                </div>
                                                                <div className="min-w-0 flex-1">
                                                                    <div className="flex items-center gap-1.5 flex-wrap">
                                                                        <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-orange-100 text-orange-600 uppercase">{studentName(o.studentId)}</span>
                                                                        <span className={`font-bold text-sm truncate ${isCancelled ? 'line-through text-stone-400' : 'text-stone-800'}`}>{o.entreeName || entree?.name || 'Meal'}</span>
                                                                    </div>
                                                                    <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-wide text-stone-400 mt-0.5">
                                                                        <span>{o.portionSize}</span><span>•</span>
                                                                        <span className={isCancelled ? 'text-rose-400' : o.status === 'confirmed' ? 'text-emerald-500' : 'text-orange-500'}>{o.status}</span>
                                                                        {o.subscription && <><span>•</span><span className="text-indigo-500">Tots Club</span></>}
                                                                    </div>
                                                                </div>
                                                                <div className="flex flex-col items-end gap-1.5 shrink-0">
                                                                    <span className={`font-black text-sm ${isCancelled ? 'text-stone-400 line-through' : 'text-stone-800'}`}>${o.totalPrice.toFixed(2)}</span>
                                                                    {!isCancelled && (
                                                                        <button onClick={() => adminCancelOrder(o)} className="text-[9px] font-black uppercase tracking-wider text-stone-400 hover:text-white bg-stone-100 hover:bg-brand-red px-2 py-1 rounded-full transition-colors">
                                                                            {o.status === 'confirmed' ? 'Cancel + Refund' : 'Cancel'}
                                                                        </button>
                                                                    )}
                                                                    {isCancelled && (o.refundAmount ?? 0) > 0 && (
                                                                        <span className="text-[9px] font-bold text-emerald-600">+${(o.refundAmount ?? 0).toFixed(2)} credited</span>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            )}
                                        </div>
                                    );
                                });
                            })()}
                        </div>
                    </div>
                </div>
            );
        })()}

        {/* School meal-standard (Halal / Kosher) manager */}
        {dietSchool && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="px-7 py-5 border-b border-stone-100 flex justify-between items-center">
                        <div>
                            <h3 className="text-xl font-black text-stone-800 font-display">Meal Standard</h3>
                            <p className="text-xs text-stone-400 font-medium">{dietSchool.schoolName || dietSchool.name}</p>
                        </div>
                        <button onClick={() => setDietSchool(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    </div>
                    <div className="p-7 space-y-4">
                        <p className="text-sm text-stone-500 font-medium">Certify that <b>every meal</b> served to this school meets a standard. Parents will see a trust badge throughout their portal. Leave all off if not certified.</p>
                        <div className="flex flex-col gap-2">
                            {MEAL_STANDARDS.map(std => {
                                const on = dietSel.includes(std);
                                return (
                                    <label key={std} className={`flex items-center justify-between px-4 py-3 rounded-2xl border-2 cursor-pointer transition-all ${on ? 'border-emerald-400 bg-emerald-50' : 'border-stone-100 bg-stone-50 hover:border-stone-200'}`}>
                                        <span className="font-black text-stone-800 flex items-center gap-2">🛡️ {std}</span>
                                        <input type="checkbox" checked={on} onChange={() => setDietSel(prev => on ? prev.filter(x => x !== std) : [...prev, std])} className="w-5 h-5 accent-emerald-500" />
                                    </label>
                                );
                            })}
                        </div>

                        {/* Contracted flat per-meal rate (e.g. low-income / family-style schools) */}
                        <div className="pt-4 border-t border-stone-100">
                            <label className="text-sm font-black text-stone-800 flex items-center gap-2">💵 Flat meal rate</label>
                            <p className="text-xs text-stone-500 font-medium mt-1 mb-2">Bills this school’s <b>bulk orders</b> a flat price per meal (one entrée + sides/drink) instead of per item — any portion. Emergency meals still bill normally. Leave blank for standard per-item pricing. <b>Does not affect parent orders.</b></p>
                            <div className="relative w-40">
                                <span className="absolute left-3 top-1/2 -translate-y-1/2 font-black text-stone-400">$</span>
                                <input type="number" step="0.01" min="0" placeholder="—" value={dietFlatPrice} onChange={e => setDietFlatPrice(e.target.value)} className="w-full bg-stone-50 border-2 border-stone-100 rounded-xl py-2.5 pl-7 pr-3 font-black text-stone-800 focus:border-emerald-400 focus:ring-0 outline-none" />
                            </div>
                        </div>

                        {/* School rebate / commission — % of this school's confirmed revenue it earns */}
                        <div className="pt-4 border-t border-stone-100">
                            <label className="text-sm font-black text-stone-800 flex items-center gap-2">🤝 School rebate</label>
                            <p className="text-xs text-stone-500 font-medium mt-1 mb-2">Commission this school earns — a <b>percentage of its confirmed order revenue</b> (parent + bulk). For host schools that take a cut for bringing business. Leave blank for none. See <b>Finance → Payouts</b> for what’s owed.</p>
                            <div className="relative w-40">
                                <input type="number" step="0.1" min="0" max="100" placeholder="—" value={dietRebate} onChange={e => setDietRebate(e.target.value)} className="w-full bg-stone-50 border-2 border-stone-100 rounded-xl py-2.5 pl-3 pr-8 font-black text-stone-800 focus:border-emerald-400 focus:ring-0 outline-none" />
                                <span className="absolute right-3 top-1/2 -translate-y-1/2 font-black text-stone-400">%</span>
                            </div>
                        </div>
                    </div>
                    <div className="px-7 py-5 border-t border-stone-100 flex gap-3">
                        <button onClick={() => setDietSchool(null)} className="flex-1 py-3 bg-stone-100 hover:bg-stone-200 text-stone-600 font-black rounded-xl uppercase text-xs tracking-widest transition-colors">Cancel</button>
                        <button onClick={saveDietStandard} className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-black rounded-xl uppercase text-xs tracking-widest shadow-lg shadow-emerald-500/20 transition-colors">Save</button>
                    </div>
                </div>
            </div>
        )}

        {/* School billing-method manager (how they pay at checkout) */}
        {billingSchool && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200">
                    <div className="px-7 py-5 border-b border-stone-100 flex justify-between items-center">
                        <div>
                            <h3 className="text-xl font-black text-stone-800 font-display">Billing Method</h3>
                            <p className="text-xs text-stone-400 font-medium">{billingSchool.schoolName || billingSchool.name}</p>
                        </div>
                        <button onClick={() => setBillingSchool(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    </div>
                    <div className="p-7 space-y-3">
                        <p className="text-sm text-stone-500 font-medium">How this school pays at checkout for bulk orders. Stripe can't pre-select a method when two are shown, so choose <b>Bank only</b> to force ACH (≈$5 cap vs ~2.9% on card).</p>
                        {([
                            { id: 'bank', label: '🏦 Bank only (ACH)', sub: 'Cheapest — forces pay-by-bank, no card option' },
                            { id: 'card', label: '💳 Card only', sub: 'For schools that pay with a card on file' },
                            { id: 'both', label: '🔀 Both', sub: 'Offer card + bank; the school chooses' },
                        ] as { id: 'card' | 'bank' | 'both'; label: string; sub: string }[]).map(opt => {
                            const on = billingSel === opt.id;
                            return (
                                <label key={opt.id} className={`flex items-center justify-between px-4 py-3 rounded-2xl border-2 cursor-pointer transition-all ${on ? 'border-emerald-400 bg-emerald-50' : 'border-stone-100 bg-stone-50 hover:border-stone-200'}`}>
                                    <span className="flex flex-col">
                                        <span className="font-black text-stone-800">{opt.label}</span>
                                        <span className="text-[11px] font-medium text-stone-400">{opt.sub}</span>
                                    </span>
                                    <input type="radio" name="billingMethod" checked={on} onChange={() => setBillingSel(opt.id)} className="w-5 h-5 accent-emerald-500 shrink-0" />
                                </label>
                            );
                        })}

                        {/* Pay-by-check (invoice / Net 30) — independent of the method above */}
                        <label className={`flex items-center justify-between px-4 py-3 rounded-2xl border-2 cursor-pointer transition-all mt-1 ${billingAllowCheck ? 'border-emerald-400 bg-emerald-50' : 'border-stone-100 bg-stone-50 hover:border-stone-200'}`}>
                            <span className="flex flex-col">
                                <span className="font-black text-stone-800">🧾 Allow pay by check</span>
                                <span className="text-[11px] font-medium text-stone-400">Adds an invoice (Net 30) option at checkout — order is made now, billed on terms</span>
                            </span>
                            <button type="button" onClick={() => setBillingAllowCheck(v => !v)} className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${billingAllowCheck ? 'bg-emerald-500' : 'bg-stone-300'}`}>
                                <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-transform ${billingAllowCheck ? 'translate-x-5' : ''}`} />
                            </button>
                        </label>

                        {/* Card on file → auto-charge at month end */}
                        <div className="rounded-2xl border border-stone-100 bg-stone-50 p-4 space-y-3">
                            <div className="flex items-center justify-between gap-3">
                                <div className="min-w-0">
                                    <p className="font-black text-stone-800">💳 Card on file</p>
                                    <p className="text-[11px] font-medium text-stone-400">{cardInfo?.cardOnFile ? `${(cardInfo.cardBrand || 'card').toUpperCase()} •••• ${cardInfo.cardLast4 || '••••'} saved` : 'No card saved yet'}</p>
                                </div>
                                {cardInfo?.cardOnFile && <span className="shrink-0 text-[10px] font-black uppercase tracking-wide text-emerald-700 bg-emerald-50 border border-emerald-100 px-2 py-1 rounded-lg">On file ✓</span>}
                            </div>
                            <div className="flex flex-wrap gap-2">
                                <button type="button" onClick={getCardLink} disabled={!!cardBusy} className="px-3 py-2 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors disabled:opacity-40">{cardBusy === 'link' ? '…' : (cardInfo?.cardOnFile ? 'Replace card' : 'Get card link')}</button>
                                <button type="button" onClick={syncCard} disabled={!!cardBusy} className="px-3 py-2 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-600 hover:border-stone-800 transition-colors disabled:opacity-40">{cardBusy === 'sync' ? '…' : '↻ Refresh card'}</button>
                                {cardInfo?.cardOnFile && <button type="button" onClick={removeCard} disabled={!!cardBusy} className="px-3 py-2 bg-white border border-stone-200 rounded-xl text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-brand-red hover:border-rose-200 transition-colors disabled:opacity-40">Remove</button>}
                            </div>
                            <label className={`flex items-center justify-between px-4 py-3 rounded-2xl border-2 transition-all ${!cardInfo?.cardOnFile ? 'border-stone-100 bg-white opacity-50 cursor-not-allowed' : billingAutoCharge ? 'border-emerald-400 bg-emerald-50 cursor-pointer' : 'border-stone-100 bg-white hover:border-stone-200 cursor-pointer'}`}>
                                <span className="min-w-0">
                                    <span className="font-black text-stone-800">Auto-charge monthly</span>
                                    <span className="block text-[11px] font-medium text-stone-400">On the 1st, charge this card for the prior month's confirmed orders</span>
                                </span>
                                <button type="button" disabled={!cardInfo?.cardOnFile} onClick={() => setBillingAutoCharge(v => !v)} className={`w-11 h-6 rounded-full transition-colors relative shrink-0 disabled:opacity-50 ${billingAutoCharge && cardInfo?.cardOnFile ? 'bg-emerald-500' : 'bg-stone-300'}`}>
                                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full transition-transform ${billingAutoCharge && cardInfo?.cardOnFile ? 'translate-x-5' : ''}`} />
                                </button>
                            </label>
                            {cardMsg && <p className={`text-[11px] font-bold ${cardMsg.startsWith('✓') ? 'text-emerald-600' : 'text-stone-500'}`}>{cardMsg}</p>}
                        </div>
                    </div>
                    <div className="px-7 py-5 border-t border-stone-100 flex gap-3">
                        <button onClick={() => setBillingSchool(null)} className="flex-1 py-3 bg-stone-100 hover:bg-stone-200 text-stone-600 font-black rounded-xl uppercase text-xs tracking-widest transition-colors">Cancel</button>
                        <button onClick={saveBilling} className="flex-1 py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-black rounded-xl uppercase text-xs tracking-widest shadow-lg shadow-emerald-500/20 transition-colors">Save</button>
                    </div>
                </div>
            </div>
        )}

        {/* Free (comped) membership manager */}
        {membershipUser && (() => {
            const u = users.find(x => x.id === membershipUser.id) || membershipUser;
            const fmt = (d?: string) => d ? new Date(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
            return (
                <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[105] flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={() => setMembershipUser(null)}>
                    <div className="bg-white rounded-[2rem] shadow-2xl border border-stone-100 max-w-lg w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
                        <div className="px-7 py-5 border-b border-stone-100 flex justify-between items-center">
                            <div>
                                <h3 className="text-xl font-black text-stone-800 font-display">Tots Club Membership</h3>
                                <p className="text-xs font-medium text-stone-400">{u.name || 'Customer'} — grant or remove a free membership per child</p>
                            </div>
                            <button onClick={() => setMembershipUser(null)} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                        </div>
                        <div className="p-5 overflow-y-auto custom-scrollbar min-h-0 space-y-2">
                            {(u.students || []).length === 0 && <p className="text-center text-stone-400 font-medium py-8">This account has no children yet.</p>}
                            {(u.students || []).map(s => {
                                const active = s.subscription?.status === 'active';
                                return (
                                    <div key={s.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl border border-stone-100 bg-white">
                                        <div className="min-w-0">
                                            <p className="font-black text-stone-800 text-sm flex items-center gap-1.5">{active && <span className="text-amber-500">★</span>}{s.name || 'Student'}</p>
                                            <p className="text-[11px] text-stone-400 font-bold uppercase tracking-wide">{active ? `Member${s.subscription?.renewsAt ? ' · renews ' + fmt(s.subscription.renewsAt) : ''}` : 'No membership'}</p>
                                        </div>
                                        {active ? (
                                            <button onClick={() => setStudentMembership(u, s.id, false)} className="px-3 py-1.5 bg-white border border-stone-200 text-stone-500 rounded-lg text-[10px] font-black uppercase tracking-wide hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-colors">Remove</button>
                                        ) : (
                                            <button onClick={() => setStudentMembership(u, s.id, true)} className="px-3 py-1.5 bg-brand-red text-white rounded-lg text-[10px] font-black uppercase tracking-wide hover:bg-red-600 transition-colors">Grant free</button>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        <div className="px-7 py-4 border-t border-stone-100">
                            <p className="text-[11px] text-stone-400 font-medium leading-snug">Comped membership — no Stripe billing. It covers every lunch; the parent still picks each meal and checks out, with covered meals totaling $0.</p>
                        </div>
                    </div>
                </div>
            );
        })()}

        {showCreditModal && selectedUserForCredit && (
            <div className="fixed inset-0 bg-stone-900/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 animate-in fade-in duration-200">
                <div className="bg-white rounded-[2.5rem] shadow-2xl border border-stone-100 max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200 flex flex-col p-8">
                    <div className="flex justify-between items-start mb-6">
                        <div>
                            <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-full">Adjust Credit</span>
                            <h3 className="text-2xl font-black text-stone-800 font-display mt-2">Adjust User Credit</h3>
                        </div>
                        <button onClick={() => { setShowCreditModal(false); setSelectedUserForCredit(null); setCreditAdjustmentAmount(''); }} className="w-8 h-8 rounded-full bg-stone-50 hover:bg-stone-100 text-stone-400 flex items-center justify-center transition-colors">✕</button>
                    </div>

                    <form onSubmit={handleSaveCreditAdjustment} className="space-y-6">
                        <div className="bg-stone-50 rounded-2xl p-4 border border-stone-100 space-y-2">
                            <div className="flex justify-between text-xs">
                                <span className="font-bold text-stone-400 uppercase">User Name</span>
                                <span className="font-extrabold text-stone-800">{selectedUserForCredit.name || 'Unknown'}</span>
                            </div>
                            <div className="flex justify-between text-xs">
                                <span className="font-bold text-stone-400 uppercase">Email</span>
                                <span className="font-bold text-stone-600 truncate max-w-[200px]">{selectedUserForCredit.email}</span>
                            </div>
                            <div className="flex justify-between text-xs border-t border-stone-200/60 pt-2">
                                <span className="font-bold text-stone-400 uppercase">Current Balance</span>
                                <span className="font-black text-stone-850 font-mono">${(selectedUserForCredit.creditBalance || 0).toFixed(2)}</span>
                            </div>
                        </div>

                        <div>
                            <label className="text-[10px] font-black text-stone-400 uppercase tracking-widest ml-1 mb-2 block">Adjustment Amount ($)</label>
                            <input 
                                required 
                                type="number"
                                step="0.01"
                                placeholder="e.g. 50.00 or -20.00" 
                                value={creditAdjustmentAmount} 
                                onChange={e => setCreditAdjustmentAmount(e.target.value)} 
                                className="w-full bg-stone-50 border border-stone-200 rounded-2xl py-3.5 px-4 font-mono font-bold text-stone-800 text-sm focus:ring-2 focus:ring-stone-200 focus:bg-white outline-none transition-all" 
                            />
                            <p className="text-[10px] text-stone-400 font-bold mt-1.5 ml-1">
                                Enter positive value to add, or negative value to deduct.
                            </p>
                        </div>

                        {/* Quick Presets row */}
                        <div className="flex flex-wrap gap-2">
                            {[10, 20, 50, 100].map(val => (
                                <button
                                    key={val}
                                    type="button"
                                    onClick={() => setCreditAdjustmentAmount(val.toString())}
                                    className="px-3 py-1.5 bg-stone-50 hover:bg-stone-100 border border-stone-200/60 rounded-xl text-xs font-bold text-stone-600 transition-all hover:scale-105"
                                >
                                    +${val}
                                </button>
                            ))}
                            {[-10, -20, -50].map(val => (
                                <button
                                    key={val}
                                    type="button"
                                    onClick={() => setCreditAdjustmentAmount(val.toString())}
                                    className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 border border-rose-100 rounded-xl text-xs font-bold text-rose-600 transition-all hover:scale-105"
                                >
                                    -${Math.abs(val)}
                                </button>
                            ))}
                        </div>

                        <div className="flex gap-3 pt-4">
                            <button 
                                type="button" 
                                onClick={() => { setShowCreditModal(false); setSelectedUserForCredit(null); setCreditAdjustmentAmount(''); }} 
                                className="flex-1 py-3.5 bg-stone-100 hover:bg-stone-200 text-stone-600 font-bold rounded-2xl uppercase text-xs transition-colors"
                            >
                                Cancel
                            </button>
                            <button 
                                type="submit"
                                disabled={!creditAdjustmentAmount.trim() || isNaN(parseFloat(creditAdjustmentAmount))}
                                className="flex-1 py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-2xl uppercase text-xs tracking-wider transition-colors shadow-lg shadow-emerald-600/20"
                            >
                                Confirm
                            </button>
                        </div>
                    </form>
                </div>
            </div>
        )}
    </div>
  );
};

