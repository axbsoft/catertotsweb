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

// Cambro carriers, measured in 400-half-pan slots (per the sheet's table).
// A full pan takes 2 slots. Ordered largest-first for the greedy suggestion.
export const CAMBROS = [
  { model: 'Cambro 400', halfPanSlots: 8 },
  { model: 'Cambro 300', halfPanSlots: 6 },
  { model: 'Cambro 140', halfPanSlots: 2 },
] as const;

export interface PackingPlan {
  containers: { size: ContainerSize; label: string; count: number; fullPans: number; halfPans: number; ovenLoads: number }[];
  totalFullPans: number;
  totalHalfPans: number;   // remainder half pans (after full pans)
  halfPanSlots: number;    // transport volume: fullPans*2 + halfPans
  ovenLoads: number;
  cambros: { model: string; count: number }[];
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
      const fullPans = Math.floor(count / spec.perFullPan);
      const rest = count - fullPans * spec.perFullPan;
      const halfPans = Math.ceil(rest / spec.perHalfPan); // 0, 1 or 2
      return { size, label: spec.label, count, fullPans, halfPans, ovenLoads: Math.ceil(count / spec.ovenMax) };
    });

  const totalFullPans = containers.reduce((s, c) => s + c.fullPans, 0);
  const totalHalfPans = containers.reduce((s, c) => s + c.halfPans, 0);
  const halfPanSlots = totalFullPans * 2 + totalHalfPans;
  const ovenLoads = containers.reduce((s, c) => s + c.ovenLoads, 0);

  // Greedy Cambro fill: biggest carriers first, then the smallest one that
  // still fits the remainder (so 3 slots suggests a 300, not a 400).
  const cambros: { model: string; count: number }[] = [];
  let remaining = halfPanSlots;
  for (const c of CAMBROS) {
    if (remaining <= 0) break;
    const isSmallest = c.model === CAMBROS[CAMBROS.length - 1].model;
    const n = isSmallest ? Math.ceil(remaining / c.halfPanSlots) : Math.floor(remaining / c.halfPanSlots);
    if (n > 0) {
      cambros.push({ model: c.model, count: n });
      remaining -= n * c.halfPanSlots;
    }
  }
  // A leftover smaller than the smallest carrier still needs one more of it.
  if (remaining > 0) {
    const smallest = CAMBROS[CAMBROS.length - 1];
    const existing = cambros.find(c => c.model === smallest.model);
    if (existing) existing.count += 1; else cambros.push({ model: smallest.model, count: 1 });
  }

  return { containers, totalFullPans, totalHalfPans, halfPanSlots, ovenLoads, cambros };
}
