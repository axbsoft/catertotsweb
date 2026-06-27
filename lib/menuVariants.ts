// Consolidate menu variants on import. Recognises that "Organic Apple Juice" is
// the same base item as "Apple Juice" plus an Organic upgrade, and folds it in as
// an option (priced at the difference) instead of creating a separate item.
//
// Rules (per product decisions):
//   • Standards (Organic/Halal/Kosher) → merged into the base item as upgrades.
//   • "SS" / single-serve → treated as the base item (label dropped).
//   • Gallon / Quart / bulk / family tray → kept as their own separate items.
//   • Only consolidates when a plain base exists in the group (never fabricates one).

export interface VariantRow { name: string; category: string; price: number | string; [k: string]: any; }
export interface ItemOption { id: string; label: string; priceDelta: number; }

const STANDARDS: { label: string; re: RegExp }[] = [
  { label: 'Organic', re: /\b(organic|org)\b/i },
  { label: 'Halal', re: /\bhalal\b/i },
  { label: 'Kosher', re: /\bkosher\b/i },
];
const SS_RE = /\(?\bss\b\)?|\bsingle[\s-]?serve\b/i;
const BULK_RE = /\b(gallon|gal|quart|qt|bulk|tray|family\s*tray)\b/i;

const cleanName = (s: string) => s.replace(/\([^)]*\)/g, ' ').replace(/\s{2,}/g, ' ').replace(/^[\s\-–·,]+|[\s\-–·,]+$/g, '').trim();
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const normKey = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const priceOf = (v: any) => { const n = Number(String(v ?? '').replace(/[^0-9.]/g, '')); return isFinite(n) ? n : 0; };

export function consolidateVariants<T extends VariantRow>(rows: T[]): { items: T[]; mergedCount: number; affected: number } {
  const passthrough: T[] = [];
  const groups = new Map<string, { base?: T; basePrice: number; baseName: string; variants: { row: T; stds: string[] }[]; plainExtras: number }>();

  for (const row of rows) {
    const name = String(row.name || '');
    if (BULK_RE.test(name)) { passthrough.push(row); continue; } // bulk = its own item

    const stds: string[] = [];
    let stripped = name;
    for (const s of STANDARDS) if (s.re.test(stripped)) { stds.push(s.label); stripped = stripped.replace(s.re, ' '); }
    stripped = stripped.replace(SS_RE, ' '); // drop single-serve label
    const baseName = cleanName(stripped);
    if (!baseName) { passthrough.push(row); continue; }

    const key = `${row.category}::${normKey(baseName)}`;
    if (!groups.has(key)) groups.set(key, { basePrice: 0, baseName, variants: [], plainExtras: 0 });
    const g = groups.get(key)!;

    if (stds.length === 0) {
      const p = priceOf(row.price);
      if (!g.base) { g.base = { ...row, name: baseName }; g.basePrice = p; }
      else { g.plainExtras++; if (p > 0 && p < g.basePrice) { g.base = { ...row, name: baseName }; g.basePrice = p; } } // dup plain/SS → fold into base
    } else {
      g.variants.push({ row, stds });
    }
  }

  let mergedCount = 0, affected = 0;
  const out: T[] = [...passthrough];
  for (const g of groups.values()) {
    if (!g.base) { for (const v of g.variants) out.push(v.row); continue; } // no base → leave variants as-is
    const base = g.base;
    const opts: ItemOption[] = Array.isArray((base as any).options) ? [...(base as any).options] : [];
    const have = new Set(opts.map(o => o.id));
    let merged = g.plainExtras;
    for (const v of g.variants) {
      merged++;
      for (const label of v.stds) {
        const id = slug(label);
        if (have.has(id)) continue;
        const delta = Math.max(0, Math.round((priceOf(v.row.price) - g.basePrice) * 100) / 100);
        opts.push({ id, label, priceDelta: delta });
        have.add(id);
      }
    }
    if (opts.length) (base as any).options = opts;
    if (merged > 0) { mergedCount += merged; affected++; }
    out.push(base);
  }
  return { items: out, mergedCount, affected };
}
