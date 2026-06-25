// Post-signup contact ping. The browser calls this right after creating a parent/school
// account so the new contact is pushed to every webhook (→ your email/CRM tools) in near
// real time. Idempotent: a `webhookSyncedAt` stamp means the nightly reconciler won't
// double-send. Auth: the caller must be the freshly-created user themselves.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { dispatchWebhooks, buildContactPayload } from "../_lib/webhooks.js";
import { enforceRateLimit } from "../_lib/rateLimit.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (await enforceRateLimit(res, adminSdk, `contact:${uid}`, { limit: 10, windowSec: 60 })) return;

    const ref = adminSdk.firestore().collection("users").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) { res.status(404).json({ error: "User not found." }); return; }
    const u = snap.data() as any;
    if (u.webhookSyncedAt) { res.status(200).json({ ok: true, alreadySynced: true }); return; } // idempotent

    const payload = buildContactPayload(uid, u);
    const dispatched = await dispatchWebhooks(adminSdk, "contact.created", payload);
    // A school account is also a distinct school.created event.
    if (payload.type === "school") await dispatchWebhooks(adminSdk, "school.created", payload);
    await ref.set({ webhookSyncedAt: new Date().toISOString() }, { merge: true }).catch(() => {});
    res.status(200).json({ ok: true, dispatched });
  } catch (err: any) {
    console.error("contacts/new error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
