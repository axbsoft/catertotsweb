// Lists the saved (archived) route days for a van, for the "Saved routes" browser.
//   GET /api/tracking/saved?deviceId=...  → { ok, dates: [{ date, count }] }  (newest first)
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";

export default async function handler(req: any, res: any) {
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    const deviceId = String(req.query?.deviceId || "").trim();
    if (!deviceId) { res.status(200).json({ ok: true, dates: [] }); return; }

    const sdk = getAdmin();
    if (!sdk) { res.status(200).json({ configured: false, dates: [] }); return; }

    const snap = await sdk.firestore().collection("route_history").where("deviceId", "==", deviceId).get();
    const dates: { date: string; count: number }[] = [];
    snap.forEach((doc: any) => {
      const d = doc.data() || {};
      if (d.date) dates.push({ date: d.date, count: d.count || (Array.isArray(d.points) ? d.points.length : 0) });
    });
    dates.sort((a, b) => (a.date < b.date ? 1 : -1)); // newest first
    res.status(200).json({ ok: true, dates: dates.slice(0, 200) });
  } catch (err: any) {
    console.error("tracking/saved error:", err);
    res.status(500).json({ error: err?.message || "Could not list saved routes." });
  }
}
