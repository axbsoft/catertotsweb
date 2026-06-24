// Server-side Firebase Admin SDK initialiser.
//
// The Admin SDK bypasses Firestore security rules, so it is ONLY ever loaded in
// trusted serverless functions (never in the browser bundle). It makes the
// money-critical writes — confirming paid orders, issuing wallet credit, paying
// referral rewards — that the browser must NOT be trusted to do.
//
// This project is ESM ("type": "module"), so we import firebase-admin's MODULAR
// entry points (firebase-admin/app, /firestore, /auth) instead of the CommonJS
// default `import admin from "firebase-admin"`. The CJS default fails to load on
// Vercel's ESM runtime (FUNCTION_INVOCATION_FAILED). A small compat shim keeps
// the existing `adminSdk.firestore()` / `adminSdk.firestore.FieldValue` /
// `adminSdk.auth()` call sites working unchanged.
//
// Configure with one env var (Vercel → Settings → Environment Variables):
//   FIREBASE_SERVICE_ACCOUNT = <the full service-account JSON, as one value>
// If it is not set, getAdmin() returns null and callers respond with
// { configured: false } so the client falls back gracefully.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore, FieldValue } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getMessaging } from "firebase-admin/messaging";
import { getStorage } from "firebase-admin/storage";

let cached: any = null;

export function getAdmin(): any {
  if (cached) return cached;

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) return null;

  try {
    const serviceAccount = JSON.parse(raw);
    // Service-account JSON pasted into an env var often arrives with escaped
    // newlines in the private key — normalise them so cert() can parse it.
    if (serviceAccount.private_key) {
      serviceAccount.private_key = String(serviceAccount.private_key).replace(/\\n/g, "\n");
    }

    const app = getApps().length ? getApps()[0] : initializeApp({ credential: cert(serviceAccount) });
    const db = getFirestore(app);
    const auth = getAuth(app);

    // Compat shim: mimic the classic `admin` namespace surface the callers use.
    const firestoreFn: any = () => db;
    firestoreFn.FieldValue = FieldValue;

    cached = { firestore: firestoreFn, auth: () => auth, messaging: () => getMessaging(app), storage: () => getStorage(app) };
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

// Parse a serverless request body that may arrive as a string or pre-parsed object.
export function parseBody(req: any): any {
  try {
    return typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
  } catch {
    return {};
  }
}

// Verify the caller AND load their user doc. Returns { uid, data } or null when
// unauthenticated / no admin SDK. Callers do role checks on the returned data.role.
export async function getCaller(req: any): Promise<{ uid: string; data: any } | null> {
  const a = getAdmin();
  if (!a) return null;
  const uid = await verifyCaller(req);
  if (!uid) return null;
  const snap = await a.firestore().collection("users").doc(uid).get();
  return { uid, data: snap.exists ? (snap.data() as any) : {} };
}

