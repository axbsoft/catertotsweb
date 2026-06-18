// Client-side helpers for the in-app notification center (the 🔔 bell + feed).
// Notification docs are created server-side (order confirmed, referral reward) and
// by staff (menu changes); here we just subscribe to the current user's feed and
// mark items read.
import { db } from '../lib/firebase';
import { collection, query, where, onSnapshot, doc, updateDoc, writeBatch, addDoc } from 'firebase/firestore';
import { AppNotification } from '../types';

// Live feed of a user's notifications. We sort client-side (newest first) to avoid
// needing a composite Firestore index on userId + createdAt.
export const subscribeNotifications = (uid: string, cb: (n: AppNotification[]) => void) => {
  const q = query(collection(db, 'notifications'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as AppNotification[];
      list.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      cb(list.slice(0, 50));
    },
    (err) => { console.warn('notifications subscribe failed:', err); cb([]); }
  );
};

export const markNotificationRead = async (id: string) => {
  try { await updateDoc(doc(db, 'notifications', id), { read: true }); }
  catch (e) { console.warn('markNotificationRead failed:', e); }
};

export const markAllNotificationsRead = async (ids: string[]) => {
  if (ids.length === 0) return;
  const batch = writeBatch(db);
  ids.forEach(id => batch.update(doc(db, 'notifications', id), { read: true }));
  try { await batch.commit(); } catch (e) { console.warn('markAllNotificationsRead failed:', e); }
};

// Staff-only helper (e.g. admin menu changes) to notify another user. Server-created
// notifications use the Admin SDK instead.
export const createNotification = async (n: Omit<AppNotification, 'id' | 'read' | 'createdAt'>) => {
  try {
    await addDoc(collection(db, 'notifications'), {
      ...n,
      icon: n.icon || '',
      read: false,
      createdAt: new Date().toISOString(),
    });
  } catch (e) { console.warn('createNotification failed:', e); }
};
