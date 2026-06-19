import React, { useEffect, useState } from 'react';
import { pushSupported, pushPermission, enablePush, disablePush, pushOptedOut } from '../services/pushService';

// Account → Privacy settings card for push notifications. Notifications are turned on
// automatically, so this is mostly a place to confirm status and to TURN THEM OFF for
// this device. A browser permission can't be revoked from JS, so "off" drops the
// device's push token (the server then has nowhere to send) and remembers the choice.
const PushSettings: React.FC = () => {
  const [supported, setSupported] = useState<boolean | null>(null);
  const [perm, setPerm] = useState<NotificationPermission | 'unsupported'>('unsupported');
  const [optedOut, setOptedOut] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => { pushSupported().then(s => { setSupported(s); setPerm(pushPermission()); setOptedOut(pushOptedOut()); }); }, []);

  const turnOn = async () => {
    setBusy(true);
    await enablePush();
    setBusy(false);
    setPerm(pushPermission());
    setOptedOut(pushOptedOut());
  };

  const turnOff = async () => {
    setBusy(true);
    await disablePush();
    setBusy(false);
    setOptedOut(pushOptedOut());
  };

  // "On" = the browser granted permission AND the user hasn't turned it off here.
  const isOn = perm === 'granted' && !optedOut;

  return (
    <div className="p-4 bg-stone-50 rounded-2xl">
      <div className="flex items-center gap-2 mb-1">
        <span className="text-lg">🔔</span>
        <p className="font-black text-stone-800 text-sm">Push notifications</p>
        {isOn && <span className="ml-auto text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">On</span>}
        {!isOn && supported && <span className="ml-auto text-[10px] font-black uppercase tracking-widest text-stone-400 bg-stone-100 px-2 py-0.5 rounded-full">Off</span>}
      </div>
      <p className="text-xs text-stone-500 font-medium mb-3">Get alerts on this device for order confirmations, lunch reminders, birthday treats, and support replies. These are on by default — you can turn them off here.</p>

      {supported === false ? (
        <p className="text-xs font-bold text-stone-400">Not supported on this browser or device.</p>
      ) : isOn ? (
        <button onClick={turnOff} disabled={busy} className="px-4 py-2.5 bg-white border border-stone-200 text-stone-600 font-black rounded-xl uppercase text-[11px] tracking-widest hover:border-rose-200 hover:text-rose-600 transition-colors disabled:opacity-50">
          {busy ? 'Turning off…' : 'Turn off on this device'}
        </button>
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
