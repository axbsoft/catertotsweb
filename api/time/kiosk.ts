// Front-desk time-clock kiosk (shared tablet). Staff enter a personal number to
// clock in/out — no individual login. Public clock action is gated by a kiosk code
// (set by an admin, stored in app_config/timeclock). All writes via Admin SDK.
//
//   POST /api/time/kiosk { action:'set-code', code }      (admin) — set the kiosk code
//   POST /api/time/kiosk { action:'verify', code }        (public) — tablet unlock check
//   POST /api/time/kiosk { action:'clock', code, number } (public) — clock in, or (if
//        already on shift) return the choice menu state
//   POST /api/time/kiosk { action:'break', code, number } (public) — start / end a break
//   POST /api/time/kiosk { action:'out',   code, number } (public) — end the shift
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { enforceRateLimit, clientIp } from "../_lib/rateLimit.js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Kiosk code is stored HASHED (sha256 + per-record salt), never plaintext.
const hashCode = (code: string, salt: string) => createHash("sha256").update(`${salt}:${code}`).digest("hex");
// Constant-time compare of two equal-length hex digests.
const safeEqualHex = (a: string, b: string) => {
  const ba = Buffer.from(a || "", "hex"), bb = Buffer.from(b || "", "hex");
  return ba.length > 0 && ba.length === bb.length && timingSafeEqual(ba, bb);
};

