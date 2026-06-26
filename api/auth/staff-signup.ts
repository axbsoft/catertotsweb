// Hidden staff/driver signup. Reached via a private link that carries a secret code
// (STAFF_SIGNUP_CODE). Creates a Firebase Auth user + a users doc with an internal
// role (STAFF or DRIVER) so team members don't sign up through the parent flow.
// Client rules can't create non-PARENT users, so this runs server-side (Admin SDK).
//
//   POST /api/auth/staff-signup { code, name, email, password, role: 'STAFF'|'DRIVER' }
import { getAdmin, parseBody } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit, clientIp } from "../_lib/rateLimit.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  const expected = process.env.STAFF_SIGNUP_CODE;
  if (!expected) { res.status(200).json({ configured: false, error: "Staff signup isn't enabled." }); return; }

  try {
    // The signup code is a single shared secret — throttle by IP so it can't be
    // brute-forced into creating privileged STAFF/DRIVER accounts.
    if (await enforceRateLimit(res, adminSdk, `staff-signup:${clientIp(req)}`, { limit: 5, windowSec: 600 })) return;

    const body = parseBody(req);
    if (String(body.code || "") !== expected) { res.status(403).json({ error: "Invalid or missing signup code." }); return; }

    const name = String(body.name || "").trim();
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    const role = body.role === "DRIVER" ? "DRIVER" : "STAFF";
    if (!name || !email || password.length < 8) { res.status(400).json({ error: "Name, email, and an 8+ character password are required." }); return; }

    const auth = adminSdk.auth();
    let uid: string;
    try {
      const u = await auth.createUser({ email, password, displayName: name });
      uid = u.uid;
    } catch (e: any) {
      if (e?.code === "auth/email-already-exists") { res.status(409).json({ error: "That email already has an account." }); return; }
      throw e;
    }

    await adminSdk.firestore().collection("users").doc(uid).set({
      id: uid, email, name, role,
      payType: "hourly",
      creditBalance: 0,
      createdAt: new Date().toISOString(),
    });

    res.status(200).json({ ok: true });
  } catch (err: any) {
    console.error("staff-signup error:", err);
    res.status(500).json({ error: err?.message || "Could not create the account." });
  }
}
