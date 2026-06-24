// Front-desk time-clock kiosk (shared tablet). Staff enter a personal number to
// clock in/out — no individual login. Public clock action is gated by a kiosk code
// (set by an admin, stored in app_config/timeclock). All writes via Admin SDK.
//
//   POST /api/time/kiosk { action:'set-code', code }   (admin) — set the kiosk code
//   POST /api/time/kiosk { action:'verify', code }     (public) — tablet unlock check
//   POST /api/time/kiosk { action:'clock', code, number } (public) — toggle a staff clock
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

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
      await cfgRef.set({ code, updatedAt: new Date().toISOString() }, { merge: true });
      res.status(200).json({ ok: true });
      return;
    }

    // Public actions need the kiosk code to match.
    const cfg = await cfgRef.get();
    const stored = cfg.exists ? String((cfg.data() as any).code || "") : "";
    if (!stored) { res.status(200).json({ ok: false, error: "The kiosk isn't set up yet." }); return; }
    if (String(body.code || "") !== stored) { res.status(200).json({ ok: false, error: "Wrong kiosk code." }); return; }

    if (action === "verify") { res.status(200).json({ ok: true }); return; }

    if (action === "clock") {
      const number = String(body.number || "").trim();
      if (!number) { res.status(200).json({ ok: false, error: "Enter your number." }); return; }
      const snap = await db.collection("users").where("clockPin", "==", number).limit(1).get();
      if (snap.empty) { res.status(200).json({ ok: false, error: "Number not recognized." }); return; }
      const userDoc = snap.docs[0];
      const uid = userDoc.id;
      const u = userDoc.data() as any;
      const openRef = db.collection("time_open").doc(uid);
      const openSnap = await openRef.get();
      const nowIso = new Date().toISOString();

      if (openSnap.exists) {
        // Clock OUT
        const eid = (openSnap.data() as any).entryId;
        const eRef = db.collection("time_entries").doc(eid);
        const e = await eRef.get();
        let mins = 0;
        if (e.exists) {
          mins = Math.max(0, Math.round((Date.now() - new Date((e.data() as any).clockInAt).getTime()) / 60000));
          await eRef.update({ clockOutAt: nowIso, durationMins: mins });
        }
        await openRef.delete();
        res.status(200).json({ ok: true, action: "out", name: u.name || "there", mins });
        return;
      }
      // Clock IN
      const ref = await db.collection("time_entries").add({
        userId: uid, userName: u.name || "Staff", role: u.role || "", date: todayStr(),
        clockInAt: nowIso, clockOutAt: null, createdAt: nowIso, source: "kiosk",
      });
      await openRef.set({ entryId: ref.id, clockInAt: nowIso });
      res.status(200).json({ ok: true, action: "in", name: u.name || "there", at: nowIso });
      return;
    }

    res.status(400).json({ error: "Unknown action." });
  } catch (err: any) {
    console.error("time/kiosk error:", err);
    res.status(500).json({ error: err?.message || "Kiosk request failed." });
  }
}
