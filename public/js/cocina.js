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
/** Tiendas donde se arma el presupuesto. */
export const MAIN_STORES = STORES.slice(0, 3);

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

/** Proteínas que se pueden elegir y los ingredientes de cada una. */
export const PROTEINS = [
  { id: "pollo", name: "Pollo", ings: ["pollo", "pechuga"] },
  { id: "res", name: "Res", ings: ["bistec", "molida"] },
  { id: "cerdo", name: "Cerdo", ings: ["cerdo", "chorizo"] },
  { id: "pescado", name: "Pescado, atún y sardina", ings: ["pescado", "atun", "sardina"] },
  { id: "huevo", name: "Huevo", ings: ["huevo"] },
  { id: "jamon", name: "Jamón", ings: ["jamon"] },
  { id: "leguminosas", name: "Frijol y lenteja", ings: ["frijol", "lenteja"] },
];
export const ALL_PROTEINS = PROTEINS.map((p) => p.id);

/**
 * Alergias. Se quita lo que contiene el alérgeno y también lo industrial que suele contenerlo.
 * "note" avisa de lo que una receta no puede garantizar.
 */
export const ALLERGIES = [
  { id: "huevo", name: "Huevo", words: "huevo", ings: ["huevo", "mayonesa", "sopa", "espagueti", "pan"], note: "Pan y pastas pueden llevar huevo: quité los de las recetas." },
  { id: "lacteo", name: "Leche y lácteos", words: "lacteo,leche,lactosa,queso", ings: ["leche", "queso", "crema", "mantequilla", "yogurt", "jamon", "chorizo", "pan", "consome"], note: "También quité embutidos, pan de caja y consomé, que pueden llevar leche." },
  { id: "gluten", name: "Trigo o gluten", words: "gluten,trigo,celiaco,harina", ings: ["pan", "bolillo", "espagueti", "sopa", "harina", "avena", "consome", "jamon", "chorizo", "tostada"], note: "Elige tortilla de maíz que diga “libre de gluten”." },
  { id: "pescado", name: "Pescado", words: "pescado,atun,sardina", ings: ["pescado", "atun", "sardina"] },
  { id: "marisco", name: "Mariscos", words: "marisco,camaron,crustaceo,molusco", ings: ["consome", "pescado"], note: "Quité el pescado porque suele prepararse junto a mariscos." },
  { id: "nuez", name: "Cacahuate o nueces", words: "cacahuate,nuez,almendra,mani,semilla", ings: ["avena", "pan"], note: "Ninguna receta lleva cacahuate o nueces, pero revisa las etiquetas por trazas." },
  { id: "soya", name: "Soya", words: "soya,soja", ings: ["atun", "mayonesa", "consome", "jamon", "chorizo", "pan"], note: "Usa aceite que no sea de soya: maíz, canola u oliva." },
  { id: "maiz", name: "Maíz", words: "maiz,elote", ings: ["tortilla", "tostada", "elote", "consome", "jamon"], note: "Usa aceite que no sea de maíz." },
];

export const isVegetarian = (recipe) => !recipe.needs.some((n) => MEAT.has(n.ing));
/** Proteína principal de una receta: la de mayor cantidad que no sea acompañamiento. */
export function mainProtein(recipe) {
  const order = ["pollo", "res", "cerdo", "pescado", "huevo", "jamon", "leguminosas"];
  return order.find((id) => recipe.needs.some((n) => PROTEINS.find((p) => p.id === id).ings.includes(n.ing) && (n.ing !== "huevo" || n.qty >= 4))) || "";
}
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
  const times = ing?.bulk || price.loose ? need.val / size.val : Math.max(1, Math.ceil(need.val / size.val - 0.02));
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

/**
 * Junta los precios de la familia con los públicos de Profeco.
 * Para el mismo ingrediente y tienda gana el más reciente; en empate, el de la familia.
 */
