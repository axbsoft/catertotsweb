// Saved email-blast templates (subject + body), managed by staff. Served via the
// Admin SDK so it doesn't depend on client Firestore rules. The built-in starters are
// seeded ONCE (the client passes them, so this serverless fn never imports frontend
// constants); after that every template — starters included — is fully editable.
//
//   GET  /api/marketing/email-templates            → { templates, seeded } (staff)
//   POST /api/marketing/email-templates
//     { action: 'create'|'update'|'delete'|'seed', id?, data?, starters? }   (staff)
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

const STAFF = ["ADMIN", "SUPER_ADMIN", "STAFF"];
const COL = "email_templates";
const META = "emailTemplatesMeta"; // app_config doc holding the one-time seed flag

function clean(d: any) {
  return {
    emoji: String(d?.emoji || "📧").slice(0, 8),
    name: String(d?.name || "").trim().slice(0, 80),
    subject: String(d?.subject || "").trim().slice(0, 300),
    body: String(d?.body || ""),
    updatedAt: new Date().toISOString(),
  };
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, templates: [] }); return; }
  const db = adminSdk.firestore();

  try {
    // Every action is staff-only.
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!STAFF.includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

    if (req.method === "GET") {
      const [snap, meta] = await Promise.all([
        db.collection(COL).get(),
        db.collection("app_config").doc(META).get(),
      ]);
      const templates = snap.docs
        .map((d: any) => ({ id: d.id, ...d.data() }))
        .sort((a: any, b: any) => String(a.name || "").localeCompare(String(b.name || "")));
      res.status(200).json({ ok: true, templates, seeded: !!(meta.exists && (meta.data() as any).seeded) });
      return;
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const action = String(body.action || "");

      // One-time seed of the built-in starters (idempotent — guarded by the meta flag,
      // so deleting them later never makes them reappear).
      if (action === "seed") {
        const metaRef = db.collection("app_config").doc(META);
        const meta = await metaRef.get();
        if (meta.exists && (meta.data() as any).seeded) { res.status(200).json({ ok: true, skipped: true }); return; }
        const starters = Array.isArray(body.starters) ? body.starters : [];
        const batch = db.batch();
        for (const s of starters) {
          const id = String(s?.id || "").trim();
          if (!id) continue;
          batch.set(db.collection(COL).doc(id), clean(s), { merge: true });
        }
        batch.set(metaRef, { seeded: true, seededAt: new Date().toISOString() }, { merge: true });
        await batch.commit();
        res.status(200).json({ ok: true, seeded: starters.length });
        return;
      }

      if (action === "create") {
        if (!String(body.data?.name || "").trim()) { res.status(400).json({ error: "Give the template a name." }); return; }
        const ref = await db.collection(COL).add(clean(body.data));
        res.status(200).json({ ok: true, id: ref.id });
        return;
      }
      if (action === "update") {
        const id = String(body.id || ""); if (!id) { res.status(400).json({ error: "Missing id." }); return; }
        await db.collection(COL).doc(id).set(clean(body.data), { merge: true });
        res.status(200).json({ ok: true });
        return;
      }
      if (action === "delete") {
        const id = String(body.id || ""); if (!id) { res.status(400).json({ error: "Missing id." }); return; }
        await db.collection(COL).doc(id).delete();
        res.status(200).json({ ok: true });
        return;
      }
      res.status(400).json({ error: "Unknown action." });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (e: any) {
    console.error("email-templates error:", e);
    res.status(500).json({ error: e?.message || "Template request failed." });
  }
}
