/** Recetas, menú semanal, precios y comparador. Lógica pura: también la usa Jarvis en el servidor. */
import { daysUntil, foldText, nameKey, singularStem, statusOf, trackingOf } from "./catalogo.js";
import { ING_ROWS, RECIPE_ROWS } from "./recetas.js";

export const BASE_PEOPLE = 4;

export const STORES = [
  { id: "walmart", name: "Walmart" },
  { id: "aurrera", name: "Bodega Aurrerá" },
  { id: "soriana", name: "Soriana" },
  { id: "otra", name: "Mercado u otra" },
];

export const SLOTS = [
  { id: "d", name: "Desayuno" },
  { id: "c", name: "Comida" },
  { id: "n", name: "Cena" },
];

export const INGREDIENTS = Object.fromEntries(
  ING_ROWS.map(([id, label, base, piece, pack, approx, kind, aliases]) => [
    id,
    { id, label, base, piece, pack, approx, bulk: kind === "granel", box: kind === "latas" ? "latas" : "", aliases: aliases.split(",") },
  ])
);

export const RECIPES = RECIPE_ROWS.map(([id, name, minutes, slots, needs, steps]) => ({
  id,
  name,
  minutes,
  slots: slots.split(""),
  needs: needs.split(",").map((part) => {
    const [ing, qty] = part.split(":");
    return { ing, qty: Number(qty) };
  }),
  steps,
}));

const MEAT = new Set(["pollo", "pechuga", "molida", "bistec", "cerdo", "jamon", "chorizo", "atun", "sardina", "pescado", "consome"]);
const GROUPS = {
  carne: ["pollo", "pechuga", "molida", "bistec", "cerdo", "jamon", "chorizo"],
  lacteo: ["queso", "crema", "leche", "mantequilla", "yogurt"],
  gluten: ["pan", "bolillo", "espagueti", "sopa", "harina", "avena", "consome"],
  trigo: ["pan", "bolillo", "espagueti", "sopa", "harina"],
  marisco: ["atun", "sardina", "pescado"],
  pescado: ["atun", "sardina", "pescado"],
  picante: ["chile", "poblano", "chipotle", "guajillo", "chorizo"],
};

export const isVegetarian = (recipe) => !recipe.needs.some((n) => MEAT.has(n.ing));
export const recipeById = (id) => RECIPES.find((r) => r.id === id) || null;

const stems = (text) => foldText(text).split(" ").filter(Boolean).map(singularStem);
const ALIASES = Object.values(INGREDIENTS)
  .flatMap((ing) => ing.aliases.map((a) => ({ id: ing.id, words: stems(a) })))
  .sort((a, b) => b.words.length - a.words.length);
/** Empiezan como un ingrediente, pero son otra cosa. */
const NOT_INGREDIENT = [
  "queso crema", "queso parmesano", "queso para nachos", "papas fritas", "papas sabritas", "papas a la francesa",
  "pan molido", "pan dulce", "pan tostado", "pan arabe", "leche condensada", "leche evaporada", "leche en polvo",
  "leche chocolate", "crema batida", "aceite en aerosol", "tortilla harina", "tortillas de harina", "arroz con leche",
  "huevo cocido", "chile en polvo", "ajo en polvo", "cebolla en polvo", "salsa catsup",
].map(stems);

const startsWith = (words, prefix) => prefix.every((w, i) => words[i] === w);

/** Ingrediente de cocina de un producto: "Queso Oaxaca" → queso, "Leche de coco" → null. */
export function ingredientOf(name) {
  const words = stems(name);
  if (!words.length || NOT_INGREDIENT.some((p) => startsWith(words, p))) return null;
  const hit = ALIASES.find((a) => startsWith(words, a.words));
  if (!hit) return null;
  if (words[hit.words.length] === "de") return null;
  return INGREDIENTS[hit.id];
}

