// Webhook registry — manage outbound webhook endpoints (Super Admin only).
//   GET    /api/webhooks                      → list all endpoints
//   POST   /api/webhooks { url, label?, events? }            → create
//   POST   /api/webhooks { id, test: true }                  → send a test ping
//   PATCH  /api/webhooks { id, active?, url?, label?, events? } → update
//   DELETE /api/webhooks?id=<id>                             → delete
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { newWebhookSecret, pingWebhook, validateWebhookUrl, WEBHOOK_EVENTS } from "../_lib/webhooks.js";

function shape(id: string, w: any) {
  return {
    id,
    url: w.url,
    label: w.label || null,
    events: Array.isArray(w.events) ? w.events : [],
    active: w.active !== false,
    secret: w.secret || null,
    lastStatus: w.lastStatus ?? null,
    lastEvent: w.lastEvent || null,
    lastDeliveryAt: w.lastDeliveryAt || null,
    failureCount: Number(w.failureCount) || 0,
    autoDisabledAt: w.autoDisabledAt || null,
    autoDisabledReason: w.autoDisabledReason || null,
    createdAt: w.createdAt || null,
    createdByName: w.createdByName || null,
  };
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (String(caller.data.role) !== "SUPER_ADMIN") { res.status(403).json({ error: "Super Admin only." }); return; }

  const col = adminSdk.firestore().collection("webhooks");

  try {
    // Parse inside try so a malformed JSON body returns the handler's 500 rather than
    // escaping as an unhandled rejection.
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (req.method === "GET") {
      const snap = await col.orderBy("createdAt", "desc").get().catch(async () => col.get());
      res.status(200).json({ ok: true, events: WEBHOOK_EVENTS, webhooks: snap.docs.map((d: any) => shape(d.id, d.data())) });
      return;
    }

    if (req.method === "POST") {
      // Test an existing endpoint.
      if (body.id && body.test) {
        const ref = col.doc(String(body.id));
        const doc = await ref.get();
        if (!doc.exists) { res.status(404).json({ error: "Webhook not found." }); return; }
        await pingWebhook(ref, doc.data());
        const fresh = await ref.get();
        res.status(200).json({ ok: true, webhook: shape(fresh.id, fresh.data()) });
        return;
      }
      // Rotate an endpoint's signing secret (old secret stops working immediately).
      if (body.id && body.rotate) {
        const ref = col.doc(String(body.id));
        const doc = await ref.get();
        if (!doc.exists) { res.status(404).json({ error: "Webhook not found." }); return; }
        await ref.set({ secret: newWebhookSecret(), secretRotatedAt: new Date().toISOString() }, { merge: true });
        const fresh = await ref.get();
        res.status(200).json({ ok: true, webhook: shape(fresh.id, fresh.data()) });
        return;
      }
      // Create a new endpoint (SSRF-guarded).
      const urlErr = await validateWebhookUrl(body.url);
      if (urlErr) { res.status(400).json({ error: urlErr }); return; }
      // Default to an empty list, which means "all events" (including ones added later) —
      // so an endpoint never silently misses new event types.
      const events = Array.isArray(body.events) && body.events.length
        ? body.events.filter((e: string) => (WEBHOOK_EVENTS as readonly string[]).includes(e))
        : [];
      const doc = {
        url: String(body.url).trim(),
        label: String(body.label || "").trim() || null,
        events,
        active: true,
        secret: newWebhookSecret(),
        failureCount: 0,
        createdAt: new Date().toISOString(),
        createdByUid: caller.uid,
        createdByName: String(caller.data.name || caller.data.email || "Super Admin"),
      };
      const ref = await col.add(doc);
      res.status(200).json({ ok: true, webhook: shape(ref.id, doc) });
      return;
    }

    if (req.method === "PATCH") {
      if (!body.id) { res.status(400).json({ error: "Missing id." }); return; }
      const ref = col.doc(String(body.id));
      const patch: Record<string, any> = {};
      if (typeof body.active === "boolean") {
        patch.active = body.active;
        // Resuming (manually or after an auto-pause) clears the failure streak so it
        // isn't immediately re-disabled.
        if (body.active) { patch.failureCount = 0; patch.autoDisabledAt = null; patch.autoDisabledReason = null; }
      }
      if (typeof body.url === "string") { const e = await validateWebhookUrl(body.url); if (e) { res.status(400).json({ error: e }); return; } patch.url = body.url.trim(); }
      if (typeof body.label === "string") patch.label = body.label.trim() || null;
      if (Array.isArray(body.events)) patch.events = body.events.filter((e: string) => (WEBHOOK_EVENTS as readonly string[]).includes(e));
      if (Object.keys(patch).length === 0) { res.status(400).json({ error: "Nothing to update." }); return; }
      await ref.set(patch, { merge: true });
      const fresh = await ref.get();
      res.status(200).json({ ok: true, webhook: shape(fresh.id, fresh.data()) });
      return;
    }

    if (req.method === "DELETE") {
      const id = String(req.query?.id || body.id || "");
      if (!id) { res.status(400).json({ error: "Missing id." }); return; }
      await col.doc(id).delete();
      res.status(200).json({ ok: true, deleted: id });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("webhooks registry error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
