import React, { useEffect, useState } from 'react';
import { pushSupported, pushPermission, enablePush, pushOptedOut } from '../services/pushService';

// A compact "turn on push" row shown at the top of the notifications dropdown as a
// fallback — e.g. when the automatic prompt couldn't run (iOS needs a tap) or was
// dismissed. Hidden once granted, or if the user turned push off on purpose.
const PushOptIn: React.FC = () => {
  const [supported, setSupported] = useState(false);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const [optedOut, setOptedOut] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { pushSupported().then(s => { setSupported(s); setPerm(pushPermission()); setOptedOut(pushOptedOut()); }); }, []);

  if (!supported || perm === 'granted' || optedOut) return null;

  const turnOn = async () => {
    setBusy(true);
    const ok = await enablePush();
    setBusy(false);
    setPerm(pushPermission());
    if (!ok && Notification.permission === 'denied') setPerm('denied');
  };

  return (
    <div className="px-5 py-3 bg-orange-50/70 dark:bg-orange-950/10 border-b border-orange-100 dark:border-stone-700 flex items-center gap-3">
      <span className="text-lg shrink-0">🔔</span>
      <div className="flex-1 min-w-0">
        {perm === 'denied' ? (
          <p className="text-[11px] font-bold text-stone-500 dark:text-stone-300 leading-snug">Notifications are blocked in your browser settings. Enable them there to get lunch reminders.</p>
        ) : (
          <p className="text-[11px] font-bold text-stone-600 dark:text-stone-300 leading-snug">Get push alerts for orders, reminders &amp; birthdays.</p>
        )}
      </div>
      {perm !== 'denied' && (
        <button onClick={turnOn} disabled={busy} className="shrink-0 px-3 py-1.5 rounded-lg bg-brand-green hover:bg-brand-greenDark text-white text-[10px] font-black uppercase tracking-widest transition-colors disabled:opacity-50">
          {busy ? '…' : 'Turn on'}
        </button>
      )}
    </div>
  );
};

export default PushOptIn;