/** Lleva una cantidad a la unidad base (g, ml o pza). */
function toBase(ing, qty, unit) {
  const n = Number(qty) || 0;
  const u = String(unit || "pzas");
  if (["paquetes", "bolsas", "latas", "cajas"].includes(u)) {
    return ing ? { dim: ing.base, val: n * ing.pack } : { dim: u, val: n };
  }
  const count = u === "docena" ? n * 12 : u === "pzas" ? n : null;
  if (count !== null) {
    if (!ing || ing.base === "pza") return { dim: "pza", val: count };
    return { dim: ing.base, val: count * (ing.piece || ing.pack) };
  }
  const small = u === "kg" || u === "l" ? n * 1000 : n;
  if (!ing) return { dim: u === "kg" || u === "g" ? "g" : "ml", val: small };
  if (ing.base === "pza") return { dim: "pza", val: ing.piece ? small / ing.piece : small };
  return { dim: ing.base, val: small };
}

/** Convierte entre unidades de un producto conocido. null = no se puede sin inventar. */
export function convertQty(name, qty, from, to) {
  if (from === to) return Number(qty) || 0;
  const ing = ingredientOf(name);
  const a = toBase(ing, qty, from);
  const one = toBase(ing, 1, to);
  if (a.dim !== one.dim || !(one.val > 0)) return null;
  return Math.round((a.val / one.val) * 100) / 100;
}

/** Lo que hay por ingrediente. Lo caducado no cuenta; "hay" sin cantidad cuenta como suficiente. */
export function stockByIngredient(items) {
  const stock = {};
  for (const item of items || []) {
    if (!(Number(item.qty) > 0) || statusOf(item) === "expired") continue;
    const ing = ingredientOf(item.name);
    if (!ing) continue;
    const row = (stock[ing.id] ||= { qty: 0, days: null });
    row.qty += trackingOf(item) === "hay" ? Infinity : toBase(ing, item.qty, item.unit).val;
    const days = daysUntil(item.expiry);
    if (days !== null && (row.days === null || days < row.days)) row.days = days;
  }
  return stock;
}

/** Suma ingredientes de varias comidas y descuenta lo que ya hay. */
export function missingFor(meals, stock) {
  const need = {};
  for (const meal of meals) {
    const recipe = meal.recipe || recipeById(meal.recipeId);
    if (!recipe) continue;
    for (const n of recipe.needs) need[n.ing] = (need[n.ing] || 0) + (n.qty * meal.people) / BASE_PEOPLE;
  }
  return Object.entries(need)
    .map(([id, qty]) => ({ ing: INGREDIENTS[id], need: qty, missing: Math.max(0, qty - (stock[id]?.qty || 0)) }))
    .filter((row) => row.missing > row.need * 0.05);
}

/** Cantidad de súper: a granel lo justo; empacado, presentaciones completas. */
export function buyAmount(ing, missing) {
  if (ing.base === "pza") return { qty: ing.bulk ? Math.ceil(missing) : Math.ceil(missing / ing.pack - 0.02) * ing.pack, unit: "pzas" };
  const small = ing.bulk ? Math.ceil(missing / 50) * 50 : Math.max(1, Math.ceil(missing / ing.pack - 0.02)) * ing.pack;
  if (ing.box) return { qty: small / ing.pack, unit: ing.box };
  if (small >= 1000) return { qty: Math.round(small / 10) / 100, unit: ing.base === "ml" ? "l" : "kg" };
  return { qty: small, unit: ing.base };
}

/** Lo que se paga por cubrir una necesidad con un precio anotado. */
function priceCost(price, ing, need) {
  const size = toBase(ing, price.size, price.unit);
  if (!(size.val > 0) || size.dim !== need.dim) return Number(price.price);
  const times = ing?.bulk ? need.val / size.val : Math.max(1, Math.ceil(need.val / size.val - 0.02));
  return Number(price.price) * times;
}

const newer = (a, b) => (`${a.date} ${a.updatedAt || ""}` > `${b.date} ${b.updatedAt || ""}` ? a : b);

/** Último precio de cada producto en cada tienda. */
export function latestPrices(prices) {
  const map = new Map();
  for (const p of prices || []) {
    const key = `${nameKey(p.name)}|${p.store}`;
    map.set(key, map.has(key) ? newer(p, map.get(key)) : p);
  }
  return [...map.values()];
}

