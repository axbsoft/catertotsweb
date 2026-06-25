// Public school typeahead for parent signup. Returns only non-sensitive fields
// (name + city/state) for active schools whose name matches the query. No codes,
// no emails. Rate-limited by IP.
//   GET /api/schools/search?q=lincoln
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { rateLimit, clientIp } from "../_lib/rateLimit.js";

const norm = (s: string) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, results: [] }); return; }

  const q = String(req.query?.q || "").trim();
  if (q.length < 2) { res.status(200).json({ results: [] }); return; }

  const rl = await rateLimit(adminSdk, `school-search:${clientIp(req)}`, { limit: 40, windowSec: 60 });
  if (!rl.ok) { res.setHeader("Retry-After", String(rl.retryAfter)); res.status(429).json({ error: "Too many requests.", results: [] }); return; }

  try {
    const nq = norm(q);
    const snap = await adminSdk.firestore().collection("users").where("role", "==", "SCHOOL_ADMIN").get();
    const results = snap.docs
      .map((d: any) => ({ id: d.id, ...(d.data() as any) }))
      .filter((u: any) => u.schoolName && norm(u.schoolName).includes(nq))
      .slice(0, 8)
      .map((u: any) => ({ id: u.id, name: u.schoolName, city: u.city || null, state: u.state || null }));
    res.status(200).json({ results });
  } catch (err: any) {
    console.error("schools/search error:", err);
    res.status(200).json({ results: [] });
  }
}
