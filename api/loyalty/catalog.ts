// Loyalty rewards catalog — read + admin edit.
//   GET  → { rewards: [...] }            public (non-sensitive display data)
//   POST → save the catalog              staff/admin only (Marketing → Rewards)
// The catalog lives in app_config/loyalty; redemption (api/_lib/loyalty.redeemReward)
// reads the same doc, so cost/credit edited here are authoritative.
import { getAdmin, getCaller } from "../_lib/firebaseAdmin.js";
import { getLoyaltyCatalog } from "../_lib/loyalty.js";

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }

  // ---- READ (public) ----
  if (req.method === "GET") {
    try {
      const rewards = await getLoyaltyCatalog(adminSdk);
      res.status(200).json({ ok: true, rewards });
    } catch (e: any) {
      res.status(500).json({ error: e?.message || "Could not load the catalog." });
    }
    return;
  }

  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  // ---- SAVE (staff/admin) ----
  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    if (!["ADMIN", "SUPER_ADMIN", "STAFF"].includes(String(caller.data.role))) {
      res.status(403).json({ error: "Staff only." }); return;
    }
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body || {};
    const raw = Array.isArray(body.rewards) ? body.rewards : null;
    if (!raw) { res.status(400).json({ error: "Expected a rewards array." }); return; }
    if (raw.length > 50) { res.status(413).json({ error: "Too many rewards (max 50)." }); return; }

    const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30);
    const seen = new Set<string>();
    const rewards = raw.map((r: any, i: number) => {
      const label = String(r?.label || "").slice(0, 60).trim();
      let id = String(r?.id || "").trim() || slug(label) || `reward-${i + 1}`;
      while (seen.has(id)) id = `${id}-2`;
      seen.add(id);
      return {
        id,
        emoji: String(r?.emoji || "🎁").slice(0, 8) || "🎁",
        label,
        blurb: String(r?.blurb || "").slice(0, 140).trim(),
        cost: Math.max(1, Math.round(Number(r?.cost) || 0)),
        credit: Math.max(0, Math.round((Number(r?.credit) || 0) * 100) / 100),
      };
    }).filter((r: any) => r.label && r.cost > 0);

    if (!rewards.length) { res.status(400).json({ error: "Add at least one valid reward (label + cost)." }); return; }

    await adminSdk.firestore().collection("app_config").doc("loyalty").set({ rewards, updatedAt: new Date().toISOString() }, { merge: true });
    res.status(200).json({ ok: true, rewards });
  } catch (e: any) {
    res.status(500).json({ error: e?.message || "Could not save the catalog." });
  }
}
