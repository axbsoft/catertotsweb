// Email a support conversation transcript to the customer. Staff-only. The client
// passes the already-formatted lines (it has them loaded); the server just sends.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { sendEmail, emailLayout, escapeHtml } from "../_lib/email.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const snap = await adminSdk.firestore().collection("users").doc(uid).get();
    const role = snap.exists ? String((snap.data() as any).role || "") : "";
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(role)) { res.status(403).json({ error: "Staff only." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const to = String(body.to || "");
    const name = String(body.name || "");
    const lines: string[] = Array.isArray(body.lines) ? body.lines.map((l: any) => String(l)) : [];
    if (!to || lines.length === 0) { res.status(400).json({ error: "Missing recipient or transcript." }); return; }

    const rows = lines.map((l) => `<p style="margin:4px 0;color:#57534e;font-size:14px">${escapeHtml(l)}</p>`).join("");
    const html = await emailLayout({
      heading: "Your support conversation",
      bodyHtml: `<p style="margin:0 0 12px">Hi ${escapeHtml(name) || "there"}, here's a copy of our conversation:</p>
        <div style="background:#fafaf9;border:1px solid #f5f5f4;border-radius:14px;padding:14px 16px">${rows}</div>
        <p style="margin:14px 0 0">Reply to this email or message us in the app anytime. — CaterTots Support</p>`,
    });
    const ok = await sendEmail({ to, subject: "Your CaterTots support conversation", html, text: lines.join("\n") });
    res.status(200).json({ ok });
  } catch (err: any) {
    res.status(500).json({ error: err.message || "Failed to send the transcript." });
  }
}
