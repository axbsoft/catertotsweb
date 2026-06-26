// Per-staff email signature. Each staff member stores their own signature on their
// user doc (Admin SDK, so no client Firestore rules needed); the email-blast delivery
// appends it to the bottom of the emails THEY send.
//
//   GET  /api/marketing/signature            → { signature }   (staff)
//   POST /api/marketing/signature  { signature }               (staff) — save own
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";

const STAFF = ["ADMIN", "SUPER_ADMIN", "STAFF"];

// Signatures can be pasted HTML from other apps — strip anything unsafe before storing.
function sanitize(html: string): string {
  return String(html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<\/?(script|style|head|meta|link|title|html|body|o:p)[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*"[^"]*"/gi, "")
    .replace(/\son\w+\s*=\s*'[^']*'/gi, "")
    .replace(/\son\w+\s*=\s*[^\s>]+/gi, "")
    .replace(/javascript:/gi, "")
    .trim();
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, signature: "" }); return; }
  const db = adminSdk.firestore();

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const snap = await db.collection("users").doc(uid).get();
    const role = snap.exists ? String((snap.data() as any).role || "") : "";
    if (!STAFF.includes(role)) { res.status(403).json({ error: "Staff only." }); return; }

    if (req.method === "GET") {
      res.status(200).json({ ok: true, signature: snap.exists ? String((snap.data() as any).emailSignature || "") : "" });
      return;
    }
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
      const signature = sanitize(String(body.signature || "").slice(0, 20000));
      await db.collection("users").doc(uid).set({ emailSignature: signature }, { merge: true });
      res.status(200).json({ ok: true });
      return;
    }
    res.status(405).json({ error: "Method not allowed" });
  } catch (e: any) {
    console.error("signature error:", e);
    res.status(500).json({ error: e?.message || "Signature request failed." });
  }
}
