import React, { useEffect, useRef, useState } from 'react';
import { Role, User } from '../types';

// AnyChat "unified widget" embed (Settings → Widgets → Unified widget embed link).
// We host it inside our OWN toggle panel rather than loading AnyChat's floating
// launcher, so the chat bubble lives in the header next to the 🔔 and we control
// when it opens. To rotate widgets, just swap this URL.
const ANYCHAT_EMBED_URL = 'https://api.anychat.one/uw/embed/856fabaa-7fdb-396c-a65a-7c73b6d6accb';

interface SupportChatProps {
  user: User;
  userRole: Role;
}

// Live-support chat bubble. Only parents and schools get it; staff/admin handle
// support from the AnyChat dashboard, not the in-app widget.
const SupportChat: React.FC<SupportChatProps> = ({ userRole }) => {
  const [open, setOpen] = useState(false);
  // Lazy: the iframe mounts on first open and then STAYS mounted (just hidden when
  // closed) so the conversation/history survives reopening and SPA navigation.
  const [loaded, setLoaded] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  const enabled = userRole === Role.PARENT || userRole === Role.SCHOOL_ADMIN;

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (panelRef.current?.contains(t) || btnRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  if (!enabled) return null;

  const toggle = () => { setLoaded(true); setOpen(o => !o); };

  return (
    <div className="relative">
      <button
        ref={btnRef}
        onClick={toggle}
        title="Chat with us"
        aria-label="Chat with support"
        className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition-colors ${open ? 'bg-emerald-500 text-white' : 'bg-stone-100 hover:bg-stone-200 dark:bg-stone-700 dark:hover:bg-stone-600 text-stone-600 dark:text-stone-200'}`}
      >
        <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" d="M8 12h.01M12 12h.01M16 12h.01M21 12c0 4.418-4.03 8-9 8a9.86 9.86 0 01-4-.84L3 20l1.05-3.15A7.6 7.6 0 013 12c0-4.418 4.03-8 9-8s9 3.582 9 8z" />
        </svg>
      </button>

      {/* Chat panel — hosts the AnyChat embed. Mounted once opened, hidden (not
          unmounted) when closed so the session persists. */}
      {loaded && (
        <div
          ref={panelRef}
          className={`absolute right-0 top-full mt-3 w-[min(92vw,384px)] h-[min(72vh,580px)] bg-white dark:bg-stone-800 rounded-3xl shadow-2xl border border-stone-200 dark:border-stone-700 z-[60] overflow-hidden flex flex-col ${open ? 'block animate-in fade-in zoom-in-95 duration-200' : 'hidden'}`}
        >
          <div className="flex items-center justify-between px-4 py-2.5 bg-emerald-500 text-white shrink-0">
            <span className="font-black text-sm font-display flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-white/90" /> Chat with us
            </span>
            <button onClick={() => setOpen(false)} aria-label="Close chat" className="w-7 h-7 rounded-lg hover:bg-white/20 flex items-center justify-center transition-colors">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
          <iframe
            src={ANYCHAT_EMBED_URL}
            title="Support chat"
            className="w-full flex-1 border-0"
            allow="microphone; camera; clipboard-write; autoplay; fullscreen"
          />
        </div>
      )}
    </div>
  );
};

export default SupportChat;
