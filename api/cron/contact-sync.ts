// Nightly contact reconciler (vercel.json cron). Safety net for the real-time ping in
// /api/contacts/new: if a browser closed before the ping fired, this sweep finds any
// parent/school account never pushed to webhooks (no `webhookSyncedAt`) and dispatches
// contact.created for it. Bounded per run; the rest are caught on the next night.
//
// Security: same CRON_SECRET gate as the other cron jobs (Bearer header or ?key=).
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { dispatchWebhooks, buildContactPayload } from "../_lib/webhooks.js";

const MAX_PER_RUN = 200;

export default async function handler(req: any, res: any) {
  const secret = process.env.CRON_SECRET;
  if (!secret) { res.status(503).json({ error: "CRON_SECRET is not configured." }); return; }
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  const qs = req.query?.key || "";
  if (auth !== `Bearer ${secret}` && qs !== secret) { res.status(401).json({ error: "Unauthorized" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const db = adminSdk.firestore();
    // Only bother if at least one active webhook exists.
    const hooks = await db.collection("webhooks").where("active", "==", true).get().catch(() => null);
    if (!hooks || hooks.empty) { res.status(200).json({ ok: true, synced: 0, reason: "no active webhooks" }); return; }

    const snap = await db.collection("users").where("role", "in", ["PARENT", "SCHOOL_ADMIN"]).get();
    let synced = 0, skipped = 0;
    for (const doc of snap.docs) {
      const u = doc.data() as any;
      if (u.webhookSyncedAt) { skipped++; continue; }
      if (synced >= MAX_PER_RUN) break;
      await dispatchWebhooks(adminSdk, "contact.created", buildContactPayload(doc.id, u));
      await doc.ref.set({ webhookSyncedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
      synced++;
    }
    res.status(200).json({ ok: true, synced, skipped, remaining: Math.max(0, snap.size - skipped - synced) });
  } catch (err: any) {
    console.error("contact-sync error:", err);
    res.status(500).json({ error: err?.message || "Sync failed." });
  }
}
