// ⚠️ DESTRUCTIVE DATA RESET — two modes.
//
// TARGETED (recommended) — wipe ONLY the collections you name; accounts & everything
// else are left completely untouched. No KEEP_EMAILS needed, never touches Auth.
//   node scripts/reset-data.mjs --only=orders,bulk_orders                 # dry run
//   node scripts/reset-data.mjs --only=orders,bulk_orders --confirm       # for real
//
// FULL RESET — wipe EVERY collection + every Auth login, except the admin account(s)
// in KEEP_EMAILS. Requires KEEP_EMAILS so you can't lock yourself out.
//   KEEP_EMAILS="you@x.com" node scripts/reset-data.mjs                   # dry run
//   KEEP_EMAILS="you@x.com" node scripts/reset-data.mjs --confirm         # for real
//   ... --skip-auth   (clear Firestore but keep logins)
//
// Both are DRY-RUN by default (print only). Get FIREBASE_SERVICE_ACCOUNT from
// Vercel → Settings → Environment Variables.
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';

const CONFIRM = process.argv.includes('--confirm');
const SKIP_AUTH = process.argv.includes('--skip-auth');
const onlyArg = process.argv.find(a => a.startsWith('--only='));
const onlyList = onlyArg ? onlyArg.slice('--only='.length).split(',').map(s => s.trim()).filter(Boolean) : null;

const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!raw) { console.error('✗ Set FIREBASE_SERVICE_ACCOUNT to your service-account JSON.'); process.exit(1); }
let sa;
try { sa = JSON.parse(raw); } catch { console.error('✗ FIREBASE_SERVICE_ACCOUNT is not valid JSON.'); process.exit(1); }
if (sa.private_key) sa.private_key = String(sa.private_key).replace(/\\n/g, '\n');

const app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(sa) });
const db = getFirestore(app);
const auth = getAuth(app);

console.log('\n=== CaterTots data reset ===');
console.log(`Project : ${sa.project_id}`);
console.log(`Mode    : ${CONFIRM ? '🔴 LIVE DELETE' : '🟢 DRY RUN (no changes)'}`);

// ---------- TARGETED MODE: wipe only the named collections; never touch accounts ----------
if (onlyList) {
  console.log(`Targeted: wiping only [${onlyList.join(', ')}] — accounts and all other data are left untouched.\n`);
  let total = 0;
  for (const name of onlyList) {
    const col = db.collection(name);
    const snap = await col.get();
    console.log(`${name.padEnd(15)}: ${snap.size} docs → delete all`);
    total += snap.size;
    if (CONFIRM) await db.recursiveDelete(col);
  }
  console.log(`\n${CONFIRM ? '✅ DONE. Deleted' : '🟢 DRY RUN — would delete'} ~${total} docs from ${onlyList.length} collection(s).`);
  if (!CONFIRM) console.log('Re-run with --confirm to actually delete.\n');
  process.exit(0);
}

// ---------- FULL RESET: wipe everything + Auth, keeping only KEEP_EMAILS ----------
const keepEmails = (process.env.KEEP_EMAILS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
if (keepEmails.length === 0) {
  console.error('\n✗ Full reset needs KEEP_EMAILS (admin email[s] to preserve), or use --only=<collections> for a targeted wipe.');
  process.exit(1);
}
console.log(`Keeping : ${keepEmails.join(', ')}\n`);

const keepUids = new Set();
for (const email of keepEmails) {
  try { const u = await auth.getUserByEmail(email); keepUids.add(u.uid); }
  catch { console.warn(`  ! No Auth login found for ${email} — will still keep any user doc with that email.`); }
}

const collections = await db.listCollections();
let totalDocs = 0;
let keptUsers = 0;
for (const col of collections) {
  const snap = await col.get();
  if (col.id === 'users') {
    const keep = snap.docs.filter(d => keepUids.has(d.id) || keepEmails.includes(String((d.data() || {}).email || '').toLowerCase()));
    keep.forEach(d => keepUids.add(d.id));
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

if (CONFIRM && keptUsers === 0 && keepUids.size === 0) {
  console.error('\n✗ ABORT: keep-list matched no account. Check KEEP_EMAILS spelling — refusing to delete every login.');
  process.exit(1);
}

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