/** Costo de lo que falta: tu precio más bajo anotado o, si no hay, un estimado general. */
export function estimate(missing, latest) {
  let total = 0;
  let known = 0;
  for (const row of missing) {
    const need = { dim: row.ing.base, val: row.missing };
    const mine = latest.filter((p) => ingredientOf(p.name)?.id === row.ing.id).map((p) => priceCost(p, row.ing, need));
    if (mine.length) {
      known += 1;
      total += Math.min(...mine);
    } else {
      const unit = row.ing.bulk && row.ing.base !== "pza" ? 1000 : row.ing.bulk ? 1 : row.ing.pack;
      total += priceCost({ price: row.ing.approx, size: unit, unit: row.ing.base === "pza" ? "pzas" : row.ing.base }, row.ing, need);
    }
  }
  return { total: Math.round(total), known, count: missing.length };
}

/** Recetas que no llevan lo que se quiere evitar. */
export function allowedRecipes({ avoid = "", vegetarian = false } = {}) {
  const words = String(avoid).split(/[,;\n]| y /).map((w) => stems(w).join(" ")).filter(Boolean);
  const banned = new Set();
  for (const word of words) {
    for (const [group, ids] of Object.entries(GROUPS)) if (word === group || word === singularStem(group)) ids.forEach((id) => banned.add(id));
    for (const ing of Object.values(INGREDIENTS)) {
      if ([ing.label, ...ing.aliases].some((a) => ` ${stems(a).join(" ")} `.includes(` ${word} `))) banned.add(ing.id);
    }
  }
  return RECIPES.filter((r) => (!vegetarian || isVegetarian(r)) && !r.needs.some((n) => banned.has(n.ing)));
}

export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Arma el menú: usa primero lo que caduca y lo que ya hay, varía y respeta el presupuesto si se puede. */
export function planMenu({ items, prices, budget, people, days, slots, start, avoid, vegetarian, random = Math.random }) {
  const pool = allowedRecipes({ avoid, vegetarian });
  const stock = stockByIngredient(items);
  const latest = latestPrices(prices);
  const cost = (meals) => estimate(missingFor(meals, stock), latest).total;
  const meals = [];
  const emptySlots = new Set();
  let spent = 0;

  for (let day = 0; day < days; day += 1) {
    for (const slot of slots) {
      const options = pool.filter((r) => r.slots.includes(slot));
      if (!options.length) {
        emptySlots.add(slot);
        continue;
      }
      let best = null;
      for (const recipe of options) {
        const meal = { recipe, recipeId: recipe.id, slot, people, day: addDays(start, day) };
        const extra = cost([...meals, meal]) - spent;
        const uses = meals.filter((m) => m.recipeId === recipe.id).length;
        const main = recipe.needs[0].ing;
        const near = meals.slice(-slots.length).some((m) => m.recipe.needs[0].ing === main);
        const rescue = recipe.needs.filter((n) => {
          const left = stock[n.ing]?.days;
          return left !== null && left !== undefined && left <= 5 && left >= day;
        }).length;
        const score = extra / people + uses * 60 + (near ? 12 : 0) - rescue * 15 + random() * 14;
        if (!best || score < best.score) best = { score, meal };
      }
      meals.push(best.meal);
      spent = cost(meals);
    }
  }

  for (let turn = 0; budget > 0 && spent > budget && turn < 30; turn += 1) {
    let best = null;
    meals.forEach((old, index) => {
      for (const recipe of pool) {
        if (!recipe.slots.includes(old.slot) || meals.filter((m) => m.recipeId === recipe.id).length >= 2) continue;
        const next = meals.slice();
        next[index] = { ...old, recipe, recipeId: recipe.id };
        const total = cost(next);
        if (total < (best?.total ?? spent)) best = { total, next };
      }
    });
    if (!best) break;
    meals.splice(0, meals.length, ...best.next);
    spent = best.total;
  }
  return { meals: meals.map(({ recipe, ...meal }) => meal), total: spent, emptySlots: [...emptySlots] };
}

/** Otra receta para el mismo tiempo, sin repetir las del menú si hay de dónde. */
export function swapRecipe(meal, meals, settings, random = Math.random) {
  const pool = allowedRecipes(settings).filter((r) => r.slots.includes(meal.slot) && r.id !== meal.recipeId);
  const fresh = pool.filter((r) => !meals.some((m) => m.recipeId === r.id));
  const from = fresh.length ? fresh : pool;
  return from.length ? from[Math.floor(random() * from.length)] : null;
}

