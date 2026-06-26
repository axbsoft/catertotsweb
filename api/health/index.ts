// Health check (GET /api/health). Verifies the server can load the Firebase Admin
// SDK AND reach Firestore, so the status-page "Api" monitor actually reflects a
// real outage. Returns 503 when configured-but-unreachable; 200 otherwise.
//   adminConfigured: firebase-admin loaded + FIREBASE_SERVICE_ACCOUNT set
//   dbOk: a tiny Firestore read succeeded
export default async function handler(_req: any, res: any) {
  let adminConfigured = false;
  let dbOk: boolean | null = null;
  try {
    const { getAdmin } = await import("../_lib/firebaseAdmin.js");
    const a = getAdmin();
    adminConfigured = !!a;
    if (a) {
      try { await a.firestore().collection("app_config").limit(1).get(); dbOk = true; }
      // This endpoint is public — log the detail server-side, never echo it.
      catch (e: any) { dbOk = false; console.error("health: firestore read failed:", e?.message || e); }
    }
  } catch (e: any) {
    console.error("health: admin load failed:", e?.message || e);
  }
  // Healthy unless the DB is configured but unreachable (a genuine outage).
  const healthy = adminConfigured ? dbOk !== false : true;
  res.status(healthy ? 200 : 503).json({ ok: healthy, adminConfigured, dbOk, time: new Date().toISOString() });
}