const TZ = () => process.env.APP_TZ || "America/New_York";
function todayStr(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TZ(), year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => parts.find((p) => p.type === t)?.value || "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();
  const cfgRef = db.collection("app_config").doc("timeclock");

  try {
    const body = parseBody(req);
    const action = String(body.action || "");

    if (action === "set-code") {
      const caller = await getCaller(req);
      if (!caller || !["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }
      const code = String(body.code || "").trim();
      if (code.length < 4) { res.status(400).json({ error: "Use at least 4 characters." }); return; }
      const codeSalt = randomBytes(12).toString("hex");
      // Store the hash and clear any legacy plaintext `code`.
      await cfgRef.set({ codeHash: hashCode(code, codeSalt), codeSalt, code: null, updatedAt: new Date().toISOString() }, { merge: true });
      res.status(200).json({ ok: true });
      return;
    }

    // Public actions are gated only by the shared kiosk code + a personal number, so
    // throttle by IP to blunt brute-forcing the code or enumerating clock PINs.
    if (await enforceRateLimit(res, adminSdk, `kiosk:${clientIp(req)}`, { limit: 12, windowSec: 60 })) return;

    // Public actions need the kiosk code to match. Prefer the hashed form; fall back to
    // a legacy plaintext `code` (and migrate it to a hash on first successful match).
    const cfg = await cfgRef.get();
    const cfgData = cfg.exists ? (cfg.data() as any) : {};
    const supplied = String(body.code || "");
    const hasHash = !!(cfgData.codeHash && cfgData.codeSalt);
    const legacyPlain = !hasHash ? String(cfgData.code || "") : "";
    if (!hasHash && !legacyPlain) { res.status(200).json({ ok: false, error: "The kiosk isn't set up yet." }); return; }
    const codeOk = hasHash
      ? safeEqualHex(hashCode(supplied, cfgData.codeSalt), cfgData.codeHash)
      // Legacy plaintext: hash both sides so the compare is constant-time and length-safe.
      : safeEqualHex(createHash("sha256").update(supplied).digest("hex"), createHash("sha256").update(legacyPlain).digest("hex"));
    if (!codeOk) { res.status(200).json({ ok: false, error: "Wrong kiosk code." }); return; }
    if (legacyPlain) {
      // Opportunistically upgrade the stored plaintext to a salted hash.
      const codeSalt = randomBytes(12).toString("hex");
      await cfgRef.set({ codeHash: hashCode(legacyPlain, codeSalt), codeSalt, code: null }, { merge: true }).catch(() => {});
    }

    if (action === "verify") { res.status(200).json({ ok: true }); return; }

    if (action === "clock" || action === "break" || action === "out") {
      const number = String(body.number || "").trim();
      if (!number) { res.status(200).json({ ok: false, error: "Enter your number." }); return; }
      const snap = await db.collection("users").where("clockPin", "==", number).limit(1).get();
      if (snap.empty) { res.status(200).json({ ok: false, error: "Number not recognized." }); return; }
      const userDoc = snap.docs[0];
      const uid = userDoc.id;
      const u = userDoc.data() as any;
      const name = u.name || "there";
      const openRef = db.collection("time_open").doc(uid);
      const openSnap = await openRef.get();
      const open = openSnap.exists ? (openSnap.data() as any) : null;
      const now = Date.now();
      const nowIso = new Date(now).toISOString();
      // Accumulated break minutes, including an in-progress break up to now.
      const accruedBreak = (o: any) => (Number(o?.breakMins) || 0) + (o?.onBreak && o?.breakStartedAt ? Math.max(0, Math.round((now - new Date(o.breakStartedAt).getTime()) / 60000)) : 0);

      // --- Clock in, or present the on-shift menu ---
      if (action === "clock") {
        if (open) {
          const sinceMins = Math.max(0, Math.round((now - new Date(open.clockInAt).getTime()) / 60000));
          res.status(200).json({ ok: true, action: "choose", name, onBreak: !!open.onBreak, sinceMins, breakMins: accruedBreak(open) });
          return;
        }
        const ref = await db.collection("time_entries").add({
          userId: uid, userName: name, role: u.role || "", date: todayStr(),
          clockInAt: nowIso, clockOutAt: null, breakMins: 0, createdAt: nowIso, source: "kiosk",
        });
        await openRef.set({ entryId: ref.id, clockInAt: nowIso, breakMins: 0, onBreak: false });
        res.status(200).json({ ok: true, action: "in", name, at: nowIso });
        return;
      }

      if (!open) { res.status(200).json({ ok: false, error: "You're not clocked in." }); return; }

      // --- Start / end a break ---
      if (action === "break") {
        if (open.onBreak) {
          const added = open.breakStartedAt ? Math.max(0, Math.round((now - new Date(open.breakStartedAt).getTime()) / 60000)) : 0;
          const breakMins = (Number(open.breakMins) || 0) + added;
          await openRef.set({ onBreak: false, breakStartedAt: null, breakMins }, { merge: true });
          res.status(200).json({ ok: true, action: "break-end", name, breakMins });
        } else {
          await openRef.set({ onBreak: true, breakStartedAt: nowIso }, { merge: true });
          res.status(200).json({ ok: true, action: "break-start", name, breakMins: Number(open.breakMins) || 0 });
        }
        return;
      }

      // --- End shift (close any open break first; net out break time) ---
      if (action === "out") {
        const breakMins = accruedBreak(open);
        const eRef = db.collection("time_entries").doc(open.entryId);
        const e = await eRef.get();
        let mins = 0;
        if (e.exists) {
          const gross = Math.max(0, Math.round((now - new Date((e.data() as any).clockInAt).getTime()) / 60000));
          mins = Math.max(0, gross - breakMins);
          await eRef.update({ clockOutAt: nowIso, durationMins: mins, breakMins });
        } else if (open.clockInAt) {
          // The referenced entry vanished — reconstruct a closed shift from the open
          // pointer so the worked time isn't silently lost.
          const gross = Math.max(0, Math.round((now - new Date(open.clockInAt).getTime()) / 60000));
          mins = Math.max(0, gross - breakMins);
          await db.collection("time_entries").add({
            userId: uid, userName: name, role: u.role || "", date: todayStr(),
            clockInAt: open.clockInAt, clockOutAt: nowIso, durationMins: mins, breakMins, reconstructed: true, createdAt: nowIso, source: "kiosk",
          });
        }
        await openRef.delete();
        res.status(200).json({ ok: true, action: "out", name, mins, breakMins });
        return;
      }
    }

    res.status(400).json({ error: "Unknown action." });
  } catch (err: any) {
    console.error("time/kiosk error:", err);
    res.status(500).json({ error: err?.message || "Kiosk request failed." });
  }
}
