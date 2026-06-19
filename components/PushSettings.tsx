import React, { useEffect, useState } from 'react';
import { pushSupported, pushPermission, enablePush } from '../services/pushService';

// Account → Privacy settings card for push notifications. A discoverable, explicit
// place to turn alerts on for this device (orders, reminders, birthdays, support).
// A browser permission can't be revoked from JS, so "off" links the user to their
// browser settings instead.
const PushSettings: React.FC = () => {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const [busy, setBusy] = useState(false);

  useEffect(() => { pushSupported().then(s => { setSupported(s); setPerm(pushPermission()); }); }, []);

  const turnOn = async () => {
    setBusy(true);
    await enablePush();
    setBusy(false);
    setPerm(pushPermission());
  };

  return (
    <div className="p-4 bg-stone-50 rounded-2xl">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-lg">🔔</span>
        <p className="font-black text-stone-800 text-sm">Push notifications</p>
        {perm === 'granted' && <span className="ml-auto text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">On</span>}
      </div>
      <p className="text-xs text-stone-500 font-medium mb-3">Get alerts on this device for order confirmations, lunch reminders, birthday treats, and support replies.</p>

      {supported === false ? (
        <p className="text-xs font-bold text-stone-400">Not supported on this browser or device.</p>
      ) : perm === 'granted' ? (
        <p className="text-xs font-bold text-emerald-700">You're all set — alerts are on for this device. To stop them, turn off notifications for this site in your browser settings.</p>
      ) : perm === 'denied' ? (
        <p className="text-xs font-bold text-rose-600">Notifications are blocked. Enable them for this site in your browser settings, then refresh.</p>
      ) : (
        <button onClick={turnOn} disabled={busy || supported === null} className="px-4 py-2.5 bg-brand-green text-white font-black rounded-xl uppercase text-[11px] tracking-widest hover:bg-brand-greenDark transition-colors disabled:opacity-50">
          {busy ? 'Turning on…' : 'Turn on notifications'}
        </button>
      )}
    </div>
  );
};

export default PushSettings;
