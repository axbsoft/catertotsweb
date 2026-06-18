// Lightweight diagnostic endpoint (GET /api/health). Reports whether the server
// can load the Firebase Admin SDK and whether the credential is configured —
// without exposing any secret. Used to verify the ESM fix + env setup.
//
// - adminConfigured: true  → firebase-admin loaded AND FIREBASE_SERVICE_ACCOUNT is set (fully working)
// - adminConfigured: false, no adminError → loaded fine, but FIREBASE_SERVICE_ACCOUNT is NOT set
// - adminError present      → firebase-admin still fails to load (paste this to debug)
export default async function handler(_req: any, res: any) {
  let adminConfigured = false;
  let adminError: string | null = null;
  try {
    const { getAdmin } = await import("./_lib/firebaseAdmin.js");
    adminConfigured = !!getAdmin();
  } catch (e: any) {
    adminError = String(e?.message || e);
  }
  res.status(200).json({ ok: true, adminConfigured, adminError, time: new Date().toISOString() });
}
