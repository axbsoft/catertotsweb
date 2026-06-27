import React, { useEffect, useState } from 'react';
import Mascot from './Mascot';

// A small, dismissible "Install the app" banner. On Android/desktop Chrome it uses
// the native beforeinstallprompt flow; on iOS (which has no such event) it shows a
// short "Add to Home Screen" hint. Hidden once installed or recently dismissed.
const DISMISS_KEY = 'ct_install_dismissed';
const DISMISS_DAYS = 14;

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;

const recentlyDismissed = () => {
  try {
    const ts = Number(localStorage.getItem(DISMISS_KEY) || 0);
    return ts && Date.now() - ts < DISMISS_DAYS * 86400000;
  } catch { return false; }
};

const InstallPrompt: React.FC = () => {
  const [deferred, setDeferred] = useState<any>(null);
  const [show, setShow] = useState(false);
  const [iosHint, setIosHint] = useState(false);

  useEffect(() => {
    if (isStandalone() || recentlyDismissed()) return;

    const onPrompt = (e: any) => { e.preventDefault(); setDeferred(e); setShow(true); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    const onInstalled = () => { setShow(false); setDeferred(null); };
    window.addEventListener('appinstalled', onInstalled);

    // iOS Safari never fires beforeinstallprompt → show a manual hint instead.
    const ua = window.navigator.userAgent;
    const isIOS = /iphone|ipad|ipod/i.test(ua);
    const isSafari = /safari/i.test(ua) && !/crios|fxios|edgios/i.test(ua);
    if (isIOS && isSafari) { const t = setTimeout(() => setShow(true), 2500); setIosHint(true); return () => { clearTimeout(t); window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); }; }

    return () => { window.removeEventListener('beforeinstallprompt', onPrompt); window.removeEventListener('appinstalled', onInstalled); };
  }, []);

  const dismiss = () => { setShow(false); try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch {} };

  const install = async () => {
    if (!deferred) return;
    deferred.prompt();
    try { await deferred.userChoice; } catch {}
    setDeferred(null);
    setShow(false);
  };

  if (!show) return null;

  return (
    <div className="fixed bottom-4 inset-x-4 sm:inset-x-auto sm:right-4 sm:w-[360px] z-[140] animate-in slide-in-from-bottom-4 fade-in">
      <div className="bg-white dark:bg-stone-800 rounded-2xl shadow-2xl border border-stone-100 dark:border-stone-700 p-4 flex items-start gap-3">
        <Mascot pose="install" size={56} className="shrink-0 -mt-1 -mb-1" alt="" />
        <div className="flex-1 min-w-0">
          <p className="font-black text-stone-800 dark:text-stone-100 text-sm leading-tight">Install CaterTots</p>
          {iosHint ? (
            <p className="text-xs text-stone-500 dark:text-stone-300 font-medium mt-0.5">Tap the <span className="font-black">Share</span> button, then <span className="font-black">Add to Home Screen</span> for one-tap lunch ordering.</p>
          ) : (
            <p className="text-xs text-stone-500 dark:text-stone-300 font-medium mt-0.5">Add it to your home screen for faster, one-tap ordering.</p>
          )}
          <div className="flex items-center gap-2 mt-2.5">
            {!iosHint && (
              <button onClick={install} className="px-4 py-2 bg-brand-green hover:bg-brand-greenDark text-white rounded-xl font-black uppercase text-[11px] tracking-widest transition-colors">Install</button>
            )}
            <button onClick={dismiss} className="px-3 py-2 text-stone-400 hover:text-stone-600 dark:hover:text-stone-200 font-black uppercase text-[11px] tracking-widest transition-colors">{iosHint ? 'Got it' : 'Not now'}</button>
          </div>
        </div>
        <button onClick={dismiss} aria-label="Dismiss" className="text-stone-300 hover:text-stone-500 shrink-0">✕</button>
      </div>
    </div>
  );
};

export default InstallPrompt;
