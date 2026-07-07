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
// Only entrées and family trays get cooked by default; everything else (sides,
// snacks, drinks, condiments) is grab-and-pack. An item's explicit prePacked flag
// overrides this — e.g. a hot side flipped back onto the cook line.
const COOKED_BY_DEFAULT = new Set(["entree", "family_tray"]);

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

    const [orderSnap, bulkSnap, schoolAdminSnap, menuSnap, statusSnap] = await Promise.all([
      db.collection("orders").where("date", "==", date).where("status", "==", "confirmed").get(),
      db.collection("bulk_orders").where("date", "==", date).where("status", "==", "confirmed").get(),
      // Only SCHOOL_ADMIN docs are needed (for school names) — not the entire users
      // collection on every poll.
      db.collection("users").where("role", "==", "SCHOOL_ADMIN").get(),
      db.collection("menu_items").get(),
      db.collection("production_status").doc(date).get(),
    ]);

    const statusById: Record<string, string> = (statusSnap.exists && statusSnap.data()?.items) || {};

    const menuById = new Map<string, { name: string; category: string; recipe?: string; parLevel?: number; emergency?: boolean; prePacked?: boolean; packStyle?: string }>();
    menuSnap.forEach((d: any) => {
      const m = d.data() || {};
      const category = m.category || "other";
      menuById.set(d.id, {
        name: m.name || "Item", category,
        recipe: typeof m.kitchenNotes === "string" ? m.kitchenNotes : undefined,
        parLevel: Number.isFinite(m.parLevel) ? Number(m.parLevel) : undefined,
        emergency: !!m.isEmergency,
        prePacked: typeof m.prePacked === "boolean" ? m.prePacked : !COOKED_BY_DEFAULT.has(category),
        // Pan-packing style for the board's packing plan (see shared/packingGuide.ts).
        packStyle: typeof m.packStyle === "string" ? m.packStyle : undefined,
      });
    });
    const schoolNameById = new Map<string, string>();
    schoolAdminSnap.forEach((d: any) => {
      const u = d.data() || {}; schoolNameById.set(d.id, u.schoolName || u.name || "School");
    });
    // Allergy callouts need the PARENT doc for each of the day's parent orders — fetch
    // just those by id (getAll) instead of scanning the whole users collection.
    const usersById = new Map<string, any>();
    const parentIds = new Set<string>();
    orderSnap.forEach((d: any) => { const uid = (d.data() || {}).userId; if (uid) parentIds.add(String(uid)); });
    if (parentIds.size) {
      const parentSnaps = await db.getAll(...[...parentIds].map((id) => db.collection("users").doc(id)));
      parentSnaps.forEach((s: any) => { if (s.exists) usersById.set(s.id, s.data() || {}); });
    }

    type Tally = { id: string; name: string; category: string; regular: number; junior: number; super: number; total: number; recipe?: string; parLevel?: number; emergency?: boolean; prePacked?: boolean; packStyle?: string };
    const items = new Map<string, Tally>();
    // Per-school packing breakdown (what goes in each school's delivery).
    type SchoolBucket = { schoolId: string; school: string; meals: number; items: Map<string, Tally> };
    const bySchool = new Map<string, SchoolBucket>();
    const ensureSchool = (schoolId: string): SchoolBucket => {
      let sb = bySchool.get(schoolId);
      if (!sb) { sb = { schoolId, school: schoolNameById.get(schoolId) || "School", meals: 0, items: new Map() }; bySchool.set(schoolId, sb); }
      return sb;
    };
    const add = (itemId: string | undefined, portion: string | undefined, qty: number, schoolId?: string) => {
      if (!itemId || qty <= 0) return;
      const mi = menuById.get(itemId);
      const p = portion === "Junior" ? "junior" : portion === "Super" ? "super" : "regular";
      const e = items.get(itemId) || { id: itemId, name: mi?.name || "Item", category: mi?.category || "other", regular: 0, junior: 0, super: 0, total: 0, recipe: mi?.recipe, parLevel: mi?.parLevel, emergency: mi?.emergency, prePacked: mi?.prePacked, packStyle: mi?.packStyle };
      (e as any)[p] += qty; e.total += qty; items.set(itemId, e);
      if (schoolId) {
        const sb = ensureSchool(schoolId);
        const se = sb.items.get(itemId) || { id: itemId, name: mi?.name || "Item", category: mi?.category || "other", regular: 0, junior: 0, super: 0, total: 0, emergency: mi?.emergency, prePacked: mi?.prePacked };
        (se as any)[p] += qty; se.total += qty; sb.items.set(itemId, se);
      }
    };

    const allergyMeals: { child: string; allergies: string[]; meal: string; school: string; strict: boolean }[] = [];
    let parentMeals = 0;
    orderSnap.forEach((d: any) => {
      const o = d.data() || {};
      const portion = o.portionSize || "Regular";
      const sid = o.schoolId || "";
      parentMeals += 1;
      if (sid) ensureSchool(sid).meals += 1;
      add(o.entreeId, portion, 1, sid);
      (o.sideIds || []).forEach((s: string) => add(s, portion, 1, sid));
      if (o.drinkId) add(o.drinkId, portion, 1, sid);
      if (o.familyTrayId) add(o.familyTrayId, "Regular", 1, sid);
      if (o.birthdayTreatId) add(o.birthdayTreatId, portion, 1, sid);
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
      const sid = b.schoolId || "";
      (b.items || []).forEach((bi: any) => {
        add(bi.itemId, bi.portionSize, bi.quantity || 0, sid);
        if (menuById.get(bi.itemId)?.category === "entree") {
          const q = bi.quantity || 0;
          bulkMeals += q;
          if (sid) ensureSchool(sid).meals += q;
        }
      });
    });

    const sortItems = (arr: Tally[]) => arr.sort((a, b) =>
      (ORDER.indexOf(a.category) - ORDER.indexOf(b.category)) || (b.total - a.total) || a.name.localeCompare(b.name)
    );
    const list = sortItems([...items.values()]).map(it => ({ ...it, status: statusById[it.id] || "todo" }));

    const schools = [...bySchool.values()]
      .map(sb => ({ schoolId: sb.schoolId, school: sb.school, meals: sb.meals, items: sortItems([...sb.items.values()]) }))
      .sort((a, b) => (b.meals - a.meals) || a.school.localeCompare(b.school));

    res.status(200).json({
      configured: true,
      date,
      generatedAt: new Date().toISOString(),
      totalMeals: parentMeals + bulkMeals,
      items: list,
      schools,
      allergyMeals: allergyMeals.sort((a, b) => Number(b.strict) - Number(a.strict)),
    });
  } catch (err: any) {
    console.error("kitchen production error:", err);
    res.status(500).json({ error: err.message || "Failed to load production." });
  }
}
