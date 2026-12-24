import { safeId } from "./catalogo.js";

/** Une cambios de dos teléfonos sobre la misma base, elemento por elemento. */
const stable = (v) => {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  }
  return JSON.stringify(v ?? null);
};
export const same = (a, b) => stable(a) === stable(b);
export const clone = (v) => JSON.parse(JSON.stringify(v ?? null));

export function mergeById(base, mine, theirs) {
  const index = (list) => new Map((list || []).map((x) => [x.id, x]));
  const b = index(base);
  const m = index(mine);
  const t = index(theirs);
  const out = [];
  for (const id of new Set([...m.keys(), ...t.keys()])) {
    const was = b.get(id);
    const my = m.get(id);
    const their = t.get(id);
    let pick;
    if (same(my, was)) pick = their;
    else if (same(their, was)) pick = my;
    // Uno lo borró y otro lo editó: se conserva lo editado.
    else if (!my || !their) pick = my || their;
    else pick = String(their.updatedAt || "") > String(my.updatedAt || "") ? their : my;
    if (pick) out.push(pick);
  }
  return out;
}

export const EMPTY_KITCHEN = { meals: [], prices: [], settings: {} };

const rows = (list) => (Array.isArray(list) ? list : []).filter((x) => x && typeof x === "object").map((x) => ({ ...x, id: safeId(x.id) }));

export function normalizeKitchen(data) {
  const d = data && typeof data === "object" ? data : {};
  return {
    meals: rows(d.meals),
    prices: rows(d.prices),
    settings: d.settings && typeof d.settings === "object" ? d.settings : {},
  };
}

export function mergeKitchen(base, mine, theirs) {
  const b = normalizeKitchen(base);
  const m = normalizeKitchen(mine);
  const t = normalizeKitchen(theirs);
  return {
    meals: mergeById(b.meals, m.meals, t.meals),
    prices: mergeById(b.prices, m.prices, t.prices),
    settings: same(m.settings, b.settings) ? t.settings : m.settings,
  };
}
