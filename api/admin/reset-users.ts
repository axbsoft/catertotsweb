// DANGER ZONE (Super Admin only): factory-reset all customer/team accounts for a
// clean slate before launch. Deletes every user EXCEPT Super Admins — Auth login,
// user doc, and their data (orders, transactions, bulk orders, chats, …) — and
// cancels any live Stripe subscriptions belonging to the deleted users first.
// Menus, app settings, help articles, and van/GPS history are untouched.
//
//   POST /api/admin/reset-users   { confirm: "DELETE ALL USERS" }
//
// The confirm phrase is required verbatim so this can never fire from a stray click.
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { getStripe } from "../_lib/stripe.js";

// User-generated data purged along with the accounts. Deliberately NOT here:
// menu_items, daily_menus, app_config, help_articles, route_history (van GPS),
// vehicle_expenses, email logs — those are business setup, not customer data.
const PURGE_COLLECTIONS = [
  "orders", "transactions", "bulk_orders", "conversations", "school_requests",
  "birthday_claims", "custom_invoices", "school_agreements", "push_tokens",
  "time_entries", "driver_runs", "print_jobs",
];

async function purgeCollection(db: any, name: string): Promise<number> {
  const count = (await db.collection(name).count().get()).data().count as number;
  // recursiveDelete also removes SUBCOLLECTIONS (e.g. school_agreements/{id}/history),
  // which plain batch deletes would orphan. Falls back to batches on older SDKs.
  try {
    await db.recursiveDelete(db.collection(name));
    return count;
  } catch { /* fall through to batch loop */ }
  let deleted = 0;
  for (;;) {
    const snap = await db.collection(name).limit(400).get();
    if (snap.empty) break;
    const batch = db.batch();
    snap.forEach((d: any) => batch.delete(d.ref));
    await batch.commit();
    deleted += snap.size;
  }
  return deleted;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const sdk = getAdmin();
  if (!sdk) { res.status(200).json({ configured: false }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (String(caller.data.role) !== "SUPER_ADMIN") { res.status(403).json({ error: "Super Admins only." }); return; }
    const body = parseBody(req);
    if (String(body.confirm || "") !== "DELETE ALL USERS") {
      res.status(400).json({ error: 'Type the exact phrase "DELETE ALL USERS" to confirm.' });
      return;
    }

    const db = sdk.firestore();
    const auth = sdk.auth();
    const all = await db.collection("users").get();
    const victims: { id: string; email: string; stripeCustomerId?: string }[] = [];
    all.forEach((d: any) => {
      const u = d.data() || {};
      if (String(u.role) !== "SUPER_ADMIN") victims.push({ id: d.id, email: String(u.email || ""), stripeCustomerId: u.stripeCustomerId });
    });

    // 1) Cancel live Stripe subscriptions FIRST — otherwise members keep getting
    // charged for accounts that no longer exist. Customers are matched by the
    // cached school customer id and by email (how create-subscription finds them).
    const stripe = getStripe();
    let subsCancelled = 0, stripeErrors = 0;
    if (stripe) {
      for (const v of victims) {
        try {
          const customerIds = new Set<string>();
          if (v.stripeCustomerId) customerIds.add(v.stripeCustomerId);
          if (v.email) {
            const found = await stripe.customers.list({ email: v.email, limit: 10 });
            found.data.forEach((c) => customerIds.add(c.id));
          }
          for (const cid of customerIds) {
            const subs = await stripe.subscriptions.list({ customer: cid, status: "all", limit: 100 });
            for (const s of subs.data) {
              if (["active", "trialing", "past_due", "paused", "unpaid"].includes(s.status)) {
                await stripe.subscriptions.cancel(s.id);
                subsCancelled++;
              }
            }
          }
        } catch (e) { console.warn("stripe cancel failed for", v.email, e); stripeErrors++; }
      }
    }

    // 2) Delete the Auth logins (deleteUsers takes up to 1000 uids per call).
    let authDeleted = 0;
    for (let i = 0; i < victims.length; i += 1000) {
      const chunk = victims.slice(i, i + 1000).map((v) => v.id);
      try { const r = await auth.deleteUsers(chunk); authDeleted += r.successCount; } catch (e) { console.warn("auth deleteUsers failed:", e); }
    }

    // 3) Delete the user docs.
    for (let i = 0; i < victims.length; i += 400) {
      const batch = db.batch();
      victims.slice(i, i + 400).forEach((v) => batch.delete(db.collection("users").doc(v.id)));
      await batch.commit();
    }

    // 4) Zero the kept Super Admins' own test numbers (wallet balance, membership
    // flags) so every counter in the app starts from zero.
    try {
      const keptBatch = db.batch();
      all.forEach((d: any) => {
        const u = d.data() || {};
        if (String(u.role) === "SUPER_ADMIN") keptBatch.update(d.ref, { creditBalance: 0, memberStudentIds: [] });
      });
      await keptBatch.commit();
    } catch (e) { console.warn("kept-admin zeroing failed:", e); }

    // 5) Purge their data collections wholesale.
    const purged: Record<string, number> = {};
    for (const name of PURGE_COLLECTIONS) {
      try { purged[name] = await purgeCollection(db, name); } catch (e) { console.warn("purge failed:", name, e); purged[name] = -1; }
    }

    res.status(200).json({
      ok: true,
      usersDeleted: victims.length,
      authDeleted,
      keptSuperAdmins: all.size - victims.length,
      subsCancelled,
      stripeErrors,
      stripeConfigured: !!stripe,
      purged,
    });
  } catch (err: any) {
    console.error("reset-users error:", err);
    res.status(500).json({ error: err?.message || "Reset failed." });
  }
}
