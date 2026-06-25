// Public one-click unsubscribe from marketing email. Linked from every blast footer.
//   GET /api/unsubscribe?u=<uid>&t=<token>
// Verifies the HMAC token, flips commPrefs.marketing = false, and returns a tiny
// confirmation page. Always responds with HTML (it's opened in a browser).
import { getAdmin } from "./_lib/firebaseAdmin.js";
import { verifyUnsub } from "./_lib/unsub.js";
import { rateLimit, clientIp } from "./_lib/rateLimit.js";

function page(title: string, body: string): string {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
  <body style="margin:0;background:#FFFCF4;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center">
    <div style="max-width:440px;background:#fff;border:1px solid #eee;border-radius:24px;padding:36px;text-align:center;margin:16px">
      <div style="font-size:36px;margin-bottom:8px">🍎</div>
      <h1 style="margin:0 0 10px;font-size:22px;font-weight:900;color:#292524">${title}</h1>
      <p style="margin:0;font-size:15px;color:#57534e;line-height:1.55">${body}</p>
      <a href="https://catertots.com" style="display:inline-block;margin-top:20px;color:#2F8F4F;font-weight:800;text-decoration:none">Back to CaterTots →</a>
    </div>
  </body></html>`;
}

export default async function handler(req: any, res: any) {
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  const uid = String(req.query?.u || "");
  const token = String(req.query?.t || "");

  // Public endpoint — throttle by IP (the HMAC token already scopes it per user).
  const rl = await rateLimit(getAdmin(), `unsub:${clientIp(req)}`, { limit: 20, windowSec: 60 });
  if (!rl.ok) { res.status(429).send(page("Slow down", "Too many requests — please try again in a moment.")); return; }

  if (!verifyUnsub(uid, token)) {
    res.status(400).send(page("Link expired", "This unsubscribe link isn't valid. You can manage all email preferences in your account settings."));
    return;
  }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).send(page("Unsubscribed", "You're unsubscribed from marketing emails.")); return; }

  try {
    const ref = adminSdk.firestore().collection("users").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) { res.status(200).send(page("Unsubscribed", "You're unsubscribed from marketing emails.")); return; }
    const u = snap.data() as any;
    await ref.set({ commPrefs: { ...(u.commPrefs || {}), marketing: false } }, { merge: true });
    res.status(200).send(page("You're unsubscribed", "You won't receive promotional emails from us anymore. Important account &amp; order emails will still come through. You can turn marketing back on anytime in your account settings."));
  } catch (err: any) {
    console.error("unsubscribe error:", err);
    res.status(200).send(page("Unsubscribed", "You're unsubscribed from marketing emails."));
  }
}
