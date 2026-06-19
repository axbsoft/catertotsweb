// Server-side nutrition helpers. Mirrors the client (constants.tsx) so a meal's
// nutrition can be snapshotted onto the order at confirm time — then the per-child
// report stays accurate even if a menu item is later edited or deleted.

export const SNAPSHOT_KEYS = ["calories", "proteinG", "carbsG", "fatG", "fiberG", "sugarG", "sodiumMg"] as const;
export type SnapshotKey = typeof SNAPSHOT_KEYS[number];

// Legacy free-text fields we parse when the structured number is absent.
const LEGACY: Partial<Record<SnapshotKey, string>> = { calories: "calories", proteinG: "protein", carbsG: "carbs", fatG: "fat" };

export const parseNutrientNumber = (v: any): number => {
  if (typeof v === "number") return isFinite(v) ? v : 0;
  if (typeof v !== "string") return 0;
  const m = v.match(/-?\d*\.?\d+/);
  return m ? (parseFloat(m[0]) || 0) : 0;
};

// One nutrient's numeric value from a nutrition object (prefer structured, else legacy).
export const itemNutrientFrom = (n: any, key: SnapshotKey): number => {
  if (!n) return 0;
  if (key === "calories") return parseNutrientNumber(n.calories);
  if (typeof n[key] === "number") return parseNutrientNumber(n[key]);
  const legacy = LEGACY[key];
  return legacy ? parseNutrientNumber(n[legacy]) : 0;
};

// Build an itemId -> nutrition-object map from the whole menu_items collection.
export async function loadNutritionMap(db: any): Promise<Record<string, any>> {
  const snap = await db.collection("menu_items").get();
  const map: Record<string, any> = {};
  snap.forEach((d: any) => { map[d.id] = (d.data() as any)?.nutrition || {}; });
  return map;
}

// Sum the tracked nutrients across a set of item ids → a snapshot object of numbers.
export function snapshotFor(nutriById: Record<string, any>, ids: (string | undefined | null)[]): Record<SnapshotKey, number> {
  const out = Object.fromEntries(SNAPSHOT_KEYS.map((k) => [k, 0])) as Record<SnapshotKey, number>;
  ids.filter(Boolean).forEach((id) => {
    const n = nutriById[id as string];
    if (!n) return;
    SNAPSHOT_KEYS.forEach((k) => { out[k] += itemNutrientFrom(n, k); });
  });
  SNAPSHOT_KEYS.forEach((k) => { out[k] = Math.round(out[k] * 10) / 10; });
  return out;
}
