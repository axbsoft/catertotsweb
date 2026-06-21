// Web push (FCM) on the client: opt-in, token registration, and foreground handling.
// The public VAPID key is safe to ship (it's the application server *public* key).
import { initializeApp, getApp, getApps } from 'firebase/app';
import { getMessaging, getToken, deleteToken, isSupported, Messaging } from 'firebase/messaging';
import { doc, setDoc, deleteDoc } from 'firebase/firestore';
import { db, auth } from '../lib/firebase';

const VAPID_PUBLIC_KEY = 'BKqOS6ev-vG_dfp8JUg_yWw8gUYYHusK55mQVwVF31HsqG_y3xW3Vg7SRo0juVAXzGk5qfFUZPsyqwq3qmSvKtk';

// Reuse the app instance lib/firebase already created (named or default).
const app = getApps().length ? getApp() : initializeApp({});

let messaging: Messaging | null = null;
const getMsg = async (): Promise<Messaging | null> => {
  if (messaging) return messaging;
  if (!(await isSupported().catch(() => false))) return null;
  messaging = getMessaging(app);
  return messaging;
};

export const pushSupported = async (): Promise<boolean> =>
  typeof window !== 'undefined' && 'serviceWorker' in navigator && 'Notification' in window && (await isSupported().catch(() => false));

export const pushPermission = (): NotificationPermission | 'unsupported' =>
  typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;

// Per-device preference flags (localStorage). A browser permission can't be revoked
// from JS, so "off" is an app-level choice: we drop the device's token (server can no
// longer push) and remember not to auto-re-enable. AUTOTRY stops us re-prompting the
// OS dialog more than once per device (repeated dismissals can hard-block the site).
const OPTOUT_KEY = 'ct_push_off';
const AUTOTRY_KEY = 'ct_push_autotried';
export const pushOptedOut = (): boolean => {
  try { return localStorage.getItem(OPTOUT_KEY) === '1'; } catch { return false; }
};
const setOptOut = (v: boolean) => {
  try { if (v) localStorage.setItem(OPTOUT_KEY, '1'); else localStorage.removeItem(OPTOUT_KEY); } catch { /* ignore */ }
};

// Doc id can't contain '/', and FCM tokens are URL-safe, but sanitise to be safe.
const tokenDocId = (t: string) => t.replace(/[\/.#$\[\]]/g, '_').slice(0, 250);

const saveToken = async (token: string) => {
  const uid = auth.currentUser?.uid;
  if (!uid || !token) return;
  await setDoc(doc(db, 'push_tokens', tokenDocId(token)), {
    userId: uid,
    token,
    ua: navigator.userAgent.slice(0, 300),
    createdAt: new Date().toISOString(),
  }, { merge: true });
};

const swRegistration = async (): Promise<ServiceWorkerRegistration | undefined> => {
  // Register the FCM worker under its OWN scope so it doesn't collide with the PWA
  // service worker at '/'. (Two registrations at the same scope clobber each other.)
  try { return await navigator.serviceWorker.register('/firebase-messaging-sw.js', { scope: '/firebase-cloud-messaging-push-scope' }); }
  catch (e) { console.warn('FCM SW registration failed:', e); return undefined; }
};

// Ask permission (if needed), get a token, and persist it. Returns true on success.
// Enabling is an explicit "on", so it clears any prior opt-out.
export const enablePush = async (): Promise<boolean> => {
  try {
    setOptOut(false);
    const msg = await getMsg();
    if (!msg) return false;
    const perm = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    if (perm !== 'granted') return false;
    const reg = await swRegistration();
    const token = await getToken(msg, { vapidKey: VAPID_PUBLIC_KEY, serviceWorkerRegistration: reg });
    if (!token) return false;
    await saveToken(token);
    return true;
  } catch (e) {
    console.warn('enablePush failed:', e);
    return false;
  }
};

// Turn OFF for this device: forget the token (FCM + Firestore) so the server has
// nowhere to push, and remember the choice so auto-enable won't switch it back on.
export const disablePush = async (): Promise<void> => {
  setOptOut(true);
  try {
    const msg = await getMsg();
    if (!msg) return;
    const reg = await swRegistration();
    const token = await getToken(msg, { vapidKey: VAPID_PUBLIC_KEY, serviceWorkerRegistration: reg }).catch(() => null);
    if (token && auth.currentUser) await deleteDoc(doc(db, 'push_tokens', tokenDocId(token))).catch(() => {});
    await deleteToken(msg).catch(() => {});
  } catch (e) { /* ignore */ }
};

// On load, automatically turn push ON for a signed-in user — unless they've turned it
// off, the browser already blocked it, or we've already auto-prompted on this device.
// Once granted it simply refreshes the (rotating) token so pushes keep landing.
// Returns true if push ended up enabled (already granted or freshly granted) so the
// caller can record the opt-in on the user's profile.
export const autoEnablePush = async (): Promise<boolean> => {
  try {
    if (!auth.currentUser || pushOptedOut()) return false;
    if (!(await pushSupported())) return false;
    const perm = pushPermission();
    if (perm === 'granted') { await refreshPushTokenIfGranted(); return true; }
    if (perm === 'denied') return false;
    // perm === 'default': prompt automatically, but only once per device.
    try {
      if (localStorage.getItem(AUTOTRY_KEY) === '1') return false;
      localStorage.setItem(AUTOTRY_KEY, '1');
    } catch { /* ignore */ }
    return await enablePush();
  } catch (e) { return false; }
};

// On app load, if the user already granted permission, silently refresh their token
// (tokens rotate) so server pushes keep landing. No prompt.
const refreshPushTokenIfGranted = async (): Promise<void> => {
  try {
    if (pushPermission() !== 'granted' || !auth.currentUser) return;
    const msg = await getMsg();
    if (!msg) return;
    const reg = await swRegistration();
    const token = await getToken(msg, { vapidKey: VAPID_PUBLIC_KEY, serviceWorkerRegistration: reg });
    if (token) await saveToken(token);
  } catch (e) { /* ignore */ }
};
