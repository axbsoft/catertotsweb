// Digitized from the kitchen's laminated "PkgedHOTPANMarkingGuide" sheet
// (Cater Tots Too, Inc — reviewed 11/12/15, with the chef's handwritten
// corrections applied). All capacities live HERE so the chef's future edits
// are a one-file change.
//
// Container model: hot meals are portioned into cups — Junior meals use the
// 5oz container, Regular/Super use the 8oz (the 12oz row was crossed out on
// the sheet, so Super packs in 8oz too). Cups stack into 4"-deep steam pans
// ("400" pans), pans go into holding ovens, and out the door in Cambro
// carriers measured in 400-half-pan slots.

export const CONTAINER_SPECS = {
  '5oz': {
    label: '5oz cup (Junior)',
    perFullPan: 24,   // 8 stacks × 3 high
    perHalfPan: 12,
    stackHigh: 3,
    ovenMax: 90,      // per holding oven
  },
  '8oz': {
    label: '8oz cup (Regular/Super)',
    perFullPan: 16,   // 8 stacks × 2 high
    perHalfPan: 8,
    stackHigh: 2,
    ovenMax: 56,      // sheet said 60; chef corrected to 56
  },
} as const;

export type ContainerSize = keyof typeof CONTAINER_SPECS;

// Special packing styles — foods that pack LOOSE into the pan (or in their own
// rectangle containers) instead of portion cups. Per-pan numbers straight from
// the sheet's item rows, chef's handwritten corrections applied. An item's
// admin-set `packStyle` selects one of these; absent/'cup' = cup math above.
// Portion size doesn't change these counts (a hot dog is a hot dog), so they
// apply to the item's TOTAL count. `ovenMax` only where the sheet gives one.
export const PACK_STYLES = {
  cup:       { label: 'Portion cups (default)', perFullPan: 0,  perHalfPan: 0 },
  hotdog:    { label: 'Hot dogs',               perFullPan: 36, perHalfPan: 14 },           // 36 circled by chef
  hamburger: { label: 'Hamburgers',             perFullPan: 30, perHalfPan: 12 },           // 30 circled by chef
  burrito:   { label: 'Burritos',               perFullPan: 28, perHalfPan: 14 },           // corrected 34→28, 15→14
  potato:    { label: 'Baked potatoes',         perFullPan: 28, perHalfPan: 12 },
  rectangle: { label: 'Rectangle (chx legs)',   perFullPan: 14, perHalfPan: 8, ovenMax: 40 }, // handwritten "rectangles = 40"
} as const;

export type PackStyle = keyof typeof PACK_STYLES;

// Cambro carriers, measured in 400-half-pan slots (per the sheet's table).
// A full pan takes 2 slots. Ordered largest-first for the greedy suggestion.
export const CAMBROS = [
  { model: 'Cambro 400', halfPanSlots: 8 },
  { model: 'Cambro 300', halfPanSlots: 6 },
  { model: 'Cambro 140', halfPanSlots: 2 },
] as const;

export interface PackingPlan {
  containers: { size: ContainerSize; label: string; count: number; fullPans: number; halfPans: number; ovenLoads: number }[];
  // Loose-packed / rectangle items, one line per style actually on the menu today.
  specials: { style: PackStyle; label: string; count: number; fullPans: number; halfPans: number; ovenLoads?: number }[];
  totalFullPans: number;
  totalHalfPans: number;   // remainder half pans (after full pans)
  halfPanSlots: number;    // transport volume: fullPans*2 + halfPans
  ovenLoads: number;
  cambros: { model: string; count: number }[];
}

// Split a count into full pans + remainder half pans for a given capacity pair.
// A remainder that would need 3+ half pans takes more Cambro slots than one more
// full pan (halves are 1 slot, fulls are 2) — roll it into a full instead.
function toPans(count: number, perFull: number, perHalf: number) {
  let fullPans = Math.floor(count / perFull);
  const rest = count - fullPans * perFull;
  let halfPans = rest > 0 ? Math.ceil(rest / perHalf) : 0;
  if (halfPans > 2) { fullPans += 1; halfPans = 0; }
  return { fullPans, halfPans };
}

