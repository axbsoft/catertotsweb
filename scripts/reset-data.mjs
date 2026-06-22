// ⚠️ ONE-TIME DESTRUCTIVE RESET — wipes the app back to a clean sheet.
//
// Deletes EVERY Firestore document (orders, bulk orders, menu items, feedback,
// print jobs, support chats, coupons, announcements, lunch fund, counters, etc.)
// and every Firebase Auth login, EXCEPT the admin account(s) you list in KEEP_EMAILS.
//
// It is DRY-RUN by default — it only prints what it would delete. Add --confirm to
// actually delete. It refuses to run without KEEP_EMAILS so you can't lock yourself out.
//
// Get your service account: Vercel → Project → Settings → Environment Variables →
// FIREBASE_SERVICE_ACCOUNT (copy the JSON value).
//
// Usage:
//   # Dry run (shows counts, deletes nothing):
//   KEEP_EMAILS="you@school.edu" FIREBASE_SERVICE_ACCOUNT='<paste JSON>' node scripts/reset-data.mjs
//
//   # For real:
//   KEEP_EMAILS="you@school.edu" FIREBASE_SERVICE_ACCOUNT='<paste JSON>' node scripts/reset-data.mjs --confirm
//
//   # Keep Auth logins, only clear Firestore docs:
//   ... node scripts/reset-data.mjs --confirm --skip-auth
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const CONFIRM = process.argv.includes('--confirm');
const SKIP_AUTH = process.argv.includes('--skip-auth');

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.error('✗ Set FIREBASE_SERVICE_ACCOUNT to your service-account JSON.'); process.exit(1); }
let sa;
try { sa = JSON.parse(raw); } catch { console.error('✗ FIREBASE_SERVICE_ACCOUNT is not valid JSON.'); process.exit(1); }
if (sa.private_key) sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');

const keepEmails = (process.env.KEEP_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
if (keepEmails.length === 0) {
  console.error('✗ Set KEEP_EMAILS to the admin email(s) to preserve (comma-separated). Refusing to wipe every account with no keep-list.');
  process.exit(1);
}

const app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(sa) });
const db = getFirestore(app);
const auth = getAuth(app);

console.log('\n=== CaterTots data reset ===');
console.log(`Project : ${sa.project_id}`);
console.log(`Mode    : ${CONFIRM ? '🔴 LIVE DELETE' : '🟢 DRY RUN (no changes)'}`);
console.log(`Keeping : ${keepEmails.join(', ')}\n`);

// Resolve the UIDs to keep (from Auth + by matching user-doc email).
const keepUids = new Set();
for (const email of keepEmails) {
  try { const u = await auth.getUserByEmail(email); keepUids.add(u.uid); }
  catch { console.warn(`  ! No Auth login found for ${email} — will still keep any user doc with that email.`); }
}

// Wipe every root collection. `users` keeps the admin doc(s); everything else is fully cleared.
const collections = await db.listCollections();
let totalDocs = 0;
let keptUsers = 0;
for (const col of collections) {
  const snap = await col.get();
  if (col.id === 'users') {
    const keep = snap.docs.filter(d => keepUids.has(d.id) || keepEmails.includes(String((d.data() || {}).email || '').toLowerCase()));
    keep.forEach(d => keepUids.add(d.id)); // make sure their Auth login is kept too
    keptUsers = keep.length;
    const del = snap.size - keep.length;
    console.log(`users          : ${snap.size} docs → delete ${del}, keep ${keep.length}`);
    totalDocs += del;
    if (CONFIRM) for (const d of snap.docs) { if (!keepUids.has(d.id)) await db.recursiveDelete(d.ref); }
  } else {
    console.log(`${col.id.padEnd(15)}: ${snap.size} docs → delete all`);
    totalDocs += snap.size;
    if (CONFIRM) await db.recursiveDelete(col);
  }
}

// Safety: never proceed to a live wipe that would keep zero accounts (typo guard).
if (CONFIRM && keptUsers === 0 && keepUids.size === 0) {
  console.error('\n✗ ABORT: keep-list matched no account. Check KEEP_EMAILS spelling — refusing to delete every login.');
  process.exit(1);
}

// Auth logins (except the keep-list).
if (!SKIP_AUTH) {
  let pageToken; const toDelete = [];
  do {
    const res = await auth.listUsers(1000, pageToken);
    for (const u of res.users) {
      if (!keepUids.has(u.uid) && !keepEmails.includes(String(u.email || '').toLowerCase())) toDelete.push(u.uid);
    }
    pageToken = res.pageToken;
  } while (pageToken);
  console.log(`\nAuth logins    : delete ${toDelete.length}, keep ${keepUids.size}`);
  if (CONFIRM) {
    for (let i = 0; i < toDelete.length; i += 1000) {
      const r = await auth.deleteUsers(toDelete.slice(i, i + 1000));
      console.log(`  deleted ${r.successCount}, failed ${r.failureCount}`);
    }
  }
} else {
  console.log('\nAuth logins    : skipped (--skip-auth)');
}

console.log(`\n${CONFIRM ? '✅ DONE. Deleted' : '🟢 DRY RUN — would delete'} ~${totalDocs} Firestore docs.`);
if (!CONFIRM) console.log('Re-run with --confirm to actually delete.\n');
process.exit(0);
