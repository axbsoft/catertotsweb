// Server-side Firebase Admin SDK initialiser.
//
// The Admin SDK bypasses Firestore security rules, so it is ONLY ever loaded in
// trusted serverless functions (never in the browser bundle). It is used to make
// the money-critical writes — confirming paid orders and issuing wallet credit —
// that the browser must NOT be trusted to do.
//
// Configure with a single env var on the server (Vercel → Settings → Environment
// Variables):
//   FIREBASE_SERVICE_ACCOUNT = <the full service-account JSON, as one line>
// Generate it in Firebase Console → Project settings → Service accounts →
// "Generate new private key". If it is not set, getAdmin() returns null and the
// caller responds with { configured: false } so the client can fall back.
import admin from "firebase-admin";

let cached: typeof admin | null = null;

export function getAdmin(): typeof admin | null {
  if (cached) return cached;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;

  try {
    const serviceAccount = JSON.parse(raw);
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
      });
    }
    cached = admin;
    return cached;
  } catch (e) {
    console.error("Failed to initialise Firebase Admin SDK:", e);
    return null;
  }
}

// Verify a Firebase ID token sent by the client (Authorization: Bearer <token>)
// and return the caller's uid, or null if invalid/missing.
export async function verifyCaller(req: any): Promise<string | null> {
  const a = getAdmin();
  if (!a) return null;
  const header = req.headers?.authorization || req.headers?.Authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return null;
  try {
    const decoded = await a.auth().verifyIdToken(token);
    return decoded.uid;
  } catch (e) {
    console.warn("ID token verification failed:", e);
    return null;
  }
}
