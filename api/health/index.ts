// Health check (GET /api/health). Verifies the server can load the Firebase Admin
// SDK AND reach Firestore, so the status-page "Api" monitor actually reflects a
// real outage. Returns 503 when configured-but-unreachable; 200 otherwise.
//   adminConfigured: firebase-admin loaded + FIREBASE_SERVICE_ACCOUNT set
//   dbOk: a tiny Firestore read succeeded
export default async function handler(_req: any, res: any) {
  let adminConfigured = false;
  let adminError: string | null = null;
  let dbOk: boolean | null = null;
  try {
    const { getAdmin } = await import("../_lib/firebaseAdmin.js");
    const a = getAdmin();
    adminConfigured = !!a;
    if (a) {
      try { await a.firestore().collection("app_config").limit(1).get(); dbOk = true; }
      catch (e: any) { dbOk = false; adminError = String(e?.message || e); }
    }
  } catch (e: any) {
    adminError = String(e?.message || e);
  }
  // Healthy unless the DB is configured but unreachable (a genuine outage).
  const healthy = adminConfigured ? dbOk !== false : true;
  res.status(healthy ? 200 : 503).json({ ok: healthy, adminConfigured, dbOk, adminError, time: new Date().toISOString() });
}
