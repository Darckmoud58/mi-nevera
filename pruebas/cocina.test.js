import assert from "node:assert/strict";
import test from "node:test";
import { nameKey, preferredName, todayISO } from "../public/js/catalogo.js";
import {
  INGREDIENTS, RECIPES, addDays, allowedRecipes, buyAmount, compareStores, convertQty, estimate, ingredientOf,
  ALLERGIES, latestPrices, mainProtein, missingFor, planMenu, priceBook, recipeById, recipeFilter, stockByIngredient, unitPrice, useIngredients,
} from "../public/js/cocina.js";
import { mergeById } from "../public/js/unir.js";

const item = (name, qty, unit, extra = {}) => ({ id: name, name, qty, unit, tracking: unit === "hay" ? "hay" : "cuenta", minQty: 1, ...extra });
const price = (name, store, value, size, unit, date = todayISO()) => ({ id: `${name}${store}${date}`, name, store, price: value, size, unit, date });

test("no mezcla productos distintos y sí une plurales", () => {
  for (const [a, b] of [["Queso crema", "Crema"], ["Atún en agua", "Agua"], ["Papas fritas", "Papa"], ["Pan molido", "Pan"], ["Tomate verde", "Jitomate"]]) {
    assert.notEqual(nameKey(a), nameKey(b), a);
    assert.equal(preferredName(a), a);
  }
  assert.equal(nameKey("huevos"), nameKey("Huevo"));
  assert.equal(nameKey("los limones"), nameKey("Limón"));
  assert.equal(preferredName("tomates"), "Jitomate");
});

test("reconoce ingredientes sin confundirlos", () => {
  const expected = {
    "Queso Oaxaca": "queso", "Queso crema": undefined, "Crema Lala": "crema", "Crema de cacahuate": undefined, "Leche de coco": undefined,
    "Atún en agua": "atun", "Papas fritas": undefined, "Tomate verde": "tomateverde", "Chile poblano": "poblano", Huevos: "huevo",
    "Pechuga de pollo": "pechuga", "Frijol negro": "frijol", Tortillas: "tortilla", "Tortillas de harina": undefined, Plátanos: "platano", "Pan molido": undefined,
  };
  for (const [name, id] of Object.entries(expected)) assert.equal(ingredientOf(name)?.id, id, name);
  for (const ing of Object.values(INGREDIENTS)) assert.equal(ingredientOf(ing.label)?.id, ing.id, ing.label);
});

test("todas las recetas son válidas", () => {
  assert.equal(new Set(RECIPES.map((r) => r.id)).size, RECIPES.length);
  for (const r of RECIPES) {
    for (const n of r.needs) assert.ok(INGREDIENTS[n.ing] && n.qty > 0, `${r.id} ${n.ing}`);
    assert.ok(r.steps.length >= 2 && r.slots.length, r.id);
  }
});

test("convierte unidades solo cuando se sabe", () => {
  assert.equal(convertQty("Arroz", 2, "kg", "g"), 2000);
  assert.equal(convertQty("Huevos", 1, "docena", "pzas"), 12);
  assert.equal(convertQty("Servilletas", 2, "paquetes", "kg"), null);
});

test("lo que falta descuenta lo que hay y no lo caducado", () => {
  const meals = [{ recipeId: "huevos-jamon", people: 4 }, { recipeId: "huevos-mexicana", people: 4 }];
  const miss = (items) => Object.fromEntries(missingFor(meals, stockByIngredient(items)).map((m) => [m.ing.id, m.missing]));
  assert.equal(miss([]).huevo, 16);
  assert.equal(miss([item("Huevos", 6, "pzas")]).huevo, 10);
  assert.equal(miss([item("Huevos", 6, "pzas", { expiry: addDays(todayISO(), -1) })]).huevo, 16);
  assert.equal(miss([item("Aceite", 1, "hay")]).aceite, undefined);
});