export function priceBook(family = [], published = []) {
  const byIng = {};
  const put = (id, price) => {
    const stores = (byIng[id] ||= {});
    const now = stores[price.store];
    if (!now || price.date > now.date || (price.date === now.date && now.source === "profeco")) stores[price.store] = price;
  };
  for (const p of published) {
    if (INGREDIENTS[p.ing]) put(p.ing, { ...p, source: "profeco" });
  }
  const own = latestPrices(family);
  for (const p of own) {
    const ing = ingredientOf(p.name);
    if (ing) put(ing.id, { ...p, product: p.name, source: "familia" });
  }
  const byName = {};
  for (const p of own) (byName[nameKey(p.name)] ||= {})[p.store] = { ...p, product: p.name, source: "familia" };
  return { byIng, byName };
}

const approxCost = (ing, need) => {
  const size = ing.bulk && ing.base !== "pza" ? 1000 : ing.bulk ? 1 : ing.pack;
  return priceCost({ price: ing.approx, size, unit: ing.base === "pza" ? "pzas" : ing.base }, ing, need);
};

/** Qué se compraría de cada ingrediente en una tienda, y a cuánto. */
function lineFor(row, book, store) {
  const need = { dim: row.ing.base, val: row.missing };
  const stores = book.byIng[row.ing.id] || {};
  if (stores[store]) return { ...row, cost: priceCost(stores[store], row.ing, need), price: stores[store], at: store };
  let best = null;
  for (const id of Object.keys(stores)) {
    const cost = priceCost(stores[id], row.ing, need);
    if (!best || cost < best.cost) best = { ...row, cost, price: stores[id], at: id };
  }
  return best || { ...row, cost: approxCost(row.ing, need), price: null, at: "" };
}

/**
 * Costo de comprar lo que falta en una tienda. Lo que esa tienda no tiene registrado se toma
 * de otra tienda o, al final, de un estimado general; "known" y "here" dicen cuánto es real.
 */
export function estimate(missing, book, store = "") {
  const at = (id) => {
    const lines = missing.map((row) => lineFor(row, book, id));
    return {
      store: id,
      lines,
      total: Math.round(lines.reduce((t, l) => t + l.cost, 0)),
      known: lines.filter((l) => l.price).length,
      here: lines.filter((l) => l.at === id).length,
      count: lines.length,
    };
  };
  const options = MAIN_STORES.map((s) => at(s.id));
  const chosen = options.find((o) => o.store === store) || options.reduce((a, b) => (b.total < a.total || (b.total === a.total && b.here > a.here) ? b : a));
  return { ...chosen, options };
}

/** Recetas que respetan alergias, proteínas y gustos. "unknown": lo que se escribió y no se reconoce. */
export function recipeFilter({ avoid = "", vegetarian = false, allergies = [], proteins = ALL_PROTEINS } = {}) {
  const banned = new Set();
  const unknown = [];
  for (const a of ALLERGIES) if (allergies.includes(a.id)) a.ings.forEach((id) => banned.add(id));
  for (const p of PROTEINS) if (!proteins.includes(p.id)) p.ings.forEach((id) => banned.add(id));
  for (const raw of String(avoid).split(/[,;\n]| y /)) {
    const word = stems(raw).join(" ");
    if (!word) continue;
    let hit = false;
    for (const a of ALLERGIES) {
      if (a.words.split(",").some((w) => stems(w).join(" ") === word)) {
        a.ings.forEach((id) => banned.add(id));
        hit = true;
      }
    }
    if (word === "carne") {
      ["pollo", "pechuga", "molida", "bistec", "cerdo", "jamon", "chorizo"].forEach((id) => banned.add(id));
      hit = true;
    }
    if (word === "picante") {
      ["chile", "poblano", "chipotle", "guajillo", "chorizo"].forEach((id) => banned.add(id));
      hit = true;
    }
    for (const ing of Object.values(INGREDIENTS)) {
      if ([ing.label, ...ing.aliases].some((alias) => ` ${stems(alias).join(" ")} `.includes(` ${word} `))) {
        banned.add(ing.id);
        hit = true;
      }
    }
    if (!hit) unknown.push(raw.trim());
  }
  const recipes = RECIPES.filter((r) => (!vegetarian || isVegetarian(r)) && !r.needs.some((n) => banned.has(n.ing)));
  return { recipes, unknown, banned };
}

export const allowedRecipes = (settings) => recipeFilter(settings).recipes;

