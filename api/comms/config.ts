// Communications kill switch — read & toggle (Super Admin only).
//   GET  /api/comms/config            → { emailEnabled, notificationsEnabled }
//   POST /api/comms/config { emailEnabled?, notificationsEnabled? }  → updated config
//
// Backs the circuit breaker in api/_lib/commsConfig.ts. Stored in app_config/comms so
// flipping a switch takes effect within seconds, with no redeploy.
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { invalidateCommsConfig } from "../_lib/commsConfig.js";

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (String(caller.data.role) !== "SUPER_ADMIN") { res.status(403).json({ error: "Super Admin only." }); return; }

  const ref = adminSdk.firestore().collection("app_config").doc("comms");

  try {
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const patch: Record<string, any> = {};
      if (typeof body.emailEnabled === "boolean") patch.emailEnabled = body.emailEnabled;
      if (typeof body.notificationsEnabled === "boolean") patch.notificationsEnabled = body.notificationsEnabled;
      if (Object.keys(patch).length === 0) { res.status(400).json({ error: "Nothing to update." }); return; }
      patch.updatedAt = new Date().toISOString();
      patch.updatedByUid = caller.uid;
      patch.updatedByName = String(caller.data.name || caller.data.email || "Super Admin");
      await ref.set(patch, { merge: true });
      invalidateCommsConfig(); // reflect immediately in this instance
    }

    const doc = await ref.get();
    const d = doc.exists ? (doc.data() as any) : {};
    res.status(200).json({
      ok: true,
      emailEnabled: d.emailEnabled !== false,
      notificationsEnabled: d.notificationsEnabled !== false,
      updatedAt: d.updatedAt || null,
      updatedByName: d.updatedByName || null,
    });
  } catch (err: any) {
    console.error("comms/config error:", err);
    res.status(500).json({ error: err?.message || "Request failed." });
  }
}