test("compra presentaciones completas o lo justo a granel", () => {
  assert.deepEqual(buyAmount(INGREDIENTS.huevo, 10), { qty: 18, unit: "pzas" });
  assert.deepEqual(buyAmount(INGREDIENTS.jitomate, 310), { qty: 350, unit: "g" });
  assert.deepEqual(buyAmount(INGREDIENTS.atun, 420), { qty: 3, unit: "latas" });
  assert.deepEqual(buyAmount(INGREDIENTS.leche, 1300), { qty: 2, unit: "l" });
});

test("el presupuesto usa precios reales antes que el estimado", () => {
  const miss = [{ ing: INGREDIENTS.leche, missing: 1500, need: 1500 }];
  const none = estimate(miss, priceBook());
  assert.deepEqual([none.total, none.known], [54, 0]);
  const pub = [{ ing: "leche", store: "walmart", price: 21, size: 1000, unit: "ml", date: todayISO(), product: "x" }];
  const mine = estimate(miss, priceBook([price("Leche", "soriana", 20, 1, "l")], pub));
  assert.deepEqual([mine.total, mine.known, mine.store], [40, 1, "soriana"]);
  assert.equal(estimate(miss, priceBook([price("Leche", "soriana", 20, 1, "l")], pub), "walmart").total, 42);
});

test("entre precio propio y de Profeco gana el más reciente", () => {
  const pub = (date) => [{ ing: "arroz", store: "walmart", price: 15, size: 900, unit: "g", date, product: "x" }];
  const own = [price("Arroz", "walmart", 30, 1, "kg", "2026-05-05")];
  assert.equal(priceBook(own, pub("2026-05-04")).byIng.arroz.walmart.price, 30);
  assert.equal(priceBook(own, pub("2026-05-05")).byIng.arroz.walmart.price, 30);
  assert.equal(priceBook(own, pub("2026-05-06")).byIng.arroz.walmart.price, 15);
});

test("compara solo productos con precio en todas las tiendas", () => {
  const rows = [{ name: "Leche", qty: 2, unit: "l" }, { name: "Jitomate", qty: 500, unit: "g" }, { name: "Arroz", qty: 1, unit: "kg" }];
  const r = compareStores(rows, priceBook([
    price("Leche", "walmart", 30, 1, "l"), price("Leche", "aurrera", 26, 1, "l"),
    price("Jitomate", "walmart", 40, 1, "kg"), price("Jitomate", "aurrera", 60, 1, "kg"),
    price("Arroz", "aurrera", 5, 1, "kg"),
  ]));
  assert.equal(r.common, 2);
  assert.deepEqual(r.ranking.map((s) => [s.id, s.total]), [["walmart", 80], ["aurrera", 82]]);
  assert.equal(r.split.total, 72);
  assert.equal(r.split.saving, 8);
  assert.equal(compareStores(rows, priceBook([price("Leche", "walmart", 30, 1, "l")])).ranking.length, 0);
});

test("usa el precio más reciente y el precio por kilo", () => {
  const rows = latestPrices([price("Arroz", "walmart", 30, 1, "kg", "2026-01-01"), price("arroz", "walmart", 35, 1, "kg", "2026-02-01")]);
  assert.deepEqual(rows.map((p) => p.price), [35]);
  assert.equal(unitPrice(price("Frijol", "soriana", 45, 900, "g")).value, 50);
});

test("arma menús completos, sin lo que se evita y baja el costo con presupuesto", () => {
  for (let i = 0; i < 25; i += 1) {
    const base = { items: [], book: priceBook(), people: 4, days: 7, slots: ["d", "c", "n"], start: "2026-12-30" };
    const free = planMenu({ ...base, budget: 0 });
    assert.equal(free.meals.length, 21);
    assert.equal(free.meals.at(-1).day, "2027-01-05");
    const tight = planMenu({ ...base, budget: 1500 });
    assert.ok(tight.total <= 1800, `total ${tight.total}`);
    const veg = planMenu({ ...base, budget: 0, vegetarian: true, avoid: "champiñones, lácteos" });
    assert.ok(veg.meals.length > 0);
    const ok = new Set(allowedRecipes({ vegetarian: true, avoid: "champiñones, lácteos" }).map((r) => r.id));
    assert.ok(veg.meals.every((m) => ok.has(m.recipeId)));
  }
  assert.ok(allowedRecipes({ avoid: "cerdo" }).every((r) => !r.needs.some((n) => n.ing === "cerdo")));
  assert.ok(allowedRecipes({ avoid: "queso" }).every((r) => !r.needs.some((n) => n.ing === "queso")));
});