/** Recetas ordenadas por lo que falta en casa. */
export function suggestRecipes(items, limit = 3) {
  const stock = stockByIngredient(items);
  return RECIPES.map((recipe) => {
    const missing = missingFor([{ recipe, people: BASE_PEOPLE }], stock).map((m) => m.ing.label);
    const have = recipe.needs.map((n) => INGREDIENTS[n.ing].label).filter((l) => !missing.includes(l));
    return { id: recipe.id, name: recipe.name, time: `${recipe.minutes} min`, how: recipe.steps[0], have, missing };
  })
    .sort((a, b) => a.missing.length - b.missing.length || b.have.length - a.have.length)
    .slice(0, limit);
}

/**
 * Compara la lista en cada tienda. Solo declara más barata a una tienda sobre
 * productos con precio en TODAS las comparadas: comparar listas incompletas engaña.
 */
export function compareStores(rows, prices) {
  const latest = latestPrices(prices);
  const lines = rows.map((row) => {
    const ing = ingredientOf(row.name);
    const need = toBase(ing, row.qty, row.unit);
    const costs = {};
    for (const p of latest) {
      if (nameKey(p.name) === nameKey(row.name)) costs[p.store] = { cost: priceCost(p, ing, need), price: p };
    }
    return { ...row, costs };
  });
  const stores = STORES.map((s) => {
    const priced = lines.filter((l) => l.costs[s.id]);
    return { ...s, priced: priced.length, total: priced.reduce((t, l) => t + l.costs[s.id].cost, 0) };
  }).filter((s) => s.priced);
  const common = lines.filter((l) => stores.every((s) => l.costs[s.id]));
  const result = { lines, stores, common: common.length, ranking: [], split: null, noPrice: lines.filter((l) => !Object.keys(l.costs).length) };
  if (stores.length < 2 || !common.length) return result;
  result.ranking = stores
    .map((s) => ({ ...s, total: common.reduce((t, l) => t + l.costs[s.id].cost, 0) }))
    .sort((a, b) => a.total - b.total);
  const picks = {};
  let total = 0;
  for (const line of common) {
    // En empate gana la tienda más barata en total, para no mandar a otra sin motivo.
    let store = result.ranking[0].id;
    for (const s of result.ranking) if (line.costs[s.id].cost < line.costs[store].cost - 0.005) store = s.id;
    (picks[store] ||= []).push(line);
    total += line.costs[store].cost;
  }
  result.split = { total, picks, saving: result.ranking[0].total - total };
  return result;
}

/** Precio por kilo, litro o pieza, para comparar presentaciones distintas. */
export function unitPrice(price) {
  const size = toBase(ingredientOf(price.name), price.size, price.unit);
  if (!(size.val > 0)) return null;
  if (size.dim === "g") return { value: (price.price / size.val) * 1000, per: "kg" };
  if (size.dim === "ml") return { value: (price.price / size.val) * 1000, per: "l" };
  if (size.dim === "pza") return { value: price.price / size.val, per: "pza" };
  return { value: price.price / size.val, per: size.dim };
}

/** Descuenta del inventario lo que se usó. Lo que solo dice "hay" no se toca. */
export function useIngredients(items, meal) {
  const recipe = recipeById(meal.recipeId);
  if (!recipe) return [];
  const changed = [];
  for (const need of recipe.needs) {
    let left = (need.qty * meal.people) / BASE_PEOPLE;
    const rows = items
      .filter((i) => Number(i.qty) > 0 && trackingOf(i) === "cuenta" && statusOf(i) !== "expired" && ingredientOf(i.name)?.id === need.ing)
      .sort((a, b) => (a.expiry || "9999").localeCompare(b.expiry || "9999"));
    for (const item of rows) {
      if (left <= 0) break;
      const ing = INGREDIENTS[need.ing];
      const one = toBase(ing, 1, item.unit).val;
      const have = item.qty * one;
      const used = Math.min(have, left);
      left -= used;
      item.qty = Math.max(0, Math.round(((have - used) / one) * 100) / 100);
      item.updatedAt = new Date().toISOString();
      changed.push(item.name);
    }
  }
  return changed;
}
