// Public, read-only lookup: does this parent-entered school code match a real
// school? Used on the signup page (before login), so it must not require auth and
// must not leak anything beyond { valid, schoolName }.
//
// Schools are SCHOOL_ADMIN user docs (schoolId == that uid, schoolCode on the
// doc). We query the small set of school admins by role (single-field index, no
// composite index needed) and match the code in memory — reliable regardless of
// how many parents reference the same code.
import { getAdmin } from "../_lib/firebaseAdmin";

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) {
    res.status(200).json({ configured: false });
    return;
  }

  const fromUrl = (() => { try { return new URL(req.url || "", "http://localhost").searchParams.get("code"); } catch { return null; } })();
  const code = String(req.query?.code ?? fromUrl ?? "").trim().toUpperCase();
  if (!code) {
    res.status(200).json({ valid: false });
    return;
  }

  try {
    const db = adminSdk.firestore();
    const snap = await db.collection("users").where("role", "==", "SCHOOL_ADMIN").get();
    let match: { id: string; name: string } | null = null;
    snap.forEach((d: any) => {
      const u = d.data();
      if (!match && String(u.schoolCode || "").trim().toUpperCase() === code) {
        match = { id: d.id, name: u.schoolName || "School" };
      }
    });
    if (match) res.status(200).json({ valid: true, schoolId: match.id, schoolName: match.name });
    else res.status(200).json({ valid: false });
  } catch (e: any) {
    console.error("validate-code error:", e);
    res.status(500).json({ error: "lookup failed" });
  }
}
