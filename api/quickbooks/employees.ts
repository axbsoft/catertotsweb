// Map CaterTots team members to QuickBooks employees (admins only).
//   GET  /api/quickbooks/employees → { qboEmployees:[{id,name}], team:[{id,name,role,quickbooksEmployeeId}] }
//   POST /api/quickbooks/employees { userId, employeeId|null }   → save a mapping
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";
import { quickbooksConfigured, qboQuery } from "../_lib/quickbooks.js";

const TEAM_ROLES = ["DRIVER", "STAFF", "ADMIN", "SUPER_ADMIN"];

export default async function handler(req: any, res: any) {
  const a = getAdmin();
  if (!a) { res.status(503).json({ error: "Unavailable." }); return; }
  const caller = await getCaller(req);
  if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
  if (!["ADMIN", "SUPER_ADMIN"].includes(String(caller.data.role))) { res.status(403).json({ error: "Admins only." }); return; }
  const db = a.firestore();

  try {
    if (req.method === "POST") {
      const body = parseBody(req);
      const userId = String(body.userId || "");
      if (!userId) { res.status(400).json({ error: "Missing userId." }); return; }
      const employeeId = body.employeeId ? String(body.employeeId) : null;
      await db.collection("users").doc(userId).set({ quickbooksEmployeeId: employeeId }, { merge: true });
      res.status(200).json({ ok: true });
      return;
    }

    // GET
    if (!quickbooksConfigured()) { res.status(200).json({ configured: false, qboEmployees: [], team: [] }); return; }
    const usersSnap = await db.collection("users").get();
    const team: any[] = [];
    usersSnap.forEach((d: any) => {
      const u = d.data() || {};
      if (TEAM_ROLES.includes(String(u.role)) && !u.archived) team.push({ id: d.id, name: u.name || "Team member", role: u.role, quickbooksEmployeeId: u.quickbooksEmployeeId || null });
    });
    team.sort((x, y) => x.name.localeCompare(y.name));

    let qboEmployees: { id: string; name: string }[] = [];
    try {
      const q = await qboQuery("select Id, DisplayName from Employee where Active = true");
      qboEmployees = ((q?.QueryResponse?.Employee || []) as any[]).map(e => ({ id: e.Id, name: e.DisplayName })).sort((x, y) => x.name.localeCompare(y.name));
    } catch (e: any) {
      res.status(200).json({ configured: true, connected: false, error: e?.message || "Not connected", qboEmployees: [], team });
      return;
    }
    res.status(200).json({ ok: true, configured: true, connected: true, qboEmployees, team });
  } catch (err: any) {
    console.error("quickbooks/employees error:", err);
    res.status(500).json({ error: err?.message || "Employee request failed." });
  }
}
