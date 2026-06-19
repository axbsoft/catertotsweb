// Admin endpoint: grant Lunch Fund money to a family as wallet credit. Verifies the
// caller's token AND that they're an ADMIN/SUPER_ADMIN before moving any money.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { grantFromLunchFund } from "../_lib/lunchFund.js";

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
    // Granting money is restricted to admins/owners.
    const callerSnap = await adminSdk.firestore().collection("users").doc(uid).get();
    const role = callerSnap.exists ? String((callerSnap.data() as any).role || "") : "";
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") {
      res.status(403).json({ error: "Admins only." });
      return;
    }
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const recipientUid = String(body.recipientUid || "");
    const amount = Number(body.amount) || 0;
    const result = await grantFromLunchFund(adminSdk, { recipientUid, amount, byUid: uid });
    res.status(200).json({ ok: true, ...result });
  } catch (err: any) {
    console.error("lunch fund grant error:", err);
    res.status(400).json({ error: err.message || "Failed to grant from the fund." });
  }
}
