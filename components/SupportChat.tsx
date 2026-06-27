import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Role, User } from '../types';
import MessageReactions from './MessageReactions';
import ChatText from './ChatText';
import MascotEmojiPicker from './MascotEmojiPicker';
import logo from '../src/assets/images/Webp.svg';
import {
  ChatMessage,
  Conversation,
  subscribeConversation,
  subscribeMessages,
  sendUserMessage,
  notifyStaffNewMessage,
  markUserRead,
  hasUnreadForUser,
  uploadChatImage,
  toggleReaction,
  setCsat,
  setTyping,
  isTyping,
} from '../services/chatService';

interface SupportChatProps {
  user: User;
  userRole: Role;
}

const timeOf = (iso?: string) => {
  if (!iso) return '';
  try { return new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }); }
  catch { return ''; }
};

// Native, in-app support chat (Firestore-backed). Only parents and schools get the
// bubble; staff reply from the Admin Panel's Support inbox.
const SupportChat: React.FC<SupportChatProps> = ({ user, userRole }) => {
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);   // lazy: subscribe to messages after first open
  const [conv, setConv] = useState<Conversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [msgLimit, setMsgLimit] = useState(30);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [showEmoji, setShowEmoji] = useState(false);
  const [now, setNow] = useState(Date.now());
  const endRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastTypeRef = useRef(0);

  const enabled = (userRole === Role.PARENT || userRole === Role.SCHOOL_ADMIN) && !!user?.id;
  const unread = hasUnreadForUser(conv);

  // Lightweight: always watch the conversation doc so the unread dot stays live.
  useEffect(() => {
    if (!enabled) return;
    const unsub = subscribeConversation(user.id, setConv);
    return () => unsub();
  }, [enabled, user?.id]);

  // Messages load once the chat is opened — only the most recent `msgLimit` (raise it
  // with "Load earlier") so a long history doesn't all render at once.
  useEffect(() => {
    if (!enabled || !loaded) return;
    const unsub = subscribeMessages(user.id, msgLimit, setMessages);
    return () => unsub();
  }, [enabled, loaded, user?.id, msgLimit]);

  // Non-modal on desktop (the page stays usable, like Facebook chat) — so NO outside-
  // click close and NO scroll lock there. On mobile the chat is full-screen, so lock
  // background scroll. Escape closes either way.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 640;
    const prevOverflow = document.body.style.overflow;
    if (isMobile) document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      if (isMobile) document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  // Open the chat when a notification deep-links to it; if the event carries a message
  // (e.g. an allergy-safe meal request), open and auto-send it.
  useEffect(() => {
    const openIt = (e: Event) => {
      setLoaded(true); setOpen(true);
      if (!enabled) return;
      const msg = (e as CustomEvent)?.detail?.message;
      if (msg && typeof msg === 'string') {
        sendUserMessage(user, msg).then(() => notifyStaffNewMessage(msg)).catch(() => {});
      }
    };
    window.addEventListener('catertots:open-support-chat', openIt);
    return () => window.removeEventListener('catertots:open-support-chat', openIt);
  }, [enabled, user]);

  // Tick while open so the "typing…" indicator self-clears.
  useEffect(() => {
    if (!open) return;
    const id = setInterval(() => setNow(Date.now()), 2000);
    return () => clearInterval(id);
  }, [open]);

  const onChangeText = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setText(e.target.value);
    const t = Date.now();
    if (t - lastTypeRef.current > 2500) { lastTypeRef.current = t; setTyping(user.id, 'user'); }
  };

  // Scroll to the bottom on open and when a NEW message arrives (tracked by the last
  // message id) — NOT when "Load earlier" prepends older ones. Also mark read.
  const lastMsgId = messages[messages.length - 1]?.id;
  useEffect(() => {
    if (!open) return;
    endRef.current?.scrollIntoView({ block: 'end' });
    if (unread) markUserRead(user.id);
  }, [open, lastMsgId, unread, user?.id]);

  if (!enabled) return null;

  const toggle = () => { setLoaded(true); setOpen(o => !o); };

  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setText('');
    try {
      await sendUserMessage(user, body);
      notifyStaffNewMessage(body); // best-effort staff alert; don't block the UI
    }
    catch (e) { console.warn('send failed', e); setText(body); }
    finally { setSending(false); }
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
  };

  const onPickImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/') || uploadingImg) return;
    setUploadingImg(true);
    try {
      const url = await uploadChatImage(user.id, file);
      await sendUserMessage(user, '', url);
      notifyStaffNewMessage('📷 Photo');
    } catch (err) { console.warn('image upload failed', err); alert('Could not send that image. Please try again.'); }
    finally { setUploadingImg(false); }
  };

  return (
    <>
      <button
        onClick={toggle}
        title="Chat with us"
        aria-label="Chat with support"
        className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-colors ${open ? 'bg-brand-green text-white' : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-200'}`}
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 01-4-.84L3 20l1.05-3.15A7.6 7.6 0 013 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
        {!open && unread && (
          <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-brand-red rounded-full border-2 border-white dark:border-stone-800 shadow-sm" />
        )}
      </button>

      {/* Rendered through a PORTAL to document.body so the fixed panel isn't clipped by
          the header's backdrop-blur. NON-MODAL on desktop: the wrapper is click-through
          (pointer-events-none) so the page stays usable beside the docked chat; the panel
          re-enables pointer events. Full-screen on mobile, right-side drawer on desktop. */}
      {loaded && createPortal(
        <div className={`fixed inset-0 z-[2000] pointer-events-none ${open ? 'block' : 'hidden'}`}>
          <div
            className="pointer-events-auto absolute inset-0 sm:inset-y-4 sm:right-4 sm:left-auto sm:w-[384px] sm:max-w-[92vw] bg-[#FFFCF4] dark:bg-stone-800 sm:rounded-[1.75rem] shadow-2xl ring-1 ring-black/5 overflow-hidden flex flex-col animate-in fade-in sm:slide-in-from-right-6 duration-200"
          >
            {/* Header — branded */}
            <div className="flex items-center justify-between px-4 py-3 bg-gradient-to-r from-brand-greenDark to-brand-green text-white shrink-0">
              <div className="flex items-center gap-2.5 min-w-0">
                <img src={logo} alt="CaterTots" className="w-9 h-9 rounded-full bg-white p-0.5 object-contain shrink-0" referrerPolicy="no-referrer" />
                <div className="min-w-0">
                  <p className="font-black text-sm font-display leading-tight">CaterTots Support</p>
                  <p className="text-[11px] text-brand-limeLight font-bold leading-tight">Healthy school lunches, sorted 🍎</p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {(userRole === Role.PARENT || userRole === Role.SCHOOL_ADMIN) && (
                  <button
                    onClick={() => { window.dispatchEvent(new CustomEvent('catertots:open-help')); setOpen(false); }}
                    aria-label="Help & tutorials"
                    title="Help & tutorials"
                    className="w-8 h-8 rounded-lg hover:bg-white/20 flex items-center justify-center transition-colors"
                  >
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8.228 9c.549-1.165 2.03-2 3.772-2 2.21 0 4 1.343 4 3 0 1.4-1.278 2.575-3.006 2.907-.542.104-.994.54-.994 1.093m0 3h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z" /></svg>
                  </button>
                )}
                <button onClick={() => setOpen(false)} aria-label="Close chat" className="w-8 h-8 rounded-lg hover:bg-white/20 flex items-center justify-center transition-colors">
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
                </button>
              </div>
            </div>

            {/* Messages */}
            <div className="flex-1 overflow-y-auto px-4 py-4 space-y-3 bg-transparent dark:bg-stone-900/40">
              {messages.length >= msgLimit && (
                <div className="text-center">
                  <button onClick={() => setMsgLimit(l => l + 30)} className="text-[11px] font-black uppercase tracking-wide text-stone-400 hover:text-stone-600 px-3 py-1.5">Load earlier</button>
                </div>
              )}
              {messages.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6">
                  <div className="text-4xl mb-3">👋</div>
                  <p className="font-black text-stone-700 dark:text-stone-200">How can we help?</p>
                  <p className="text-sm text-stone-400 font-medium mt-1">Ask about an order, a menu item, allergies, billing — anything. Send a message and our team will get back to you.</p>
                </div>
              ) : (
                messages.map(m => {
                  const mine = m.senderRole === 'user';
                  return (
                    <div key={m.id} className={`group flex flex-col ${mine ? 'items-end' : 'items-start'}`}>
                      {!mine && (
                        <span className="flex items-center gap-1.5 mb-1 ml-1">
                          {m.senderAvatar
                            ? <img src={m.senderAvatar} alt="" className="w-5 h-5 rounded-full object-cover" />
                            : <span className="w-5 h-5 rounded-full bg-brand-green text-white text-[9px] font-black flex items-center justify-center">{(m.senderName || 'S').charAt(0)}</span>}
                          <span className="text-[10px] font-black uppercase tracking-wide text-stone-400">{m.senderName || 'Support'}</span>
                        </span>
                      )}
                      <div className={`max-w-[80%] overflow-hidden rounded-2xl shadow-sm ${mine ? 'bg-brand-green text-white rounded-br-md' : 'bg-white dark:bg-stone-700 text-stone-800 dark:text-stone-100 border border-stone-100 dark:border-stone-600 rounded-bl-md'}`}>
                        {m.imageUrl && (
                          <a href={m.imageUrl} target="_blank" rel="noreferrer" className="block">
                            <img src={m.imageUrl} loading="lazy" alt="attachment" className="max-h-64 w-full object-cover" />
                          </a>
                        )}
                        {m.text && <div className="px-3.5 py-2.5 text-sm font-medium leading-snug whitespace-pre-wrap break-words"><ChatText text={m.text} /></div>}
                        {m.card?.kind === 'prepared' && (
                          <button
                            onClick={() => { window.dispatchEvent(new CustomEvent('catertots:open-prepared-day', { detail: { date: m.card!.date, studentId: m.card!.studentId } })); setOpen(false); }}
                            className="m-2 mt-0 flex items-center gap-3 rounded-2xl bg-emerald-50 border-2 border-brand-green px-3.5 py-3 text-left hover:bg-emerald-100 transition-colors w-[calc(100%-1rem)]"
                          >
                            <span className="text-2xl shrink-0">🍎</span>
                            <span className="min-w-0 flex-1">
                              <span className="block font-black text-brand-greenDark text-sm leading-tight truncate">{m.card.title}</span>
                              <span className="block text-[11px] font-bold text-emerald-700">{m.card.subtitle} · tap to choose &amp; check out</span>
                            </span>
                            <span className="text-brand-green text-lg shrink-0">→</span>
                          </button>
                        )}
                      </div>
                      <div className="max-w-[80%]"><MessageReactions reactions={m.reactions} myId={user.id} align={mine ? 'right' : 'left'} onToggle={(emoji, has) => toggleReaction(user.id, m.id, emoji, user.id, has)} /></div>
                      <span className="text-[10px] text-stone-300 dark:text-stone-500 font-bold mt-1 mx-1">{timeOf(m.createdAt)}</span>
                    </div>
                  );
                })
              )}
              {conv?.status === 'closed' && !conv?.csat && messages.length > 0 && (
                <div className="bg-white dark:bg-stone-700 border border-stone-200 dark:border-stone-600 rounded-2xl p-4 text-center">
                  <p className="text-xs font-bold text-stone-600 dark:text-stone-200 mb-2.5">How was our support?</p>
                  <div className="flex justify-center gap-3">
                    <button onClick={() => setCsat(user.id, 'up')} className="w-12 h-12 rounded-full bg-stone-100 dark:bg-stone-600 hover:bg-emerald-100 text-2xl transition-colors">👍</button>
                    <button onClick={() => setCsat(user.id, 'down')} className="w-12 h-12 rounded-full bg-stone-100 dark:bg-stone-600 hover:bg-rose-100 text-2xl transition-colors">👎</button>
                  </div>
                </div>
              )}
              {conv?.csat && <p className="text-center text-xs text-stone-400 font-bold">Thanks for the feedback! {conv.csat === 'up' ? '👍' : '👎'}</p>}
              {isTyping(conv?.staffTypingAt, now) && (
                <div className="flex items-start">
                  <div className="bg-white dark:bg-stone-700 border border-stone-100 dark:border-stone-600 rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm font-medium text-stone-400">Support is typing…</div>
                </div>
              )}
              <div ref={endRef} />
            </div>

            {/* Composer */}
            <div className="relative border-t border-stone-100 dark:border-stone-700 p-3 bg-white dark:bg-stone-800 shrink-0">
              {showEmoji && <MascotEmojiPicker onPick={(id) => setText(t => `${t}${t && !t.endsWith(' ') ? ' ' : ''}:ct-${id}: `)} onClose={() => setShowEmoji(false)} />}
              <div className="flex items-end gap-2">
                <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={onPickImage} />
                <button
                  onClick={() => setShowEmoji(s => !s)}
                  aria-label="Mascot emoji"
                  title="CaterTots emoji"
                  className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center transition-colors ${showEmoji ? 'bg-brand-green text-white' : 'bg-stone-100 dark:bg-stone-700 text-stone-500 dark:text-stone-300 hover:bg-stone-200 dark:hover:bg-stone-600'}`}
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path strokeLinecap="round" d="M9 10h.01M15 10h.01M9 15c.8.7 1.9 1 3 1s2.2-.3 3-1" /></svg>
                </button>
                <button
                  onClick={() => fileRef.current?.click()}
                  disabled={uploadingImg}
                  aria-label="Attach image"
                  title="Attach image"
                  className="w-11 h-11 shrink-0 rounded-2xl bg-stone-100 dark:bg-stone-700 text-stone-500 dark:text-stone-300 flex items-center justify-center hover:bg-stone-200 dark:hover:bg-stone-600 transition-colors disabled:opacity-40"
                >
                  {uploadingImg
                    ? <svg className="w-5 h-5 animate-spin" fill="none" viewBox="0 0 24 24"><circle className="opacity-20" cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="3" /><path className="opacity-90" d="M21 12a9 9 0 00-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>
                    : <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14M4 6h16v12H4V6z" /></svg>}
                </button>
                <textarea
                  value={text}
                  onChange={onChangeText}
                  onKeyDown={onKeyDown}
                  rows={1}
                  placeholder="Type a message…"
                  className="flex-1 resize-none max-h-28 bg-stone-100 dark:bg-stone-700 rounded-2xl px-4 py-2.5 text-base font-medium text-stone-800 dark:text-stone-100 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-lime outline-none"
                />
                <button
                  onClick={send}
                  disabled={!text.trim() || sending}
                  aria-label="Send"
                  className="w-11 h-11 shrink-0 rounded-2xl bg-brand-green text-white flex items-center justify-center hover:bg-brand-greenDark transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M13 6l6 6-6 6" /></svg>
                </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
};

export default SupportChat;
