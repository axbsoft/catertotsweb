// QuickBooks Online (QBO) integration — server-side only (Admin SDK).
// OAuth2 tokens live in app_config/quickbooks (never exposed to the browser).
// Configure with env vars (Vercel):
//   QUICKBOOKS_CLIENT_ID, QUICKBOOKS_CLIENT_SECRET, QUICKBOOKS_REDIRECT_URI
//   QUICKBOOKS_ENV = sandbox | production   (default: sandbox)
// When the keys aren't set, quickbooksConfigured() is false and callers respond
// { configured:false } so the UI degrades gracefully.
import { getAdmin } from "./firebaseAdmin.js";

const ENV = () => (process.env.QUICKBOOKS_ENV || "sandbox").toLowerCase();
const API_BASE = () => (ENV() === "production" ? "https://quickbooks.api.intuit.com" : "https://sandbox-quickbooks.api.intuit.com");
const TOKEN_URL = "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
export const QBO_AUTHORIZE_URL = "https://appcenter.intuit.com/connect/oauth2";
export const QBO_SCOPE = "com.intuit.quickbooks.accounting";
export const QBO_ENV = ENV;

export function quickbooksConfigured(): boolean {
  return !!process.env.QUICKBOOKS_CLIENT_ID && !!process.env.QUICKBOOKS_CLIENT_SECRET && !!process.env.QUICKBOOKS_REDIRECT_URI;
}
function basicAuth(): string {
  return "Basic " + Buffer.from(`${process.env.QUICKBOOKS_CLIENT_ID}:${process.env.QUICKBOOKS_CLIENT_SECRET}`).toString("base64");
}

export async function getQuickbooksConfig(): Promise<any | null> {
  const a = getAdmin(); if (!a) return null;
  const snap = await a.firestore().collection("app_config").doc("quickbooks").get();
  return snap.exists ? snap.data() : null;
}
export async function saveQuickbooksConfig(patch: any): Promise<void> {
  const a = getAdmin(); if (!a) return;
  await a.firestore().collection("app_config").doc("quickbooks").set({ ...patch, updatedAt: new Date().toISOString() }, { merge: true });
}

async function tokenRequest(params: Record<string, string>): Promise<any> {
  const r = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { Authorization: basicAuth(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(params),
  });
  const d = await r.json().catch(() => ({}));
  if (!d.access_token) throw new Error(d.error_description || d.error || "QuickBooks token request failed");
  return d;
}
export function exchangeCodeForTokens(code: string): Promise<any> {
  return tokenRequest({ grant_type: "authorization_code", code, redirect_uri: String(process.env.QUICKBOOKS_REDIRECT_URI) });
}

// A valid access token, refreshing if needed. Returns null when not connected.
export async function getValidAccess(): Promise<{ accessToken: string; realmId: string } | null> {
  const cfg = await getQuickbooksConfig();
  if (!cfg?.refreshToken || !cfg?.realmId) return null;
  const now = Date.now();
  if (cfg.accessToken && cfg.accessTokenExpiresAt && now < cfg.accessTokenExpiresAt - 60000) {
    return { accessToken: cfg.accessToken, realmId: cfg.realmId };
  }
  const d = await tokenRequest({ grant_type: "refresh_token", refresh_token: cfg.refreshToken });
  const patch = {
    accessToken: d.access_token,
    refreshToken: d.refresh_token || cfg.refreshToken,
    accessTokenExpiresAt: now + (Number(d.expires_in) || 3600) * 1000,
    refreshTokenExpiresAt: now + (Number(d.x_refresh_token_expires_in) || 8640000) * 1000,
  };
  await saveQuickbooksConfig(patch);
  return { accessToken: patch.accessToken, realmId: cfg.realmId };
}

// Authenticated QBO API call (v3/company/{realmId}/...).
export async function qboRequest(path: string, init: any = {}): Promise<any> {
  const access = await getValidAccess();
  if (!access) throw new Error("QuickBooks is not connected.");
  const sep = path.includes("?") ? "&" : "?";
  const url = `${API_BASE()}/v3/company/${access.realmId}/${path}${sep}minorversion=70`;
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${access.accessToken}`, Accept: "application/json", "Content-Type": "application/json", ...(init.headers || {}) } });
  const text = await r.text();
  let json: any = {}; try { json = text ? JSON.parse(text) : {}; } catch { /* non-JSON */ }
  if (!r.ok) throw new Error(json?.Fault?.Error?.[0]?.Message || json?.Fault?.Error?.[0]?.Detail || `QuickBooks error ${r.status}`);
  return json;
}
export function qboQuery(query: string): Promise<any> {
  return qboRequest(`query?query=${encodeURIComponent(query)}`, { method: "GET" });
}

// Push every closed shift in [from,to] to QBO as a TimeActivity. Idempotent:
// entries already carrying quickbooksTimeActivityId are skipped, so a rolling
// window can be re-run safely. Shared by the manual sync + the nightly cron.
export async function syncTimesheets(from: string, to: string): Promise<any> {
  const a = getAdmin();
  if (!a) return { error: "Unavailable" };
  const db = a.firestore();
  const snap = await db.collection("time_entries").where("date", ">=", from).where("date", "<=", to).get();
  const usersSnap = await db.collection("users").get();
  const empByUser = new Map<string, string>();
  usersSnap.forEach((d: any) => { const u = d.data() || {}; if (u.quickbooksEmployeeId) empByUser.set(d.id, String(u.quickbooksEmployeeId)); });

  let synced = 0, alreadySynced = 0, unmapped = 0, errorCount = 0;
  const unmappedNames = new Set<string>();
  const errors: string[] = [];
  for (const doc of snap.docs) {
    const t = doc.data() || {};
    if (!t.clockOutAt) continue;
    if (t.quickbooksTimeActivityId) { alreadySynced++; continue; }
    const empId = empByUser.get(t.userId);
    if (!empId) { unmapped++; unmappedNames.add(t.userName || "Unknown"); continue; }
    const mins = Math.max(0, Number(t.durationMins) || 0);
    const payload = {
      NameOf: "Employee",
      EmployeeRef: { value: empId },
      TxnDate: t.date,
      Hours: Math.floor(mins / 60),
      Minutes: mins % 60,
      Description: `CaterTots shift ${t.date} (${(t.role || "").toLowerCase()})`,
    };
    try {
      const r = await qboRequest("timeactivity", { method: "POST", body: JSON.stringify(payload) });
      const id = r?.TimeActivity?.Id;
      if (id) { await doc.ref.set({ quickbooksTimeActivityId: id, quickbooksSyncedAt: new Date().toISOString() }, { merge: true }); synced++; }
      else errorCount++;
    } catch (e: any) {
      errorCount++;
      if (errors.length < 5) errors.push(`${t.userName || t.userId}: ${e?.message || "failed"}`);
    }
  }
  return { synced, alreadySynced, unmapped, unmappedNames: Array.from(unmappedNames), errorCount, errors };
}
