// Native support chat — Firestore-backed (encrypted in transit + at rest, access
// locked down by security rules). One conversation per customer, keyed by their uid:
//   conversations/{uid}                      — thread metadata (last message, unread)
//   conversations/{uid}/messages/{messageId} — the messages
// The customer side lives in the in-app chat bubble; staff reply from the Admin
// Panel's Support inbox, alongside the customer's live profile.
import { db, auth, storage } from '../lib/firebase';
import { collection, doc, query, orderBy, limit, onSnapshot, addDoc, setDoc, updateDoc, deleteDoc, arrayUnion, arrayRemove } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { User } from '../types';

export interface ChatMessage {
  id: string;
  senderId: string;
  senderRole: 'user' | 'staff';
  senderName: string;
  senderAvatar?: string; // staff avatar (denormalised so the customer can render it)
  text: string;
  imageUrl?: string;
  editedAt?: string;
  editHistory?: string[];
  reactions?: Record<string, string[]>; // emoji → list of uids who reacted
  // A tappable structured card (e.g. a "Prepared for you" day). Renders as a card in
  // the chat that deep-links into the relevant flow when clicked.
  card?: { kind: 'prepared'; date: string; studentId: string; title: string; subtitle?: string };
  createdAt: string;
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🎉', '🙏', '👎'];

// Staff-only internal note on a conversation (never visible to the customer — stored
// in a separate subcollection that only staff can read).
export interface ChatNote {
  id: string;
  authorId: string;
  authorName: string;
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
  csat?: 'up' | 'down';      // customer satisfaction after a conversation is resolved
  csatAt?: string;
  userTypingAt?: string;     // last keystroke timestamps (drive the "typing…" indicator)
  staffTypingAt?: string;
  snoozedUntil?: string;     // hide from the Needs queue until this time
  updatedAt?: string;
}

// Is a typing timestamp recent enough to show "typing…"? (kept short so it self-clears)
export const isTyping = (ts?: string, now: number = Date.now()): boolean =>
  !!ts && (now - new Date(ts).getTime()) < 4000;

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

// Live messages for one conversation — only the most recent `max` (newest fetched,
// then reversed to oldest → newest for display). Raise `max` to "load earlier".
export const subscribeMessages = (
  uid: string,
  max: number,
  cb: (m: ChatMessage[]) => void
) => onSnapshot(
  query(messagesRef(uid), orderBy('createdAt', 'desc'), limit(max)),
  (snap) => cb(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })).reverse() as ChatMessage[]),
  (e) => { console.warn('messages subscribe failed:', e); cb([]); }
);

// Resize/compress an image in the browser before upload (phone photos are huge).
// Caps the longest edge at maxDim and re-encodes as JPEG. A WHITE background is
// painted first so transparent PNGs don't flatten to black on the alpha-less JPEG.
const compressImage = (file: File, maxDim = 1600, quality = 0.85): Promise<Blob> =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try { if ((img as any).decode) await (img as any).decode(); } catch { /* best-effort decode */ }
      URL.revokeObjectURL(url);
      const ow = img.naturalWidth || img.width;
      const oh = img.naturalHeight || img.height;
      if (!ow || !oh) { reject(new Error('image has no dimensions')); return; }
      const scale = Math.min(1, maxDim / Math.max(ow, oh));
      const w = Math.max(1, Math.round(ow * scale));
      const h = Math.max(1, Math.round(oh * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) { reject(new Error('canvas unavailable')); return; }
      ctx.fillStyle = '#ffffff';        // flatten transparency to white (not black)
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      canvas.toBlob(b => b ? resolve(b) : reject(new Error('encode failed')), 'image/jpeg', quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('could not decode image')); };
    img.src = url;
  });

// Compress + upload a user's profile photo (square-ish) to Storage; returns its URL.
export const uploadAvatar = async (uid: string, file: File): Promise<string> => {
  let blob: Blob = file;
  let contentType = file.type || 'image/jpeg';
  try { blob = await compressImage(file, 512, 0.85); contentType = 'image/jpeg'; }
  catch (e) { console.warn('avatar compression failed; uploading original:', e); }
  const r = ref(storage, `avatars/${uid}`);
  await uploadBytes(r, blob, { contentType });
  return getDownloadURL(r);
};

