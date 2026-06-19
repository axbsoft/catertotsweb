// Native support chat — Firestore-backed (encrypted in transit + at rest, access
// locked down by security rules). One conversation per customer, keyed by their uid:
//   conversations/{uid}                      — thread metadata (last message, unread)
//   conversations/{uid}/messages/{messageId} — the messages
// The customer side lives in the in-app chat bubble; staff reply from the Admin
// Panel's Support inbox, alongside the customer's live profile.
import { db, auth } from '../lib/firebase';
import { collection, doc, query, orderBy, onSnapshot, addDoc, setDoc, updateDoc } from 'firebase/firestore';
import { User } from '../types';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderRole: 'user' | 'staff';
  senderName: string;
  text: string;
  createdAt: string;
}

export interface Conversation {
  id: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  userRole?: string;
  schoolName?: string;
  lastMessage?: string;
  lastMessageAt?: string;
  lastSenderRole?: 'user' | 'staff';
  status?: 'open' | 'closed';
  userReadAt?: string;
  staffReadAt?: string;
  updatedAt?: string;
}

const convRef = (uid: string) => doc(db, 'conversations', uid);
const messagesRef = (uid: string) => collection(db, 'conversations', uid, 'messages');

// Live thread metadata for one customer (drives the bubble's unread dot).
export const subscribeConversation = (
  uid: string,
  cb: (c: Conversation | null) => void
) => onSnapshot(
  convRef(uid),
  (snap) => cb(snap.exists() ? ({ id: snap.id, ...(snap.data() as any) }) : null),
  (e) => { console.warn('conversation subscribe failed:', e); cb(null); }
);

// Live messages for one conversation, oldest → newest.
export const subscribeMessages = (
  uid: string,
  cb: (m: ChatMessage[]) => void
) => onSnapshot(
  query(messagesRef(uid), orderBy('createdAt', 'asc')),
  (snap) => cb(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as ChatMessage[]),
  (e) => { console.warn('messages subscribe failed:', e); cb([]); }
);

// Customer sends a message: append it and upsert the conversation with a preview +
// context snapshot so the agent inbox can list/prioritise it.
export const sendUserMessage = async (user: User, text: string) => {
  const body = text.trim();
  if (!body || !user?.id) return;
  const uid = user.id;
  const now = new Date().toISOString();
  await addDoc(messagesRef(uid), {
    senderId: uid,
    senderRole: 'user',
    senderName: user.name || 'Customer',
    text: body,
    createdAt: now,
  });
  await setDoc(convRef(uid), {
    userId: uid,
    userName: user.name || '',
    userEmail: user.email || '',
    userRole: user.role,
    schoolName: user.schoolName || (user.students || [])[0]?.schoolName || '',
    lastMessage: body.slice(0, 140),
    lastMessageAt: now,
    lastSenderRole: 'user',
    status: 'open',
    userReadAt: now,        // the sender has obviously seen up to their own message
    updatedAt: now,
  }, { merge: true });
};

// Best-effort: ping the server so the support team gets a bell alert for a new
// customer message (a parent can't write to a staff feed directly). Never blocks send.
export const notifyStaffNewMessage = async (preview: string) => {
  try {
    const token = await auth.currentUser?.getIdToken();
    if (!token) return;
    await fetch('/api/support/notify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ preview }),
    });
  } catch { /* best-effort */ }
};

// Mark the customer side caught up (clears the bubble's unread dot).
export const markUserRead = async (uid: string) => {
  try { await updateDoc(convRef(uid), { userReadAt: new Date().toISOString() }); }
  catch { /* conversation may not exist yet — nothing to mark */ }
};

// Is there a staff reply the customer hasn't seen?
export const hasUnreadForUser = (c: Conversation | null): boolean =>
  !!c && c.lastSenderRole === 'staff' && (!c.userReadAt || (c.lastMessageAt || '') > c.userReadAt);

// ── Staff side (Admin Panel Support inbox) ──────────────────────────────────

// Live list of ALL conversations (newest first; sorted client-side to avoid an index).
export const subscribeAllConversations = (cb: (c: Conversation[]) => void) => onSnapshot(
  collection(db, 'conversations'),
  (snap) => {
    const list = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as Conversation[];
    list.sort((a, b) => (b.lastMessageAt || '').localeCompare(a.lastMessageAt || ''));
    cb(list);
  },
  (e) => { console.warn('conversations subscribe failed:', e); cb([]); }
);

// Staff reply: append the message and update the conversation preview/unread.
export const sendStaffMessage = async (convId: string, staff: { id: string; name?: string }, text: string) => {
  const body = text.trim();
  if (!body || !convId || !staff?.id) return;
  const now = new Date().toISOString();
  await addDoc(messagesRef(convId), {
    senderId: staff.id,
    senderRole: 'staff',
    senderName: staff.name || 'Support',
    text: body,
    createdAt: now,
  });
  await updateDoc(convRef(convId), {
    lastMessage: body.slice(0, 140),
    lastMessageAt: now,
    lastSenderRole: 'staff',
    status: 'open',
    staffReadAt: now,
    updatedAt: now,
  });
};

// Mark the staff side caught up on a conversation.
export const markStaffRead = async (convId: string) => {
  try { await updateDoc(convRef(convId), { staffReadAt: new Date().toISOString() }); }
  catch { /* nothing to mark */ }
};

// Open/close (resolve) a conversation.
export const setConversationStatus = async (convId: string, status: 'open' | 'closed') => {
  try { await updateDoc(convRef(convId), { status, updatedAt: new Date().toISOString() }); }
  catch (e) { console.warn('setConversationStatus failed:', e); }
};

// Is there a customer message staff hasn't seen?
export const hasUnreadForStaff = (c: Conversation | null): boolean =>
  !!c && c.lastSenderRole === 'user' && (!c.staffReadAt || (c.lastMessageAt || '') > c.staffReadAt);

