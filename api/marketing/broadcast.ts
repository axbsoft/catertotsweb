// Admin marketing broadcast: send a one-off notification (bell + web push) to a
// customer audience — e.g. "🎉 10% off for July 4th". Admin/owner only. Reuses
// createNotification so each recipient gets the in-app alert AND a push.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { fanOutCampaign } from "../_lib/marketing.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const callerSnap = await adminSdk.firestore().collection("users").doc(uid).get();
    const callerData = callerSnap.exists ? (callerSnap.data() as any) : {};
    const role = String(callerData.role || "");
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") { res.status(403).json({ error: "Admins only." }); return; }
    const sentByName = String(callerData.name || callerData.email || "Staff");

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    if (!String(body.message || "").trim()) { res.status(400).json({ error: "Enter a message." }); return; }

    const sent = await fanOutCampaign(adminSdk, {
      title: body.title, message: body.message, audience: body.audience,
      icon: body.icon, link: body.link, schoolIds: body.schoolIds, alsoBanner: body.alsoBanner,
    }, { uid, name: sentByName });

    res.status(200).json({ ok: true, sent });
  } catch (err: any) {
    console.error("marketing broadcast error:", err);
    res.status(500).json({ error: err.message || "Failed to send the campaign." });
  }
}
