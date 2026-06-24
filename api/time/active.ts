// Who is currently on the clock (staff only, Admin SDK). Reads the open-entry
// pointers in time_open and joins their time_entries for the start time.
//   GET /api/time/active  → { active: [{ userId, name, role, clockInAt, mins }] }
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, active: [] }); return; }
  const db = adminSdk.firestore();
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) { res.status(403).json({ error: "Staff only." }); return; }

    const openSnap = await db.collection("time_open").get();
    const entryIds = openSnap.docs.map((d: any) => (d.data() || {}).entryId).filter(Boolean);
    if (entryIds.length === 0) { res.status(200).json({ ok: true, active: [] }); return; }

    const entries = await Promise.all(entryIds.map((id: string) => db.collection("time_entries").doc(id).get()));
    const now = Date.now();
    const active = entries
      .filter((e: any) => e.exists && !(e.data() || {}).clockOutAt)
      .map((e: any) => {
        const t = e.data() || {};
        return { userId: t.userId, name: t.userName || "Staff", role: t.role || "", clockInAt: t.clockInAt || null, mins: t.clockInAt ? Math.max(0, Math.round((now - new Date(t.clockInAt).getTime()) / 60000)) : 0 };
      })
      .sort((a: any, b: any) => String(a.clockInAt).localeCompare(String(b.clockInAt))); // earliest in first

    res.status(200).json({ ok: true, active });
  } catch (err: any) {
    console.error("time/active error:", err);
    res.status(500).json({ error: err?.message || "Active-clock request failed." });
  }
}
