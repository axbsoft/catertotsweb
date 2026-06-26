// Kitchen PIN management. Lets a CaterTots admin set/clear the kitchen-display PIN
// from inside the app instead of editing the KITCHEN_PIN env var in Vercel.
//
//   GET  /api/kitchen/config            (admin) -> { configured, hasPin }
//   POST /api/kitchen/config { pin }    (admin) -> sets the PIN ("" clears it)
//
// The PIN is stored HASHED (sha256 + per-record salt) in Firestore app_config/kitchen,
// never in plaintext. production.ts checks against this doc first, then falls back to
// the KITCHEN_PIN env var for backwards compatibility.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

export function hashPin(pin: string, salt: string): string {
  return createHash("sha256").update(`${salt}:${pin}`).digest("hex");
}

// Constant-time compare of two equal-length hex digests (avoids a timing side-channel
// on the PIN). Unequal lengths can't match, so return false without leaking via timing.
function timingSafeEqualHex(a: string, b: string): boolean {
  const ba = Buffer.from(String(a || ""), "hex");
  const bb = Buffer.from(String(b || ""), "hex");
  return ba.length > 0 && ba.length === bb.length && timingSafeEqual(ba, bb);
}

// Verify a kitchen PIN against the stored hash (Firestore app_config/kitchen),
// falling back to the KITCHEN_PIN env var. Returns:
//   "unconfigured" — no PIN set anywhere (caller should report { configured: false })
//   "ok"           — the supplied PIN matches
//   "invalid"      — a PIN is configured but the supplied one is wrong/missing
export async function verifyKitchenPin(db: any, pin: string): Promise<"unconfigured" | "ok" | "invalid"> {
  const supplied = String(pin || "").trim();
  let stored: { pinHash?: string; salt?: string } = {};
  try {
    const snap = await db.collection("app_config").doc("kitchen").get();
    if (snap.exists) stored = snap.data() || {};
  } catch { /* fall through to env var */ }

  if (stored.pinHash && stored.salt) {
    if (!supplied) return "invalid";
    return timingSafeEqualHex(hashPin(supplied, stored.salt), stored.pinHash) ? "ok" : "invalid";
  }

  const envPin = String(process.env.KITCHEN_PIN || "").trim();
  if (!envPin) return "unconfigured";
  if (!supplied) return "invalid";
  // Hash both sides so the constant-time compare runs on equal-length digests and
  // doesn't leak the env PIN's length.
  const sa = createHash("sha256").update(supplied).digest();
  const sb = createHash("sha256").update(envPin).digest();
  return timingSafeEqual(sa, sb) ? "ok" : "invalid";
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

    const db = adminSdk.firestore();
    const ref = db.collection("app_config").doc("kitchen");

    if (req.method === "GET") {
      const snap = await ref.get();
      const hasPin = !!(snap.exists && snap.data()?.pinHash) || !!String(process.env.KITCHEN_PIN || "").trim();
      res.status(200).json({ configured: true, hasPin });
      return;
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const pin = String(body.pin ?? "").trim();
      if (pin === "") {
        await ref.set({ pinHash: null, salt: null, updatedAt: new Date().toISOString(), updatedBy: caller.uid }, { merge: true });
        res.status(200).json({ ok: true, hasPin: !!String(process.env.KITCHEN_PIN || "").trim() });
        return;
      }
      if (!/^\d{4,8}$/.test(pin)) { res.status(400).json({ error: "PIN must be 4–8 digits." }); return; }
      const salt = randomBytes(12).toString("hex");
      await ref.set({ pinHash: hashPin(pin, salt), salt, updatedAt: new Date().toISOString(), updatedBy: caller.uid }, { merge: true });
      res.status(200).json({ ok: true, hasPin: true });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("kitchen config error:", err);
    res.status(500).json({ error: err.message || "Failed to update kitchen PIN." });
  }
}
