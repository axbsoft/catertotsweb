// Start the QuickBooks OAuth2 flow. This is a top-level browser navigation, so it
// can't carry an Authorization header — the Firebase ID token is passed as ?token=
// and verified here. Admins only. Redirects to Intuit's consent screen.
//   GET /api/quickbooks/connect?token=<firebaseIdToken>
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { quickbooksConfigured, QBO_AUTHORIZE_URL, QBO_SCOPE, saveQuickbooksConfig } from "../_lib/quickbooks.js";
import { randomUUID } from "crypto";

export default async function handler(req: any, res: any) {
  const a = getAdmin();
  if (!a) { res.status(503).send("QuickBooks is not available."); return; }
  if (!quickbooksConfigured()) { res.status(500).send("QuickBooks keys are not configured on the server."); return; }
  try {
    const token = String(req.query?.token || "");
    let uid: string | null = null;
    try { uid = (await a.auth().verifyIdToken(token)).uid; } catch { /* invalid */ }
    if (!uid) { res.status(401).send("Unauthorized"); return; }
    const usnap = await a.firestore().collection("users").doc(uid).get();
    if (!["ADMIN", "SUPER_ADMIN"].includes(String(usnap.data()?.role || ""))) { res.status(403).send("Admins only."); return; }

    const state = randomUUID();
    await saveQuickbooksConfig({ oauthState: state });
    const params = new URLSearchParams({
      client_id: String(process.env.QUICKBOOKS_CLIENT_ID),
      response_type: "code",
      scope: QBO_SCOPE,
      redirect_uri: String(process.env.QUICKBOOKS_REDIRECT_URI),
      state,
    });
    res.writeHead(302, { Location: `${QBO_AUTHORIZE_URL}?${params.toString()}` });
    res.end();
  } catch (err: any) {
    console.error("quickbooks/connect error:", err);
    res.status(500).send("Could not start QuickBooks connection.");
  }
}