// Compress + upload a chat image to Storage under the conversation; returns its URL.
// If compression fails for any reason (unusual format, decode error), the ORIGINAL
// file is uploaded as-is so the image still sends.
export const uploadChatImage = async (convId: string, file: File): Promise<string> => {
  let blob: Blob = file;
  let contentType = file.type || 'image/jpeg';
  let ext = (file.name?.split('.').pop() || 'img').toLowerCase().replace(/[^a-z0-9]/g, '') || 'img';
  try {
    blob = await compressImage(file);
    contentType = 'image/jpeg';
    ext = 'jpg';
  } catch (e) {
    console.warn('image compression failed; uploading original:', e);
  }
  const r = ref(storage, `chat/${convId}/${Date.now()}.${ext}`);
  await uploadBytes(r, blob, { contentType });
  return getDownloadURL(r);
};

// Customer sends a message: append it and upsert the conversation with a preview +
// context snapshot so the agent inbox can list/prioritise it.
export const sendUserMessage = async (user: User, text: string, imageUrl?: string) => {
  const body = text.trim();
  if ((!body && !imageUrl) || !user?.id) return;
  const uid = user.id;
  const now = new Date().toISOString();
  await addDoc(messagesRef(uid), {
    senderId: uid,
    senderRole: 'user',
    senderName: user.name || 'Customer',
    text: body,
    ...(imageUrl ? { imageUrl } : {}),
    createdAt: now,
  });
  await setDoc(convRef(uid), {
    userId: uid,
    userName: user.name || '',
    userEmail: user.email || '',
    userRole: user.role,
    schoolName: user.schoolName || (user.students || [])[0]?.schoolName || '',
    lastMessage: (body || '📷 Photo').slice(0, 140),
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
export const sendStaffMessage = async (convId: string, staff: { id: string; name?: string; avatar?: string }, text: string, imageUrl?: string, card?: ChatMessage['card']) => {
  const body = text.trim();
  if ((!body && !imageUrl && !card) || !convId || !staff?.id) return;
  const now = new Date().toISOString();
  await addDoc(messagesRef(convId), {
    senderId: staff.id,
    senderRole: 'staff',
    senderName: staff.name || 'Support',
    ...(staff.avatar ? { senderAvatar: staff.avatar } : {}),
    text: body,
    ...(imageUrl ? { imageUrl } : {}),
    ...(card ? { card } : {}),
    createdAt: now,
  });
  // setDoc(merge) so a staff-initiated (proactive) first message creates the conversation.
  await setDoc(convRef(convId), {
    lastMessage: (body || '📷 Photo').slice(0, 140),
    lastMessageAt: now,
    lastSenderRole: 'staff',
    status: 'open',
    staffReadAt: now,
    snoozedUntil: null,
    updatedAt: now,
  }, { merge: true });
};

// Create (or top up) a conversation doc with the customer's context — used when staff
// start a chat proactively, before any message exists.
export const ensureConversation = async (customer: User) => {
  await setDoc(convRef(customer.id), {
    userId: customer.id,
    userName: customer.name || '',
    userEmail: customer.email || '',
    userRole: customer.role,
    schoolName: customer.schoolName || (customer.students || [])[0]?.schoolName || '',
    status: 'open',
    updatedAt: new Date().toISOString(),
  }, { merge: true });
};

// Update a typing timestamp (debounced by the caller).
export const setTyping = async (convId: string, who: 'user' | 'staff') => {
  try { await updateDoc(convRef(convId), { [`${who}TypingAt`]: new Date().toISOString() }); }
  catch { /* conversation may not exist yet */ }
};

// Snooze (or, with null, un-snooze) a conversation.
export const setSnooze = async (convId: string, untilIso: string | null) => {
  try { await updateDoc(convRef(convId), { snoozedUntil: untilIso }); }
  catch (e) { console.warn('setSnooze failed:', e); }
};

// ── Support settings (business hours / away auto-reply) — config/support ─────
export interface SupportConfig {
  awayEnabled?: boolean;
  awayMessage?: string;
  openDays?: number[];   // 0=Sun … 6=Sat
  openHour?: number;     // 0–23 (inclusive)
  closeHour?: number;    // 0–23 (exclusive)
  timezone?: string;     // IANA, e.g. 'America/Toronto'
}

const supportCfgRef = () => doc(db, 'config', 'support');

export const subscribeSupportConfig = (cb: (c: SupportConfig) => void) => onSnapshot(
  supportCfgRef(),
  (s) => cb(s.exists() ? (s.data() as SupportConfig) : {}),
  (e) => { console.warn('support config subscribe failed:', e); cb({}); }
);

export const saveSupportConfig = async (cfg: SupportConfig) => {
  await setDoc(supportCfgRef(), cfg, { merge: true });
};

// Mark the staff side caught up on a conversation.
export const markStaffRead = async (convId: string) => {
  try { await updateDoc(convRef(convId), { staffReadAt: new Date().toISOString() }); }
  catch { /* nothing to mark */ }
};

// Edit a message in place, preserving the prior text in editHistory (staff only,
// per the security rules). Marks it edited so the UI can show an "edited" label.
export const editMessage = async (convId: string, messageId: string, newText: string, prevText: string) => {
  const body = newText.trim();
  if (!body) return;
  await updateDoc(doc(db, 'conversations', convId, 'messages', messageId), {
    text: body,
    editedAt: new Date().toISOString(),
    editHistory: arrayUnion(prevText),
  });
};

// ── Internal staff notes (conversations/{id}/notes — staff-only) ─────────────
const notesRef = (convId: string) => collection(db, 'conversations', convId, 'notes');

export const subscribeNotes = (convId: string, cb: (n: ChatNote[]) => void) => onSnapshot(
  query(notesRef(convId), orderBy('createdAt', 'asc')),
  (snap) => cb(snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as ChatNote[]),
  (e) => { console.warn('notes subscribe failed:', e); cb([]); }
);

export const addNote = async (convId: string, staff: { id: string; name?: string }, text: string) => {
  const body = text.trim();
  if (!body || !convId) return;
  await addDoc(notesRef(convId), {
    authorId: staff.id,
    authorName: staff.name || 'Staff',
    text: body,
    createdAt: new Date().toISOString(),
  });
};

export const deleteNote = async (convId: string, id: string) => {
  try { await deleteDoc(doc(db, 'conversations', convId, 'notes', id)); }
  catch (e) { console.warn('deleteNote failed:', e); }
};

// Toggle an emoji reaction on a message for the given user (both sides may react —
// the rules permit a customer to touch only the `reactions` field of their messages).
export const toggleReaction = async (convId: string, messageId: string, emoji: string, uid: string, has: boolean) => {
  try {
    await updateDoc(doc(db, 'conversations', convId, 'messages', messageId), {
      [`reactions.${emoji}`]: has ? arrayRemove(uid) : arrayUnion(uid),
    });
  } catch (e) { console.warn('toggleReaction failed:', e); }
};

// Customer satisfaction rating, set by the customer once their chat is resolved.
export const setCsat = async (uid: string, rating: 'up' | 'down') => {
  try { await updateDoc(convRef(uid), { csat: rating, csatAt: new Date().toISOString() }); }
  catch (e) { console.warn('setCsat failed:', e); }
};

// Open/close (resolve) a conversation.
export const setConversationStatus = async (convId: string, status: 'open' | 'closed') => {
  try { await updateDoc(convRef(convId), { status, updatedAt: new Date().toISOString() }); }
  catch (e) { console.warn('setConversationStatus failed:', e); }
};

// Is there a customer message staff hasn't seen?
export const hasUnreadForStaff = (c: Conversation | null): boolean =>
  !!c && c.lastSenderRole === 'user' && (!c.staffReadAt || (c.lastMessageAt || '') > c.staffReadAt);

// ── Canned replies (staff-managed saved responses) ──────────────────────────
export interface CannedReply { id: string; title: string; body: string; createdAt?: string; }

export const subscribeCannedReplies = (cb: (r: CannedReply[]) => void) => onSnapshot(
  collection(db, 'canned_replies'),
  (snap) => {
    const list = snap.docs.map(d => ({ id: d.id, ...(d.data() as any) })) as CannedReply[];
    list.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    cb(list);
  },
  (e) => { console.warn('canned replies subscribe failed:', e); cb([]); }
);

export const addCannedReply = async (title: string, body: string) => {
  const t = title.trim(); const b = body.trim();
  if (!t && !b) return;
  await addDoc(collection(db, 'canned_replies'), { title: (t || b).slice(0, 60), body: b.slice(0, 1000), createdAt: new Date().toISOString() });
};

export const deleteCannedReply = async (id: string) => {
  try { await deleteDoc(doc(db, 'canned_replies', id)); }
  catch (e) { console.warn('deleteCannedReply failed:', e); }
};

