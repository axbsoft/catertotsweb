// Google Sheets ⇄ menu_items sync endpoint.
//
// The companion Google Apps Script (bound to the menu spreadsheet) calls this:
//   • GET  → exports the current menu_items as header + rows so the sheet starts
//            populated and "Pull from App" can refresh it.
//   • POST → validates the sheet rows and batch-upserts them into menu_items.
//
// Because App.tsx subscribes to menu_items with onSnapshot, an upsert here shows
// up live in the menu, parent portal and kitchen with no deploy or refresh.
//
// Security: a single shared secret (MENU_SYNC_SECRET, falling back to CRON_SECRET)
// pasted into both Vercel and the Apps Script. Sent as `x-menu-sync-secret`,
// `Authorization: Bearer <secret>`, or `?key=<secret>`.
//
// Design rules (see chat decisions):
//   • Upsert with merge — a row removed from the sheet is NEVER deleted. To retire
//     an item set Active=FALSE (soft delete; App.tsx hides active:false).
//   • A BLANK cell leaves the existing value untouched (so a blank Image URL won't
//     wipe a photo set in the in-app Media Library). Type "none" to explicitly
//     clear Junior/Super Price (-> null) or Paid Upgrades (-> []).
//   • New rows with a blank ID get a generated slug id, returned in `assignedIds`
//     so the script can write them back (next sync updates instead of duplicating).
import { getAdmin } from "../_lib/firebaseAdmin.js";

// Canonical column order. The Apps Script matches by header NAME (so columns can be
// reordered in the sheet); this order is only used when we EXPORT a fresh sheet.
const HEADERS = [
  "ID", "Active", "Name", "Category", "Price", "Junior Price", "Super Price",
  "Description", "Tags", "Portion", "Image URL",
  "Calories", "Protein", "Carbs", "Fat", "Fiber (g)", "Sugar (g)", "Sodium (mg)",
  "Allergens", "Paid Upgrades", "Emergency", "Birthday Treat", "Pre-Packed",
  "Par Level", "Kitchen Notes",
];

const CATEGORIES = ["entree", "side", "drink", "snack", "condiment", "family_tray"];

function authorized(req: any): boolean {
  const secret = process.env.MENU_SYNC_SECRET || process.env.CRON_SECRET;
  if (!secret) return false;
  const hdr = req.headers?.["x-menu-sync-secret"] || "";
  const auth = req.headers?.authorization || req.headers?.Authorization || "";
  const qs = req.query?.key || "";
  return hdr === secret || auth === `Bearer ${secret}` || qs === secret;
}

function parseBody(req: any): any {
  try { return typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {}); }
  catch { return {}; }
}

// --- cell parsers ---------------------------------------------------------
const isBlank = (v: any) => v === undefined || v === null || String(v).trim() === "";
const str = (v: any) => String(v ?? "").trim();
const num = (v: any) => { const n = Number(String(v).replace(/[$,]/g, "").trim()); return Number.isFinite(n) ? n : undefined; };
const list = (v: any) => str(v).split(",").map(s => s.trim()).filter(Boolean);
const bool = (v: any) => { const s = str(v).toLowerCase(); return s === "true" || s === "yes" || s === "1" || s === "y"; };
// Junior/Super price: blank = leave untouched; "none"/"-"/"n/a" = null (not offered); else number.
function nullableNum(v: any): number | null | undefined {
  if (isBlank(v)) return undefined;
  const s = str(v).toLowerCase();
  if (s === "none" || s === "-" || s === "n/a" || s === "na") return null;
  return num(v);
}
// Paid Upgrades cell: "halal|Halal|2; organic|Organic|1.5". Blank = untouched; "none" = [].
function parseUpgrades(v: any): { id: string; label: string; priceDelta: number }[] | undefined {
  if (isBlank(v)) return undefined;
  if (str(v).toLowerCase() === "none") return [];
  const out: { id: string; label: string; priceDelta: number }[] = [];
  for (const part of str(v).split(";")) {
    const p = part.trim();
    if (!p) continue;
    const [id, label, delta] = p.split("|").map(x => (x || "").trim());
    if (!id || !label) continue;
    out.push({ id, label, priceDelta: num(delta) ?? 0 });
  }
  return out;
}
// Google Drive share links (.../file/d/<ID>/view, open?id=<ID>, uc?id=<ID>) aren't
// hot-linkable as images. Rewrite them to the thumbnail endpoint, which renders in both
// Sheets and the app. (The file must be shared "Anyone with the link" to load.) Other
// URLs pass through unchanged. Idempotent — a thumbnail URL re-normalises to itself.
function normalizeImageUrl(url: string): string {
  const u = str(url);
  if (!u) return u;
  const m = u.match(/drive\.google\.com\/(?:file\/d\/|[^?]*[?&]id=)([a-zA-Z0-9_-]{10,})/);
  if (m) return `https://drive.google.com/thumbnail?id=${m[1]}&sz=w1000`;
  return u;
}

