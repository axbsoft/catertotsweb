// QuickBooks OAuth2 redirect target. Intuit sends ?code, ?state, ?realmId here.
// Verifies state, exchanges the code for tokens, stores them, and bounces back
// to the app. No app auth header (Intuit is the caller) — state is the CSRF guard.
//   GET /api/quickbooks/callback?code=...&state=...&realmId=...
import { exchangeCodeForTokens, getQuickbooksConfig, saveQuickbooksConfig, qboRequest } from "../_lib/quickbooks.js";

export default async function handler(req: any, res: any) {
  const back = (status: string) => { res.writeHead(302, { Location: `/?quickbooks=${status}` }); res.end(); };
  try {
    const code = String(req.query?.code || "");
    const state = String(req.query?.state || "");
    const realmId = String(req.query?.realmId || "");
    const cfg = await getQuickbooksConfig();
    if (!code || !realmId || !state || state !== cfg?.oauthState) { back("error"); return; }

    const d = await exchangeCodeForTokens(code);
    const now = Date.now();
    await saveQuickbooksConfig({
      realmId,
      accessToken: d.access_token,
      refreshToken: d.refresh_token,
      accessTokenExpiresAt: now + (Number(d.expires_in) || 3600) * 1000,
      refreshTokenExpiresAt: now + (Number(d.x_refresh_token_expires_in) || 8640000) * 1000,
      connectedAt: new Date().toISOString(),
      oauthState: null,
    });
    // Stash the company name for display (best-effort).
    try { const info = await qboRequest(`companyinfo/${realmId}`, { method: "GET" }); const name = info?.CompanyInfo?.CompanyName; if (name) await saveQuickbooksConfig({ companyName: name }); } catch { /* ignore */ }
    back("connected");
  } catch (err: any) {
    console.error("quickbooks/callback error:", err);
    back("error");
  }
}
