// Kitchen production board feed. PIN-gated (no login) so a wall tablet can poll it.
// Aggregates the day's CONFIRMED meals — both parent orders and school bulk orders —
// into per-item counts (by portion) plus an allergy callout list. Read-only.
//
// Access: GET /api/kitchen/production?pin=<KITCHEN_PIN>&date=YYYY-MM-DD
// The PIN is checked against the KITCHEN_PIN env var (set in Vercel). Because this runs
// with the Admin SDK, the client never touches Firestore directly and the rules stay
// locked down.
import { getAdmin } from "../_lib/firebaseAdmin.js";
import { verifyKitchenPin } from "./config.js";

const ORDER = ["entree", "family_tray", "side", "snack", "drink", "condiment", "other"];

function todayStr(): string {
  // Business day in America/Los_Angeles (matches the rest of the app's cut-offs).
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find(p => p.type === t)?.value || "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export default async function handler(req: any, res: any) {
  const pin = String((req.query?.pin ?? req.headers?.["x-kitchen-pin"] ?? "")).trim();

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();

  const status = await verifyKitchenPin(db, pin);
  if (status === "unconfigured") { res.status(200).json({ configured: false }); return; }
  if (status === "invalid") { res.status(401).json({ error: "Invalid PIN." }); return; }

  try {
    const date = String(req.query?.date || "").match(/^\d{4}-\d{2}-\d{2}$/) ? String(req.query.date) : todayStr();

    const [orderSnap, bulkSnap, usersSnap, menuSnap, statusSnap] = await Promise.all([
      db.collection("orders").where("date", "==", date).where("status", "==", "confirmed").get(),
      db.collection("bulk_orders").where("date", "==", date).where("status", "==", "confirmed").get(),
      db.collection("users").get(),
      db.collection("menu_items").get(),
      db.collection("production_status").doc(date).get(),
    ]);

    const statusById: Record<string, string> = (statusSnap.exists && statusSnap.data()?.items) || {};

    const menuById = new Map<string, { name: string; category: string; recipe?: string; parLevel?: number; emergency?: boolean }>();
    menuSnap.forEach((d: any) => {
      const m = d.data() || {};
      menuById.set(d.id, {
        name: m.name || "Item", category: m.category || "other",
        recipe: typeof m.kitchenNotes === "string" ? m.kitchenNotes : undefined,
        parLevel: Number.isFinite(m.parLevel) ? Number(m.parLevel) : undefined,
        emergency: !!m.isEmergency,
      });
    });
    const usersById = new Map<string, any>();
    const schoolNameById = new Map<string, string>();
    usersSnap.forEach((d: any) => {
      const u = d.data() || {}; usersById.set(d.id, u);
      if (u.role === "SCHOOL_ADMIN") schoolNameById.set(d.id, u.schoolName || u.name || "School");
    });

    type Tally = { id: string; name: string; category: string; regular: number; junior: number; super: number; total: number; recipe?: string; parLevel?: number; emergency?: boolean };
    const items = new Map<string, Tally>();
    const add = (itemId: string | undefined, portion: string | undefined, qty: number) => {
      if (!itemId || qty <= 0) return;
      const mi = menuById.get(itemId);
      const e = items.get(itemId) || { id: itemId, name: mi?.name || "Item", category: mi?.category || "other", regular: 0, junior: 0, super: 0, total: 0, recipe: mi?.recipe, parLevel: mi?.parLevel, emergency: mi?.emergency };
      const p = portion === "Junior" ? "junior" : portion === "Super" ? "super" : "regular";
      (e as any)[p] += qty; e.total += qty; items.set(itemId, e);
    };

    const allergyMeals: { child: string; allergies: string[]; meal: string; school: string; strict: boolean }[] = [];
    let parentMeals = 0;
    orderSnap.forEach((d: any) => {
      const o = d.data() || {};
      const portion = o.portionSize || "Regular";
      parentMeals += 1;
      add(o.entreeId, portion, 1);
      (o.sideIds || []).forEach((s: string) => add(s, portion, 1));
      if (o.drinkId) add(o.drinkId, portion, 1);
      if (o.familyTrayId) add(o.familyTrayId, "Regular", 1);
      if (o.birthdayTreatId) add(o.birthdayTreatId, portion, 1);
      const parent = o.userId ? usersById.get(o.userId) : null;
      const stu = (parent?.students || []).find((s: any) => s.id === o.studentId);
      if (stu && (stu.allergies || []).length) {
        allergyMeals.push({
          child: String(stu.name || "Student").split(" ")[0],
          allergies: stu.allergies,
          meal: o.entreeName || menuById.get(o.entreeId)?.name || "Meal",
          school: schoolNameById.get(o.schoolId) || "",
          strict: !!stu.strictMode,
        });
      }
    });

    let bulkMeals = 0;
    bulkSnap.forEach((d: any) => {
      const b = d.data() || {};
      (b.items || []).forEach((bi: any) => {
        add(bi.itemId, bi.portionSize, bi.quantity || 0);
        if (menuById.get(bi.itemId)?.category === "entree") bulkMeals += bi.quantity || 0;
      });
    });

    const list = [...items.values()]
      .map(it => ({ ...it, status: statusById[it.id] || "todo" }))
      .sort((a, b) =>
        (ORDER.indexOf(a.category) - ORDER.indexOf(b.category)) || (b.total - a.total) || a.name.localeCompare(b.name)
      );

    res.status(200).json({
      configured: true,
      date,
      generatedAt: new Date().toISOString(),
      totalMeals: parentMeals + bulkMeals,
      items: list,
      allergyMeals: allergyMeals.sort((a, b) => Number(b.strict) - Number(a.strict)),
    });
  } catch (err: any) {
    console.error("kitchen production error:", err);
    res.status(500).json({ error: err.message || "Failed to load production." });
  }
}