test("aprovecha lo que está por caducar", () => {
  const items = [item("Lentejas", 500, "g", { expiry: addDays(todayISO(), 2) }), item("Espinaca", 200, "g", { expiry: addDays(todayISO(), 1) })];
  let hits = 0;
  for (let i = 0; i < 20; i += 1) {
    const { meals } = planMenu({ items, book: priceBook(), people: 4, days: 3, slots: ["n"], start: todayISO(), budget: 0 });
    if (meals.some((m) => ["lentejas", "espagueti-espinaca"].includes(m.recipeId))) hits += 1;
  }
  assert.ok(hits >= 18, String(hits));
});

test("cocinar descuenta el inventario", () => {
  const items = [item("Huevos", 12, "pzas"), item("Jamón", 1, "hay")];
  useIngredients(items, { recipeId: "huevos-jamon", people: 2 });
  assert.equal(items[0].qty, 8);
  assert.equal(items[1].qty, 1);
});

test("une cambios de dos teléfonos", () => {
  const base = [{ id: 1, q: 1 }, { id: 2, q: 1 }, { id: 3, q: 1 }];
  const mine = [{ id: 1, q: 5 }, { id: 3, q: 1 }];
  const theirs = [{ q: 1, id: 1 }, { id: 2, q: 1 }, { id: 3, q: 9 }, { id: 4, q: 1 }];
  assert.deepEqual(mergeById(base, mine, theirs), [{ id: 1, q: 5 }, { id: 3, q: 9 }, { id: 4, q: 1 }]);
});

test("ninguna alergia deja pasar un ingrediente que la contenga", () => {
  const contains = {
    huevo: ["huevo", "mayonesa"], lacteo: ["leche", "queso", "crema", "mantequilla", "yogurt"], gluten: ["pan", "bolillo", "espagueti", "sopa", "harina", "avena"],
    pescado: ["atun", "sardina", "pescado"], soya: ["mayonesa"], maiz: ["tortilla", "tostada", "elote"], marisco: [], nuez: [],
  };
  for (const a of ALLERGIES) {
    const { recipes, banned } = recipeFilter({ allergies: [a.id] });
    for (const ing of contains[a.id]) assert.ok(banned.has(ing), `${a.id} ${ing}`);
    assert.ok(recipes.every((r) => !r.needs.some((n) => a.ings.includes(n.ing))), a.id);
    for (const slot of ["d", "c", "n"]) assert.ok(recipes.filter((r) => r.slots.includes(slot)).length >= 3, `${a.id} ${slot}`);
    for (const word of a.words.split(",")) assert.deepEqual(recipeFilter({ avoid: word }).unknown, [], word);
  }
  assert.deepEqual(recipeFilter({ avoid: "kiwi, cebolla" }).unknown, ["kiwi"]);
});

test("respeta las proteínas elegidas", () => {
  const { recipes } = recipeFilter({ proteins: ["pollo", "leguminosas"] });
  assert.ok(recipes.length > 10);
  assert.ok(recipes.every((r) => ["pollo", "leguminosas", ""].includes(mainProtein(r))));
  assert.ok(recipes.every((r) => !r.needs.some((n) => ["huevo", "jamon", "chorizo", "molida", "atun"].includes(n.ing))));
});

test("la semana reparte las proteínas y casi no repite platillos", () => {
  for (let i = 0; i < 10; i += 1) {
    const { meals } = planMenu({ items: [], book: priceBook(), people: 4, days: 7, slots: ["d", "c", "n"], start: "2026-12-28", budget: 0 });
    const lunches = new Set(meals.filter((m) => m.slot === "c").map((m) => mainProtein(recipeById(m.recipeId))));
    assert.ok(lunches.size >= 5, [...lunches].join());
    assert.ok(new Set(meals.map((m) => m.recipeId)).size >= 19);
  }
});
