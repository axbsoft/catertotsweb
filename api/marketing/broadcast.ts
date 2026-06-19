// Admin marketing broadcast: send a one-off notification (bell + web push) to a
// customer audience — e.g. "🎉 10% off for July 4th". Admin/owner only. Reuses
// createNotification so each recipient gets the in-app alert AND a push.
import { getAdmin, verifyCaller } from "../_lib/firebaseAdmin.js";
import { createNotification } from "../_lib/notify.js";

export default async function handler(req: any, res: any) {
  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  try {
    const uid = await verifyCaller(req);
    if (!uid) { res.status(401).json({ error: "Unauthorized" }); return; }
    const callerSnap = await adminSdk.firestore().collection("users").doc(uid).get();
    const role = callerSnap.exists ? String((callerSnap.data() as any).role || "") : "";
    if (role !== "ADMIN" && role !== "SUPER_ADMIN") { res.status(403).json({ error: "Admins only." }); return; }

    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const title = String(body.title || "").trim();
    const message = String(body.message || "").trim();
    const audience = String(body.audience || "all");
    const icon = String(body.icon || "📣").slice(0, 8);
    const link = body.link ? String(body.link) : undefined;
    // Optional per-school targeting. A student's schoolId is the school's user-doc id,
    // and a SCHOOL_ADMIN's own uid IS that school id — so we match parents by their
    // students' schoolId and school admins by their uid.
    const schoolIds: string[] = Array.isArray(body.schoolIds) ? body.schoolIds.map((s: any) => String(s)) : [];
    const schoolSet = new Set(schoolIds);
    if (!message) { res.status(400).json({ error: "Enter a message." }); return; }

    const roles = audience === "parent" ? ["PARENT"] : audience === "school" ? ["SCHOOL_ADMIN"] : ["PARENT", "SCHOOL_ADMIN"];
    const snap = await adminSdk.firestore().collection("users").where("role", "in", roles).get();

    // Fan out in small batches so a big list doesn't overwhelm the function.
    const ids: string[] = [];
    snap.forEach((d: any) => {
      const u = d.data() as any;
      if (schoolSet.size > 0) {
        const matches = u.role === "SCHOOL_ADMIN"
          ? schoolSet.has(d.id)
          : (u.students || []).some((s: any) => schoolSet.has(String(s.schoolId)));
        if (!matches) return;
      }
      ids.push(d.id);
    });
    let sent = 0;
    const BATCH = 25;
    for (let i = 0; i < ids.length; i += BATCH) {
      await Promise.all(ids.slice(i, i + BATCH).map((id) =>
        createNotification(adminSdk, { userId: id, type: "general", title: title || "CaterTots", message, icon, link })
          .then(() => { sent++; })
          .catch(() => {})
      ));
    }

    res.status(200).json({ ok: true, sent });
  } catch (err: any) {
    console.error("marketing broadcast error:", err);
    res.status(500).json({ error: err.message || "Failed to send the campaign." });
  }
}