export function addDays(iso, n) {
  const d = new Date(`${iso}T12:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Arma el menú: usa primero lo que caduca y lo que ya hay, reparte las proteínas y respeta el presupuesto si se puede. */
export function planMenu({ items, book, budget, people, days, slots, start, store = "", random = Math.random, ...tastes }) {
  const pool = allowedRecipes(tastes).map((r) => ({ ...r, protein: mainProtein(r) }));
  const stock = stockByIngredient(items);
  const cost = (meals) => estimate(missingFor(meals, stock), book, store).total;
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
        const sameProtein = meals.filter((m) => m.slot === slot && m.recipe.protein === recipe.protein).length;
        const newProtein = recipe.protein && !meals.some((m) => m.recipe.protein === recipe.protein);
        const yesterday = meals.some((m) => m.recipeId === recipe.id && m.day >= addDays(start, day - 1));
        const rescue = recipe.needs.filter((n) => {
          const left = stock[n.ing]?.days;
          return left !== null && left !== undefined && left <= 5 && left >= day;
        }).length;
        const score = extra / people + uses * 60 + (yesterday ? 40 : 0) + sameProtein * 22 - (newProtein ? 15 : 0) - rescue * 15 + random() * 14;
        if (!best || score < best.score) best = { score, meal };
      }
      meals.push(best.meal);
      spent = cost(meals);
    }
  }

  // Si se pasa, cambia el platillo que más ahorra, sin repetir uno más de dos veces ni dejar una sola proteína.
  for (let turn = 0; budget > 0 && spent > budget && turn < 40; turn += 1) {
    let best = null;
    meals.forEach((old, index) => {
      for (const recipe of pool) {
        if (recipe.id === old.recipeId || !recipe.slots.includes(old.slot)) continue;
        if (meals.filter((m) => m.recipeId === recipe.id).length >= 2) continue;
        if (recipe.protein && recipe.protein !== old.recipe.protein && meals.filter((m) => m.slot === old.slot && m.recipe.protein === recipe.protein).length >= 3) continue;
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
  return { meals: meals.map(({ recipe, ...meal }) => meal), total: spent, emptySlots: [...emptySlots], choices: pool.length };
}

/** Otra receta para el mismo tiempo, sin repetir las del menú si hay de dónde. */
export function swapRecipe(meal, meals, settings, random = Math.random) {
  const pool = allowedRecipes(settings).filter((r) => r.slots.includes(meal.slot) && r.id !== meal.recipeId);
  const fresh = pool.filter((r) => !meals.some((m) => m.recipeId === r.id));
  const from = fresh.length ? fresh : pool;
  return from.length ? from[Math.floor(random() * from.length)] : null;
}

/** Recetas ordenadas por lo que falta en casa. */
export function suggestRecipes(items, limit = 3, tastes = {}) {
  const stock = stockByIngredient(items);
  return allowedRecipes(tastes).map((recipe) => {
    const missing = missingFor([{ recipe, people: BASE_PEOPLE }], stock).map((m) => m.ing.label);
    const have = recipe.needs.map((n) => INGREDIENTS[n.ing].label).filter((l) => !missing.includes(l));
    return { id: recipe.id, name: recipe.name, time: `${recipe.minutes} min`, how: recipe.steps[0], steps: recipe.steps, have, missing };
  })
    .sort((a, b) => a.missing.length - b.missing.length || b.have.length - a.have.length)
    .slice(0, limit);
}

/**
 * Compara la lista en cada tienda. Solo declara más barata a una tienda sobre
 * productos con precio en TODAS las comparadas: comparar listas incompletas engaña.
 */
export function compareStores(rows, book) {
  const lines = rows.map((row) => {
    const ing = ingredientOf(row.name);
    const need = toBase(ing, row.qty, row.unit);
    const found = { ...(ing ? book.byIng[ing.id] : {}), ...book.byName[nameKey(row.name)] };
    const costs = {};
    for (const [store, price] of Object.entries(found)) costs[store] = { cost: priceCost(price, ing, need), price };
    return { ...row, costs };
  });
  const stores = MAIN_STORES.map((s) => {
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
