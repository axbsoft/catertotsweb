// Help Center articles — served via the Admin SDK so the in-app editor and the
// parent Help Center don't depend on client-side Firestore rules being deployed.
//
//   GET  /api/help/articles            → published articles (public)
//   GET  /api/help/articles?scope=all  → all (incl. drafts) — staff only
//   POST /api/help/articles            → { action: 'create'|'update'|'delete', id?, data? } (staff)
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

const STAFF = ["ADMIN", "SUPER_ADMIN", "STAFF"];          // can author articles
const INTERNAL = ["ADMIN", "SUPER_ADMIN", "STAFF", "DRIVER"]; // can READ the internal staff guide

function clean(d: any) {
  return {
    title: String(d?.title || "").trim(),
    category: String(d?.category || "Help").trim(),
    emoji: String(d?.emoji || "").slice(0, 8),
    body: String(d?.body || ""),
    videoUrl: String(d?.videoUrl || "").trim(),
    audience: ["parent", "school", "staff", "all"].includes(d?.audience) ? d.audience : "parent",
    team: ["staff", "kitchen", "driver", "all"].includes(d?.team) ? d.team : "all",
    order: Number(d?.order) || 0,
    published: !!d?.published,
    updatedAt: new Date().toISOString(),
  };
}

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, articles: [] }); return; }
  const db = adminSdk.firestore();

  try {
    if (req.method === "GET") {
      let role = "";
      try { const c = await getCaller(req); role = c ? String(c.data.role) : ""; } catch { /* anonymous */ }
      const isEditor = STAFF.includes(role);
      const isInternal = INTERNAL.includes(role);
      const scopeAll = String(req.query?.scope || "") === "all" && isEditor;
      const audienceParam = String(req.query?.audience || "");

      const snap = await db.collection("help_articles").get();
      let articles = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));

      // Editor view: everything (incl. drafts, every audience) for the admin authoring UI.
      if (scopeAll) {
        res.setHeader("Cache-Control", "no-store");
        res.status(200).json({ ok: true, articles });
        return;
      }

      // Internal staff guide: published 'staff' articles, readable ONLY by internal roles
      // (staff/drivers/admins) — never exposed in the public customer feed below.
      if (audienceParam === "staff") {
        if (!isInternal) { res.status(403).json({ error: "Staff only." }); return; }
        articles = articles.filter((a: any) => a.published && a.audience === "staff");
        res.setHeader("Cache-Control", "no-store");
        res.status(200).json({ ok: true, articles });
        return;
      }

      // Public customer feed: published, and never the internal staff guides.
      articles = articles.filter((a: any) => a.published && a.audience !== "staff");
      res.setHeader("Cache-Control", "s-maxage=30, stale-while-revalidate=60");
      res.status(200).json({ ok: true, articles });
      return;
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const action = String(body.action || "");

      // Article feedback ("did this answer your question?") and view counts — open to
      // any visitor, so they must NOT require staff. Just bump a tally on the article.
      if (action === "feedback") {
        const id = String(body.id || ""); if (!id) { res.status(400).json({ error: "Missing id." }); return; }
        const field = body.helpful ? "helpfulYes" : "helpfulNo";
        await db.collection("help_articles").doc(id).set({ [field]: adminSdk.firestore.FieldValue.increment(1) }, { merge: true });
        res.status(200).json({ ok: true });
        return;
      }
      if (action === "view") {
        const id = String(body.id || ""); if (!id) { res.status(400).json({ error: "Missing id." }); return; }
        await db.collection("help_articles").doc(id).set({ views: adminSdk.firestore.FieldValue.increment(1) }, { merge: true });
        res.status(200).json({ ok: true });
        return;
      }

      const caller = await getCaller(req);
      if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
      if (!STAFF.includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }

      if (action === "create") {
        const ref = await db.collection("help_articles").add(clean(body.data));
        res.status(200).json({ ok: true, id: ref.id });
        return;
      }
      if (action === "update") {
        const id = String(body.id || ""); if (!id) { res.status(400).json({ error: "Missing id." }); return; }
        await db.collection("help_articles").doc(id).set(clean(body.data), { merge: true });
        res.status(200).json({ ok: true });
        return;
      }
      if (action === "delete") {
        const id = String(body.id || ""); if (!id) { res.status(400).json({ error: "Missing id." }); return; }
        await db.collection("help_articles").doc(id).delete();
        res.status(200).json({ ok: true });
        return;
      }
      res.status(400).json({ error: "Unknown action." });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (e: any) {
    console.error("help/articles error:", e);
    res.status(500).json({ error: e?.message || "Help article request failed." });
  }
}
