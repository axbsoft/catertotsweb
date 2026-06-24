// Vehicle expenses (gas / oil / maintenance…) with an optional receipt image.
// Server-side via Admin SDK — no client rules needed. Receipt images are uploaded
// to Firebase Storage by the client; only the resulting URL is sent here.
//
//   POST /api/driver/expense  { category, amount, date, vehicle?, note?, receiptUrl? }  (driver)
//   GET  /api/driver/expense                       → the caller's expenses (driver)
//   GET  /api/driver/expense?scope=all&from&to     → all expenses (staff)
import { getAdmin, getCaller, parseBody } from "../_lib/firebaseAdmin.js";

const CATEGORIES = ["gas", "oil", "maintenance", "tolls", "other"];

export default async function handler(req: any, res: any) {
  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false, expenses: [] }); return; }
  const db = adminSdk.firestore();

  try {
    const caller = await getCaller(req);
    if (!caller) { res.status(401).json({ error: "Unauthorized" }); return; }
    const role = String(caller.data.role || "");
    const isStaff = role === "ADMIN" || role === "SUPER_ADMIN" || role === "STAFF";
    const isDriver = role === "DRIVER";
    if (!isDriver && !isStaff) { res.status(403).json({ error: "Not allowed." }); return; }

    if (req.method === "GET") {
      const scopeAll = String(req.query?.scope || "") === "all" && isStaff;
      let q: any = db.collection("vehicle_expenses");
      if (!scopeAll) q = q.where("driverId", "==", caller.uid);
      const snap = await q.get();
      let expenses = snap.docs.map((d: any) => ({ id: d.id, ...d.data() }));
      const from = String(req.query?.from || ""), to = String(req.query?.to || "");
      if (from) expenses = expenses.filter((e: any) => (e.date || "") >= from);
      if (to) expenses = expenses.filter((e: any) => (e.date || "") <= to);
      expenses.sort((a: any, b: any) => String(b.date || "").localeCompare(String(a.date || "")) || String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
      res.status(200).json({ ok: true, expenses });
      return;
    }

    if (req.method === "POST") {
      const body = parseBody(req);
      const action = String(body.action || "add");
      if (action === "delete") {
        const id = String(body.id || "");
        if (!id) { res.status(400).json({ error: "Missing id." }); return; }
        const doc = await db.collection("vehicle_expenses").doc(id).get();
        if (doc.exists && (isStaff || (doc.data() as any).driverId === caller.uid)) await doc.ref.delete();
        res.status(200).json({ ok: true });
        return;
      }
      const amount = Math.round((Number(body.amount) || 0) * 100) / 100;
      if (amount <= 0) { res.status(400).json({ error: "Enter an amount." }); return; }
      const category = CATEGORIES.includes(body.category) ? body.category : "other";
      const ref = await db.collection("vehicle_expenses").add({
        driverId: caller.uid,
        driverName: caller.data.name || "Driver",
        category,
        amount,
        date: String(body.date || "").trim() || new Date().toISOString().slice(0, 10),
        vehicle: String(body.vehicle || "").slice(0, 60),
        note: String(body.note || "").slice(0, 300),
        receiptUrl: String(body.receiptUrl || ""),
        createdAt: new Date().toISOString(),
      });
      res.status(200).json({ ok: true, id: ref.id });
      return;
    }

    res.status(405).json({ error: "Method not allowed" });
  } catch (err: any) {
    console.error("driver/expense error:", err);
    res.status(500).json({ error: err?.message || "Expense request failed." });
  }
}
