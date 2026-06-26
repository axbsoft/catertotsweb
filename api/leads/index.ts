// Leads board (admin). Consolidates the pre-customer pipeline:
//   • school demand — parent waitlist requests grouped by school (school_requests)
//   • school inquiries — /for-schools sales form (school_leads)
// Pipeline status (new/contacted/won/lost) is stored per-lead in lead_status.
//
//   GET  /api/leads                          → { demand[], inquiries[] }
//   POST /api/leads { key, status, notes? }  → set a lead's pipeline status
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");
const STATUSES = ["new", "contacted", "won", "lost"];

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

  const db = adminSdk.firestore();

  try {
    if (req.method === "POST") {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};

      // Delete a lead. inquiry:<id> → one sales-page lead. school:<norm> → a whole
      // demand group (all the parent waitlist requests for that school).
      const del = String(body.delete || "").trim();
      if (del) {
        if (del.startsWith("inquiry:")) {
          await db.collection("school_leads").doc(del.slice("inquiry:".length)).delete().catch(() => {});
        } else if (del.startsWith("school:")) {
          const reqs = await db.collection("school_requests").get();
          const batch = db.batch();
          reqs.forEach((d: any) => { const r = d.data() || {}; if (`school:${r.schoolNameNorm || norm(r.schoolName)}` === del) batch.delete(d.ref); });
          await batch.commit().catch(() => {});
        } else if (del.startsWith("request:")) {
          await db.collection("school_requests").doc(del.slice("request:".length)).delete().catch(() => {});
        } else { res.status(400).json({ error: "Unknown lead key." }); return; }
        await db.collection("lead_status").doc(del).delete().catch(() => {});
        res.status(200).json({ ok: true });
        return;
      }

      const key = String(body.key || "").trim();
      const status = String(body.status || "").trim();
      if (!key || !STATUSES.includes(status)) { res.status(400).json({ error: "Provide a lead key and a valid status." }); return; }
      await db.collection("lead_status").doc(key).set({
        status,
        ...(typeof body.notes === "string" ? { notes: body.notes.slice(0, 1000) } : {}),
        updatedAt: new Date().toISOString(),
        updatedByName: String(caller.data.name || caller.data.email || "Staff"),
      }, { merge: true });
      res.status(200).json({ ok: true });
      return;
    }

    // Pipeline statuses (one doc per lead key).
    const statusSnap = await db.collection("lead_status").get();
    const statusMap: Record<string, any> = {};
    statusSnap.forEach((d: any) => { statusMap[d.id] = d.data(); });

    // School demand — group parent requests by school.
    const reqSnap = await db.collection("school_requests").get();
    const groups: Record<string, any> = {};
    reqSnap.forEach((d: any) => {
      const r = d.data() as any;
      const key = `school:${r.schoolNameNorm || norm(r.schoolName)}`;
      const g = (groups[key] = groups[key] || {
        key, schoolName: r.schoolName, city: r.schoolCity || null, state: r.schoolState || null,
        website: r.schoolWebsite || null, estStudents: 0, parents: [] as any[], latestAt: "",
      });
      g.estStudents = Math.max(g.estStudents, Number(r.estStudents) || 0);
      if (!g.city && r.schoolCity) g.city = r.schoolCity;
      if (!g.state && r.schoolState) g.state = r.schoolState;
      if (!g.website && r.schoolWebsite) g.website = r.schoolWebsite;
      g.parents.push({ name: r.parentName || null, email: r.parentEmail || null, phone: r.parentPhone || null, status: r.status || "waitlisted", at: r.createdAt || null });
      if (String(r.createdAt || "") > g.latestAt) g.latestAt = String(r.createdAt || "");
    });
    const demand = Object.values(groups).map((g: any) => ({
      ...g,
      count: g.parents.length,
      status: statusMap[g.key]?.status || "new",
      notes: statusMap[g.key]?.notes || null,
    })).sort((a: any, b: any) => b.count - a.count || String(b.latestAt).localeCompare(String(a.latestAt)));

    // School inquiries from the sales page.
    const leadSnap = await db.collection("school_leads").get();
    const inquiries = leadSnap.docs.map((d: any) => {
      const l = d.data() as any;
      const key = `inquiry:${d.id}`;
      return {
        key, id: d.id, name: l.name || null, email: l.email || null, school: l.school || null,
        phone: l.phone || null, message: l.message || null, source: l.source || null,
        createdAt: l.createdAt || null, status: statusMap[key]?.status || "new", notes: statusMap[key]?.notes || null,
      };
    }).sort((a: any, b: any) => String(b.createdAt).localeCompare(String(a.createdAt)));

    res.status(200).json({ ok: true, demand, inquiries });
  } catch (err: any) {
    console.error("leads error:", err);
    res.status(500).json({ error: err?.message || "Leads request failed." });
  }
}