// Greedy Cambro fill: biggest carriers first, then the smallest one that
// still fits the remainder (so 3 slots suggests a 300, not a 400).
function suggestCambros(halfPanSlots: number): { model: string; count: number }[] {
  const cambros: { model: string; count: number }[] = [];
  let remaining = halfPanSlots;
  for (const c of CAMBROS) {
    if (remaining <= 0) break;
    const isSmallest = c.model === CAMBROS[CAMBROS.length - 1].model;
    const n = isSmallest ? Math.ceil(remaining / c.halfPanSlots) : Math.floor(remaining / c.halfPanSlots);
    if (n > 0) { cambros.push({ model: c.model, count: n }); remaining -= n * c.halfPanSlots; }
  }
  if (remaining > 0) {
    const smallest = CAMBROS[CAMBROS.length - 1];
    const existing = cambros.find(c => c.model === smallest.model);
    if (existing) existing.count += 1; else cambros.push({ model: smallest.model, count: 1 });
  }
  return cambros;
}

// Full plan from the day's hot items: cup-packed items use portion-size cup math,
// items with a special packStyle use their own per-pan numbers from the sheet.
export function computePackingPlanForItems(
  items: { packStyle?: string; junior: number; regular: number; super: number }[]
): PackingPlan {
  let jr = 0, reg = 0, sup = 0;
  const specialCounts = new Map<PackStyle, number>();
  for (const it of items) {
    const style = (it.packStyle && it.packStyle in PACK_STYLES ? it.packStyle : 'cup') as PackStyle;
    if (style === 'cup') { jr += it.junior; reg += it.regular; sup += it.super; }
    else specialCounts.set(style, (specialCounts.get(style) || 0) + it.junior + it.regular + it.super);
  }

  const base = computePackingPlan(jr, reg, sup);
  const specials = [...specialCounts.entries()]
    .filter(([, count]) => count > 0)
    .map(([style, count]) => {
      const spec = PACK_STYLES[style];
      const { fullPans, halfPans } = toPans(count, spec.perFullPan, spec.perHalfPan);
      const ovenMax = (spec as any).ovenMax as number | undefined;
      return { style, label: spec.label, count, fullPans, halfPans, ovenLoads: ovenMax ? Math.ceil(count / ovenMax) : undefined };
    })
    .sort((a, b) => b.count - a.count);

  const totalFullPans = base.totalFullPans + specials.reduce((s, x) => s + x.fullPans, 0);
  const totalHalfPans = base.totalHalfPans + specials.reduce((s, x) => s + x.halfPans, 0);
  const halfPanSlots = totalFullPans * 2 + totalHalfPans;
  const ovenLoads = base.ovenLoads + specials.reduce((s, x) => s + (x.ovenLoads || 0), 0);

  return { containers: base.containers, specials, totalFullPans, totalHalfPans, halfPanSlots, ovenLoads, cambros: suggestCambros(halfPanSlots) };
}

// Turn the day's cooked-meal counts into pans / oven loads / Cambros.
// `junior` → 5oz cups; `regular` + `superSize` → 8oz cups.
export function computePackingPlan(junior: number, regular: number, superSize: number): PackingPlan {
  const counts: Record<ContainerSize, number> = {
    '5oz': Math.max(0, Math.round(junior)),
    '8oz': Math.max(0, Math.round(regular) + Math.round(superSize)),
  };

  const containers = (Object.keys(counts) as ContainerSize[])
    .filter(size => counts[size] > 0)
    .map(size => {
      const spec = CONTAINER_SPECS[size];
      const count = counts[size];
      const { fullPans, halfPans } = toPans(count, spec.perFullPan, spec.perHalfPan);
      return { size, label: spec.label, count, fullPans, halfPans, ovenLoads: Math.ceil(count / spec.ovenMax) };
    });

  const totalFullPans = containers.reduce((s, c) => s + c.fullPans, 0);
  const totalHalfPans = containers.reduce((s, c) => s + c.halfPans, 0);
  const halfPanSlots = totalFullPans * 2 + totalHalfPans;
  const ovenLoads = containers.reduce((s, c) => s + c.ovenLoads, 0);

  return { containers, specials: [], totalFullPans, totalHalfPans, halfPanSlots, ovenLoads, cambros: suggestCambros(halfPanSlots) };
}