function slugId(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
  return "m_" + (base || "item");
}

// Map an existing MenuItem doc -> a sheet row aligned to HEADERS.
function itemToRow(it: any): any[] {
  const n = it.nutrition || {};
  const upgrades = Array.isArray(it.options)
    ? it.options.map((o: any) => `${o.id}|${o.label}|${o.priceDelta ?? 0}`).join("; ")
    : "";
  return [
    it.id ?? "",
    it.active === false ? "FALSE" : "TRUE",
    it.name ?? "",
    it.category ?? "",
    it.price ?? "",
    it.juniorPrice === null ? "none" : (it.juniorPrice ?? ""),
    it.superPrice === null ? "none" : (it.superPrice ?? ""),
    it.description ?? "",
    Array.isArray(it.tags) ? it.tags.join(", ") : "",
    it.portion ?? "",
    it.image ?? "",
    n.calories ?? "",
    n.protein ?? "",
    n.carbs ?? "",
    n.fat ?? "",
    n.fiberG ?? "",
    n.sugarG ?? "",
    n.sodiumMg ?? "",
    Array.isArray(n.allergens) ? n.allergens.join(", ") : "",
    upgrades,
    it.isEmergency ? "TRUE" : "FALSE",
    it.isBirthdayTreat ? "TRUE" : "FALSE",
    it.prePacked === true ? "TRUE" : (it.prePacked === false ? "FALSE" : ""),
    it.parLevel ?? "",
    it.kitchenNotes ?? "",
  ];
}

// Build a partial MenuItem (only the fields the row provides) for merge-upsert.
// Returns { item, errors }. errors are fatal for the row (it's skipped).
function rowToItem(get: (h: string) => any): { item: any; errors: string[] } {
  const errors: string[] = [];
  const item: any = {};

  const name = str(get("Name"));
  if (!name) errors.push("Name is required");
  else item.name = name;

  const category = str(get("Category")).toLowerCase();
  if (!category) errors.push("Category is required");
  else if (!CATEGORIES.includes(category)) errors.push(`Category "${category}" not one of ${CATEGORIES.join("/")}`);
  else item.category = category;

  const price = num(get("Price"));
  if (price === undefined) errors.push("Price is required and must be a number");
  else if (price < 0) errors.push("Price cannot be negative");
  else item.price = price;

  const jr = nullableNum(get("Junior Price")); if (jr !== undefined) item.juniorPrice = jr;
  const sr = nullableNum(get("Super Price"));  if (sr !== undefined) item.superPrice = sr;

  if (!isBlank(get("Description"))) item.description = str(get("Description"));
  if (!isBlank(get("Tags"))) item.tags = list(get("Tags"));
  if (!isBlank(get("Portion"))) item.portion = str(get("Portion"));
  if (!isBlank(get("Image URL"))) item.image = normalizeImageUrl(get("Image URL"));
  if (!isBlank(get("Par Level"))) item.parLevel = num(get("Par Level"));
  if (!isBlank(get("Kitchen Notes"))) item.kitchenNotes = str(get("Kitchen Notes"));
  if (!isBlank(get("Emergency"))) item.isEmergency = bool(get("Emergency"));
  if (!isBlank(get("Birthday Treat"))) item.isBirthdayTreat = bool(get("Birthday Treat"));
  if (!isBlank(get("Pre-Packed"))) item.prePacked = bool(get("Pre-Packed"));

  const upgrades = parseUpgrades(get("Paid Upgrades")); if (upgrades !== undefined) item.options = upgrades;

  // Active: blank defaults to live (TRUE) so a freshly typed row is visible.
  item.active = isBlank(get("Active")) ? true : bool(get("Active"));

  // Nutrition is a nested map; Firestore merge deep-merges it, so we only send the
  // sub-fields the row provides. Skip the map entirely if none are present.
  const nutrition: any = {};
  if (!isBlank(get("Calories"))) nutrition.calories = num(get("Calories"));
  if (!isBlank(get("Protein"))) nutrition.protein = str(get("Protein"));
  if (!isBlank(get("Carbs"))) nutrition.carbs = str(get("Carbs"));
  if (!isBlank(get("Fat"))) nutrition.fat = str(get("Fat"));
  if (!isBlank(get("Fiber (g)"))) nutrition.fiberG = num(get("Fiber (g)"));
  if (!isBlank(get("Sugar (g)"))) nutrition.sugarG = num(get("Sugar (g)"));
  if (!isBlank(get("Sodium (mg)"))) nutrition.sodiumMg = num(get("Sodium (mg)"));
  if (!isBlank(get("Allergens"))) nutrition.allergens = list(get("Allergens"));
  if (Object.keys(nutrition).length) item.nutrition = nutrition;

  return { item, errors };
}

