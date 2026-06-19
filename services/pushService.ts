// Web push (FCM) on the client: opt-in, token registration, and foreground handling.
// The public VAPID key is safe to ship (it's the application server *public* key).
import { initializeApp, getApp, getApps } from 'firebase/app';
import { getMessaging, getToken, onMessage, isSupported, Messaging } from 'firebase/messaging';
import { doc, setDoc } from 'firebase/firestore';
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
export const enablePush = async (): Promise<boolean> => {
  try {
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

// On app load, if the user already granted permission, silently refresh their token
// (tokens rotate) so server pushes keep landing. No prompt.
export const refreshPushTokenIfGranted = async (): Promise<void> => {
  try {
    if (pushPermission() !== 'granted' || !auth.currentUser) return;
    const msg = await getMsg();
    if (!msg) return;
    const reg = await swRegistration();
    const token = await getToken(msg, { vapidKey: VAPID_PUBLIC_KEY, serviceWorkerRegistration: reg });
    if (token) await saveToken(token);
  } catch (e) { /* ignore */ }
};

// Foreground messages (app focused) — FCM won't auto-show these; surface them.
export const onForegroundPush = async (cb: (n: { title: string; body: string; link?: string }) => void): Promise<void> => {
  const msg = await getMsg();
  if (!msg) return;
  onMessage(msg, (payload) => {
    const n = payload.notification || {};
    cb({ title: n.title || 'CaterTots', body: n.body || '', link: (payload.data as any)?.link });
  });
};
