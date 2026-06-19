// Notifies the support team that a customer sent a chat message. A parent's browser
// can't write a notification to an admin (security rules forbid it), so the customer
// calls this with their Firebase ID token and the server fans the alert out to all
// staff via the Admin SDK.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { notifyStaff } from "../_lib/notify.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }

  const adminSdk = getAdmin();
  if (!adminSdk) {
    res.status(200).json({ configured: false });
    return;
  }

  try {
    const uid = await verifyCaller(req);
    if (!uid) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const preview = String(body.preview || "").slice(0, 140);

    // Name the sender from their own user doc (don't trust the client).
    let name = "A customer";
    try {
      const snap = await adminSdk.firestore().collection("users").doc(uid).get();
      if (snap.exists) name = (snap.data() as any).name || name;
    } catch { /* fall back to generic name */ }

    await notifyStaff(adminSdk, {
      type: "support",
      icon: "💬",
      title: "New support message",
      message: preview ? `${name}: ${preview}` : `${name} sent a message`,
      link: "support",
    });

    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("support notify error:", err);
    res.status(500).json({ error: err.message || "Failed to notify support." });
  }
}