export default async function handler(req: any, res: any) {
  if (!authorized(req)) { res.status(401).json({ error: "Unauthorized" }); return; }

  const adminSdk = getAdmin();
  if (!adminSdk) { res.status(200).json({ configured: false }); return; }
  const db = adminSdk.firestore();

  // ---- EXPORT current menu -> rows for the sheet ----
  if (req.method === "GET") {
    try {
      const snap = await db.collection("menu_items").get();
      const rows = snap.docs
        .map(d => ({ id: d.id, ...(d.data() as any) }))
        .sort((a: any, b: any) =>
          (a.category || "").localeCompare(b.category || "") || (a.name || "").localeCompare(b.name || ""))
        .map(itemToRow);
      res.status(200).json({ ok: true, headers: HEADERS, rows });
    } catch (err: any) {
      console.error("menu/import GET error:", err);
      res.status(500).json({ error: err?.message || "Export failed." });
    }
    return;
  }

  if (req.method !== "POST") { res.status(405).json({ error: "Method not allowed" }); return; }

  // ---- IMPORT sheet rows -> menu_items ----
  try {
    const body = parseBody(req);
    // Accept either { headers:[...], rows:[[...]] } (what the script sends) or
    // { items:[{Header:value}, ...] }.
    let records: { get: (h: string) => any; rowNum: number }[] = [];
    if (Array.isArray(body.rows) && Array.isArray(body.headers)) {
      const idx: Record<string, number> = {};
      body.headers.forEach((h: string, i: number) => { idx[str(h)] = i; });
      records = body.rows.map((r: any[], i: number) => ({
        rowNum: i + 2, // +1 header, +1 to 1-based
        get: (h: string) => (h in idx ? r[idx[h]] : undefined),
      }));
    } else if (Array.isArray(body.items)) {
      records = body.items.map((o: any, i: number) => ({ rowNum: i + 2, get: (h: string) => o[h] }));
    } else {
      res.status(400).json({ error: "Body must include { headers, rows } or { items }." });
      return;
    }

    if (records.length > 1000) { res.status(413).json({ error: "Too many rows (max 1000 per sync)." }); return; }

    const batch = db.batch();
    let upserted = 0;
    const skipped: { row: number; reason: string }[] = [];
    const assignedIds: { row: number; id: string }[] = [];

    for (const rec of records) {
      // Skip fully-empty rows silently.
      if (isBlank(rec.get("Name")) && isBlank(rec.get("ID")) && isBlank(rec.get("Category"))) continue;

      const { item, errors } = rowToItem(rec.get);
      if (errors.length) { skipped.push({ row: rec.rowNum, reason: errors.join("; ") }); continue; }

      let id = str(rec.get("ID"));
      if (!id) { id = slugId(item.name); assignedIds.push({ row: rec.rowNum, id }); }
      item.id = id;

      batch.set(db.collection("menu_items").doc(id), item, { merge: true });
      upserted++;
    }

    if (upserted > 0) await batch.commit();
    res.status(200).json({ ok: true, upserted, skipped, assignedIds });
  } catch (err: any) {
    console.error("menu/import POST error:", err);
    res.status(500).json({ error: err?.message || "Import failed." });
  }
}
