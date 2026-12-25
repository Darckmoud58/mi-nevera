/** Pantallas de Menú y Precios. La lógica está en cocina.js. */
import { escapeHtml, formatQty, isBuyFlex, needsBuy, plannedBuy, preferredName, todayISO, UNITS, formatDate, daysUntil } from "./catalogo.js";
import { isMissingTable, loadKitchen, saveKitchen } from "./cloud.js";
import { CITIES } from "./ciudades.js";
import {
  ALLERGIES,
  ALL_PROTEINS,
  BASE_PEOPLE,
  INGREDIENTS,
  MAIN_STORES,
  PROTEINS,
  SLOTS,
  STORES,
  addDays,
  buyAmount,
  compareStores,
  estimate,
  ingredientOf,
  latestPrices,
  missingFor,
  planMenu,
  priceBook,
  recipeById,
  recipeFilter,
  stockByIngredient,
  swapRecipe,
  unitPrice,
  useIngredients,
} from "./cocina.js";
import { EMPTY_KITCHEN, clone, mergeKitchen, normalizeKitchen } from "./unir.js";

const $ = (id) => document.getElementById(id);
const KEY = "mi-nevera-cocina";
const LAST_STORE = "mi-nevera-tienda";
const PUBLIC_KEY = "mi-nevera-profeco";
const WEEK = 7;
const DEFAULTS = { budget: 1500, people: BASE_PEOPLE, slots: ["d", "c", "n"], avoid: "", allergies: [], proteins: ALL_PROTEINS, city: null, store: "" };

/** items(), save(), toast(), setView(), putOnShopList(), canChange(), house() */
let ctx = null;
let kitchen = clone(EMPTY_KITCHEN);
/** Base para unir cambios hechos sin conexión. null = todo guardado. */
let pendingBase = null;
let needsSql = false;
let queue = Promise.resolve();

const money = (n) => {
  const cents = Math.round(n * 100) % 100 !== 0 ? 2 : 0;
  return new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN", minimumFractionDigits: cents, maximumFractionDigits: cents }).format(n);
};
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `k-${Date.now()}-${Math.random().toString(16).slice(2)}`);
const settings = () => ({ ...DEFAULTS, ...kitchen.settings });
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
/** Precios de Profeco para la ciudad elegida. */
let published = { city: "", rows: [], at: "" };
let publishedError = "";

function readPublished() {
  try {
    const raw = JSON.parse(localStorage.getItem(PUBLIC_KEY) || "null");
    if (raw && Array.isArray(raw.rows)) published = raw;
  } catch {
    /* ignore */
  }
}

/** Busca los precios de la ciudad. Si Profeco falla, sirve la última copia de este teléfono. */
async function loadPublished(force = false) {
  const { city } = settings();
  publishedError = "";
  if (!city) return;
  const fresh = published.city === city && published.rows.length && Date.now() - Date.parse(published.at) < 12 * 3600000;
  if (fresh && !force) return;
  try {
    const res = await fetch(`/api/precios?ciudad=${encodeURIComponent(city)}`, { signal: AbortSignal.timeout(65000) });
    const data = await res.json();
    if (!res.ok || !Array.isArray(data.precios) || !data.precios.length) throw new Error(data.error || "sin precios");
    published = { city, rows: data.precios, at: data.consultado };
    localStorage.setItem(PUBLIC_KEY, JSON.stringify(published));
  } catch {
    publishedError = published.city === city && published.rows.length ? "No pude actualizar los precios; uso los últimos que se consultaron." : "No pude consultar los precios de Profeco. Por ahora uso estimados.";
  }
}

const cityRows = () => (published.city && published.city === settings().city ? published.rows : []);
const book = () => priceBook(kitchen.prices, cityRows());
const shortDate = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("es-MX", { day: "numeric", month: "short" });
const storeName = (id) => STORES.find((s) => s.id === id)?.name || "Otra";

function readLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "{}");
    return { house: raw.house || "", base: raw.base || null, data: normalizeKitchen(raw.data) };
  } catch {
    return { house: "", base: null, data: clone(EMPTY_KITCHEN) };
  }
}

function writeLocal() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ house: ctx.house(), base: pendingBase, data: kitchen }));
  } catch {
    /* sin espacio */
  }
}

/** Al salir de la cuenta, borra de este teléfono el menú y los precios del hogar. */
export function forgetKitchen() {
  if (readLocal().house) localStorage.removeItem(KEY);
  kitchen = clone(EMPTY_KITCHEN);
  pendingBase = null;
}

export async function loadKitchenData() {
  await readKitchen();
  // Los precios llegan después, para no detener la pantalla.
  if (settings().city) loadPublished().then(render);
}

async function readKitchen() {
  const local = readLocal();
  const house = ctx.house();
  const mine = local.house === house;
  needsSql = false;
  pendingBase = null;
  if (!house) {
    kitchen = mine ? local.data : clone(EMPTY_KITCHEN);
    return;
  }
  try {
    const remote = normalizeKitchen(await loadKitchen());
    const empty = !remote.meals.length && !remote.prices.length;
    const localHas = local.data.meals.length || local.data.prices.length;
    if (ctx.canEdit() && ((mine && local.base) || (!local.house && localHas && empty))) {
      kitchen = normalizeKitchen(await saveKitchen(local.data, local.base || EMPTY_KITCHEN));
    } else {
      kitchen = remote;
    }
  } catch (error) {
    needsSql = isMissingTable(error);
    kitchen = mine ? local.data : clone(EMPTY_KITCHEN);
    pendingBase = (mine && local.base) || (needsSql ? clone(EMPTY_KITCHEN) : clone(kitchen));
  }
  writeLocal();
}

async function push() {
  if (!ctx.house() || needsSql) return;
  const sent = clone(kitchen);
  try {
    const saved = await saveKitchen(sent, pendingBase || undefined);
    kitchen = mergeKitchen(sent, kitchen, saved);
    pendingBase = null;
  } catch (error) {
    needsSql = isMissingTable(error);
    pendingBase ||= needsSql ? clone(EMPTY_KITCHEN) : before;
    if (!needsSql) ctx.toast("Sin conexión: quedó en este teléfono y se sube después");
  }
  writeLocal();
}

let before = null;
/** Cambia el menú o los precios y lo guarda. */
async function change(fn) {
  if (!ctx.canChange()) return false;
  if (!pendingBase) before = clone(kitchen);
  fn(kitchen);
  writeLocal();
  render();
  queue = queue.then(push, push);
  await queue;
  render();
  return true;
}

const active = () => kitchen.meals.filter((m) => !m.cooked && m.day >= todayISO() && recipeById(m.recipeId));

function sqlNotice() {
  return needsSql
    ? `<p class="notice">El menú y los precios se guardan solo en este teléfono. Para compartirlos con la familia falta correr <strong>instalar.sql</strong> en Supabase.</p>`
    : "";
}

function dayName(iso) {
  const n = daysUntil(iso);
  if (n === 0) return "Hoy";
  if (n === 1) return "Mañana";
  const text = new Date(`${iso}T12:00:00`).toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "short" });
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Cuestionario: una pregunta por pantalla. */
let step = 0;
const STEPS = 4;

function chipGroup(name, options, chosen) {
  return options
    .map((o) => `<label class="pick"><input type="checkbox" name="${name}" value="${o.id}" ${chosen.includes(o.id) ? "checked" : ""} /><span>${o.name}</span></label>`)
    .join("");
}

export function openWizard() {
  if (!ctx.canChange()) return;
  const s = settings();
  $("wizPeople").value = s.people;
  $("wizCity").innerHTML =
    `<option value="?" disabled ${s.city === null ? "selected" : ""}>Elige tu ciudad</option>` +
    CITIES.map((c) => `<option value="${c.id}" ${s.city === c.id ? "selected" : ""}>${c.name}</option>`).join("") +
    `<option value="" ${s.city === "" ? "selected" : ""}>Mi ciudad no aparece</option>`;
  $("wizStore").innerHTML = [{ id: "", name: "La que salga más barata" }, ...MAIN_STORES].map((x) => `<option value="${x.id}" ${s.store === x.id ? "selected" : ""}>${x.name}</option>`).join("");
  $("wizBudget").value = s.budget || "";
  $("wizSlots").innerHTML = chipGroup("slot", SLOTS, s.slots);
  $("wizAllergies").innerHTML = chipGroup("allergy", ALLERGIES, s.allergies);
  $("wizAvoid").value = s.avoid;
  $("wizProteins").innerHTML = chipGroup("protein", PROTEINS, s.proteins);
  $("wizNobody").checked = !s.allergies.length && !s.avoid;
  $("wizAll").checked = s.proteins.length === PROTEINS.length;
  showStep(0);
  $("wizard").showModal();
}

function showStep(n) {
  step = n;
  document.querySelectorAll("[data-step]").forEach((el) => {
    el.hidden = Number(el.dataset.step) !== n;
  });
  $("wizCount").textContent = `Pregunta ${n + 1} de ${STEPS}`;
  $("wizBar").style.width = `${((n + 1) / STEPS) * 100}%`;
  $("wizBack").textContent = n ? "Atrás" : "Cancelar";
  $("wizNext").textContent = n === STEPS - 1 ? "Buscar precios y armar menú" : "Siguiente";
  $("wizError").textContent = "";
  $("wizard").scrollTop = 0;
}

const checked = (name) => [...document.querySelectorAll(`#wizard input[name="${name}"]:checked`)].map((x) => x.value);

function stepProblem() {
  if (step === 0) {
    const people = Number($("wizPeople").value);
    if (!(people >= 1 && people <= 20)) return "Escribe cuántas personas comen, de 1 a 20.";
    if ($("wizCity").value === "?") return "Elige tu ciudad para buscar precios.";
  }
  if (step === 1) {
    if (!(Number($("wizBudget").value) > 0)) return "Escribe con cuánto cuentan para la semana.";
    if (!checked("slot").length) return "Elige al menos una comida del día.";
  }
  if (step === 2 && !$("wizNobody").checked && !checked("allergy").length && !$("wizAvoid").value.trim()) return "Elige una alergia o marca que nadie tiene.";
  if (step === 3 && !checked("protein").length) return "Elige al menos una proteína.";
  return "";
}

async function onWizard(event) {
  event.preventDefault();
  const problem = stepProblem();
  if (problem) {
    $("wizError").textContent = problem;
    return;
  }
  if (step < STEPS - 1) {
    showStep(step + 1);
    return;
  }
  const next = {
    people: Math.round(Number($("wizPeople").value)),
    city: $("wizCity").value,
    store: $("wizStore").value,
    budget: Number($("wizBudget").value),
    slots: checked("slot"),
    allergies: $("wizNobody").checked ? [] : checked("allergy"),
    avoid: $("wizNobody").checked ? "" : $("wizAvoid").value.trim().slice(0, 160),
    proteins: checked("protein"),
  };
  const btn = $("wizNext");
  btn.disabled = true;
  $("wizBack").disabled = true;
  btn.textContent = next.city ? "Buscando precios…" : "Armando menú…";
  try {
    await buildWeek(next);
  } finally {
    btn.disabled = false;
    $("wizBack").disabled = false;
  }
}

async function buildWeek(next) {
  const today = todayISO();
  const old = kitchen.settings;
  kitchen.settings = next;
  await loadPublished();
  const prices = book();
  kitchen.settings = old;
  const plan = planMenu({ ...next, days: WEEK, items: ctx.items(), book: prices, start: today });
  if (!plan.meals.length) {
    $("wizError").textContent = "No hay recetas que cumplan todo. Agrega proteínas o revisa lo que se evita.";
    showWizardAgain();
    return;
  }
  const now = new Date().toISOString();
  const done = await change((k) => {
    k.settings = next;
    k.meals = [
      ...k.meals.filter((m) => m.cooked && m.day >= addDays(today, -14)),
      ...plan.meals.map((m) => ({ ...m, id: uid(), cooked: false, updatedAt: now })),
    ];
  });
  if (!done) return;
  if ($("wizard").open) $("wizard").close();
  ctx.setView("menu");
  if (plan.emptySlots.length) ctx.toast(`Sin recetas de ${plan.emptySlots.map((id) => SLOTS.find((x) => x.id === id).name.toLowerCase()).join(" y ")} con esas condiciones`);
  else ctx.toast(plan.total > next.budget ? "Menú listo, pero se pasa del presupuesto" : "Menú de la semana listo");
}

function showWizardAgain() {
  $("wizNext").textContent = "Buscar precios y armar menú";
}

/** Avisos de alergias: qué se quitó, qué revisar y qué no se reconoció. */
function safetyHtml(s) {
  const list = ALLERGIES.filter((a) => s.allergies.includes(a.id));
  if (!list.length && !s.avoid) return "";
  const { unknown } = recipeFilter(s);
  const names = [...list.map((a) => a.name.toLowerCase()), ...(s.avoid ? [s.avoid] : [])];
  return `<div class="safety">
      <p><strong>Menú sin:</strong> ${escapeHtml(names.join(", "))}</p>
      ${unknown.length ? `<p class="safety-warn"><strong>No reconozco “${escapeHtml(unknown.join(", "))}”.</strong> No pude quitarlo: revisa cada receta antes de cocinar.</p>` : ""}
      ${list.map((a) => (a.note ? `<p>${escapeHtml(a.note)}</p>` : "")).join("")}
      <p>Si la alergia es seria, lee siempre las etiquetas: el menú no detecta trazas.</p>
    </div>`;
}

function sourceHint(cost) {
  const dates = cost.lines.filter((l) => l.price).map((l) => l.price.date).sort();
  if (!cost.known) return settings().city ? "Sin precios reales todavía: es un estimado general." : "Es un estimado general, no el precio de una tienda. Elige una ciudad para buscar precios.";
  const other = cost.known - cost.here;
  const range = dates[0] === dates.at(-1) ? shortDate(dates[0]) : `${shortDate(dates[0])} al ${shortDate(dates.at(-1))}`;
  return `${cost.known} de ${cost.count} ingredientes con precio real, vistos del ${range}.${other ? ` ${other} no aparecen en ${storeName(cost.store)} y usan el precio de otra tienda.` : ""} Pueden cambiar en tu sucursal.`;
}

function ingredientsHtml(cost, meals, stock) {
  const row = (l) => {
    const { qty, unit } = buyAmount(l.ing, l.missing);
    const from = l.price
      ? `${l.price.product || l.ing.label} · ${money(l.price.price)}${l.price.loose || l.ing.bulk ? (l.ing.base === "pza" ? " c/u" : " por kg") : ""} · ${l.at !== cost.store ? `${storeName(l.at)}, ` : ""}${shortDate(l.price.date)}`
      : "Precio estimado";
    return `<li><span><strong>${escapeHtml(l.ing.label)}</strong> ${formatQty(qty)} ${unit}<em>${escapeHtml(from)}</em></span><b>${l.price ? "" : "≈ "}${money(Math.round(l.cost * 10) / 10)}</b></li>`;
  };
  const all = missingFor(meals, {});
  const lacking = new Set(cost.lines.map((l) => l.ing.id));
  const home = all.filter((a) => !lacking.has(a.ing.id) && stock[a.ing.id]).map((a) => a.ing.label);
  return `<details class="week-list" ${cost.count <= 12 ? "open" : ""}>
      <summary>Ingredientes de la semana (${cost.count})</summary>
      <ul>${[...cost.lines].sort((a, b) => a.ing.label.localeCompare(b.ing.label, "es")).map(row).join("")}</ul>
      ${home.length ? `<p class="hint">Ya hay en casa: ${escapeHtml(home.join(", "))}.</p>` : ""}
      <p class="hint">Sal, pimienta y agua no están en la lista.</p>
    </details>`;
}

export function renderMenu() {
  const box = $("menuBody");
  if (!box) return;
  const s = settings();
  const meals = active();
  $("menuNotice").innerHTML = sqlNotice() + (publishedError ? `<p class="notice">${escapeHtml(publishedError)}</p>` : "");
  if (!meals.length) {
    box.innerHTML = `<div class="empty"><h3>¿Qué comemos esta semana?</h3><p>Contesta 4 preguntas: personas, presupuesto, alergias y proteínas. Busco precios y armo los 7 días.</p><button type="button" class="btn primary" data-menu="wizard">Crear menú de la semana</button></div>`;
    return;
  }
  const stock = stockByIngredient(ctx.items());
  const cost = estimate(missingFor(meals, stock), book(), s.store);
  const budget = Number(s.budget) || 0;
  const over = budget > 0 && cost.total > budget;
  const summary = `<div class="money-card ${over ? "is-over" : ""}">
      <p class="money-label">${cost.known ? `Comprando en ${storeName(cost.store)}` : "Comprar lo que falta"}</p>
      <p class="money-big">≈ ${money(cost.total)}</p>
      <p>${budget ? (over ? `Se pasa ${money(cost.total - budget)} de los ${money(budget)}. Es lo más bajo que encontré con sus gustos: prueben con más proteínas o menos comidas al día.` : `Les sobran ${money(budget - cost.total)} de ${money(budget)}.`) : ""}</p>
      ${cost.known ? `<ul class="store-rank">${[...cost.options].sort((a, b) => a.total - b.total).map((o) => `<li class="${o.store === cost.store ? "is-best" : ""}"><span>${storeName(o.store)}</span><strong>≈ ${money(o.total)}</strong></li>`).join("")}</ul>` : ""}
      <p class="hint">${cost.count ? sourceHint(cost) : "Ya tienen todo en casa."}</p>
      ${cost.count ? `<button type="button" class="btn primary" data-menu="shop">Pasar ${plural(cost.count, "ingrediente", "ingredientes")} a Compras</button>` : ""}
      <button type="button" class="btn ghost" data-menu="wizard">Cambiar respuestas o hacer otro menú</button>
    </div>`;
  const { banned } = recipeFilter(s);
  const days = [...new Set(meals.map((m) => m.day))].sort();
  box.innerHTML =
    safetyHtml(s) +
    summary +
    ingredientsHtml(cost, meals, stock) +
    days
      .map((day) => {
        const rows = meals
          .filter((m) => m.day === day)
          .sort((a, b) => SLOTS.findIndex((x) => x.id === a.slot) - SLOTS.findIndex((x) => x.id === b.slot));
        return `<section class="menu-day"><h3>${escapeHtml(dayName(day))}</h3>${rows.map((m) => mealCard(m, stock, banned)).join("")}</section>`;
      })
      .join("");
}

function mealCard(meal, stock, banned) {
  const recipe = recipeById(meal.recipeId);
  const lacks = new Set(missingFor([meal], stock).map((m) => m.ing.id));
  const amounts = recipe.needs
    .map((n) => {
      const ing = INGREDIENTS[n.ing];
      const qty = (n.qty * meal.people) / BASE_PEOPLE;
      const shown = ing.base === "pza" ? formatQty(Math.ceil(qty * 2) / 2) : formatQty(Math.max(5, Math.round(qty / 5) * 5));
      return `<li class="${lacks.has(n.ing) ? "is-missing" : ""}">${escapeHtml(ing.label)} · ${shown} ${ing.base}${lacks.has(n.ing) ? " · falta" : ""}</li>`;
    })
    .join("");
  const slot = SLOTS.find((s) => s.id === meal.slot)?.name || "";
  return `<article class="meal">
    <p class="meal-slot">${slot} · ${recipe.minutes} min · ${plural(Number(meal.people) || BASE_PEOPLE, "persona", "personas")}</p>
    <h4>${escapeHtml(recipe.name)}</h4>
    ${recipe.needs.some((n) => banned.has(n.ing)) ? `<p class="safety-warn">Lleva ${escapeHtml(recipe.needs.filter((n) => banned.has(n.ing)).map((n) => INGREDIENTS[n.ing].label.toLowerCase()).join(", "))}, que pidieron evitar. Cámbialo.</p>` : ""}
    <p class="meal-have">${lacks.size ? `Falta: ${escapeHtml([...lacks].map((id) => INGREDIENTS[id].label).join(", "))}` : "Ya tienen todo"}</p>
    <details><summary>Ver receta</summary><ul class="meal-needs">${amounts}</ul><ol>${recipe.steps.map((s) => `<li>${escapeHtml(s)}</li>`).join("")}</ol></details>
    <div class="card-actions">
      <button type="button" class="tiny buy" data-menu="cooked" data-id="${meal.id}">Ya la cociné</button>
      <button type="button" class="tiny" data-menu="swap" data-id="${meal.id}">Cambiar</button>
      <button type="button" class="tiny danger" data-menu="remove" data-id="${meal.id}">Quitar</button>
    </div>
  </article>`;
}

/** Pasa a Compras lo que falta. Tocarlo dos veces no duplica cantidades. */
async function sendToShop() {
  if (!ctx.canChange()) return;
  const missing = missingFor(active(), stockByIngredient(ctx.items()));
  let added = 0;
  for (const row of missing) {
    const { qty, unit } = buyAmount(row.ing, row.missing);
    const same = ctx.items().filter((i) => ingredientOf(i.name)?.id === row.ing.id);
    const target = same.find((i) => needsBuy(i)) || same.find((i) => !(Number(i.qty) > 0));
    if (await ctx.putOnShopList(target?.name || row.ing.label, { quiet: true, qty, unit })) added += 1;
  }
  await ctx.save();
  ctx.toast(`${plural(added, "ingrediente", "ingredientes")} en Compras`);
  ctx.setView("compras");
}

async function onMenuClick(event) {
  const btn = event.target.closest("[data-menu]");
  if (!btn) return;
  if (btn.dataset.menu === "wizard") {
    openWizard();
    return;
  }
  if (btn.dataset.menu === "shop") {
    await sendToShop();
    return;
  }
  const meal = kitchen.meals.find((m) => m.id === btn.dataset.id);
  if (!meal || !ctx.canChange()) return;
  const now = new Date().toISOString();
  if (btn.dataset.menu === "remove") {
    await change((k) => {
      k.meals = k.meals.filter((m) => m.id !== meal.id);
    });
  }
  if (btn.dataset.menu === "swap") {
    const recipe = swapRecipe(meal, active().filter((m) => m.day !== meal.day || m.slot !== meal.slot), settings());
    if (!recipe) {
      ctx.toast("No hay otra receta con esas condiciones");
      return;
    }
    await change((k) => {
      Object.assign(k.meals.find((m) => m.id === meal.id), { recipeId: recipe.id, updatedAt: now });
    });
    ctx.toast(`Ahora: ${recipe.name}`);
  }
  if (btn.dataset.menu === "cooked") {
    const used = useIngredients(ctx.items(), meal);
    await change((k) => {
      Object.assign(k.meals.find((m) => m.id === meal.id), { cooked: true, updatedAt: now });
    });
    await ctx.save();
    ctx.toast(used.length ? `Buen provecho. Se descontó: ${[...new Set(used)].join(", ")}` : "Buen provecho");
  }
}

/** Productos por comprar, con cantidad comparable. */
function shopRows() {
  return ctx
    .items()
    .filter(needsBuy)
    .map((item) => {
      const ing = ingredientOf(item.name);
      const unit = item.buyUnit || (item.unit === "hay" ? "pzas" : item.unit) || "pzas";
      if (ing && (isBuyFlex(item) || (!Number(item.buyQty) && item.unit === "hay"))) {
        const one = buyAmount(ing, ing.bulk && ing.base !== "pza" ? 1000 : 1);
        return { id: item.id, name: item.name, ...one };
      }
      return { id: item.id, name: item.name, qty: plannedBuy(item), unit };
    });
}

export function renderPrices() {
  const box = $("priceBody");
  if (!box) return;
  $("priceNotice").innerHTML = sqlNotice();
  box.innerHTML = compareHtml(shopRows()) + priceListHtml();
}

function compareHtml(rows) {
  if (!rows.length) {
    return `<div class="empty"><h3>Nada por comparar</h3><p>Pon productos en Compras y aquí verás en qué tienda conviene.</p></div>`;
  }
  const r = compareStores(rows, book());
  const pending = r.noPrice.length
    ? `<div class="need-price"><p>${plural(r.noPrice.length, "producto de la lista no tiene", "productos de la lista no tienen")} precio:</p><div class="suggest-row">${r.noPrice
        .map((l) => `<button type="button" class="chip" data-price-for="${escapeHtml(l.name)}">${escapeHtml(l.name)}</button>`)
        .join("")}</div></div>`
    : "";
  if (!r.ranking.length) {
    const why = r.stores.length < 2 ? (settings().city ? "Anota el precio del mismo producto en al menos dos tiendas." : "Elige tu ciudad al crear el menú de la semana y busco los precios.") : "Todavía no hay un producto con precio en todas las tiendas que llevas anotadas.";
    return `<div class="money-card"><p class="money-label">¿Dónde conviene?</p><p class="money-mid">Faltan precios para comparar</p><p>${why}</p></div>${pending}`;
  }
  const best = r.ranking[0];
  const tie = r.ranking[1].total - best.total < 0.5;
  const stops = Object.keys(r.split.picks);
  const old = Math.max(
    0,
    ...r.lines.flatMap((l) => Object.values(l.costs).map((c) => -(daysUntil(c.price.date) ?? 0)))
  );
  const table = r.ranking
    .map((s) => `<li class="${s.id === best.id && !tie ? "is-best" : ""}"><span>${s.name}</span><strong>${money(s.total)}</strong></li>`)
    .join("");
  const split =
    stops.length > 1 && r.split.saving >= 1
      ? `<h3>Si divides la compra</h3><p>Pagarías ${money(r.split.total)}: ahorras <strong>${money(r.split.saving)}</strong> más. Considera el traslado.</p>${stops
          .map((id) => `<p class="split-row"><strong>${storeName(id)}:</strong> ${escapeHtml(r.split.picks[id].map((l) => l.name).join(", "))}</p>`)
          .join("")}`
      : `<p>Dividir la compra no ahorra más.</p>`;
  return `<div class="money-card">
      <p class="money-label">¿Dónde conviene?</p>
      <p class="money-big">${tie ? "Sale casi igual" : best.name}</p>
      ${tie ? "" : `<p>${money(r.ranking.at(-1).total - best.total)} menos que en ${r.ranking.at(-1).name}.</p>`}
      <ul class="store-rank">${table}</ul>
      <p class="hint">Compara ${r.common} de ${plural(rows.length, "producto", "productos")} de la lista: solo los que tienen precio en todas estas tiendas.</p>
      ${split}
      <details class="compare-list"><summary>Ver qué se comparó</summary><ul>${r.lines
        .filter((l) => r.stores.every((s) => l.costs[s.id]))
        .map((l) => `<li><strong>${escapeHtml(l.name)}</strong>${r.ranking.map((s) => `<span>${s.name}: ${money(Math.round(l.costs[s.id].cost * 100) / 100)} <em>${escapeHtml(l.costs[s.id].price.product || "")} · ${shortDate(l.costs[s.id].price.date)}</em></span>`).join("")}</li>`)
        .join("")}</ul></details>
      <p class="hint">Las marcas pueden ser distintas: se toma lo más barato de cada tienda. Precios de Profeco y los que ustedes anotan.</p>
      ${old > 30 ? `<p class="hint">Hay precios de hace ${old} días. Conviene actualizarlos.</p>` : ""}
    </div>${pending}`;
}

function priceListHtml() {
  const latest = latestPrices(kitchen.prices);
  if (!latest.length) return "";
  const names = [...new Map(latest.map((p) => [preferredName(p.name), []])).keys()].sort((a, b) => a.localeCompare(b, "es"));
  return `<h2 class="price-title">Precios anotados</h2>${names
    .map((name) => {
      const rows = latest
        .filter((p) => preferredName(p.name) === name)
        .map((p) => ({ p, u: unitPrice(p) }))
        .sort((a, b) => (a.u?.value ?? 1e9) - (b.u?.value ?? 1e9));
      return `<article class="price-item"><h3>${escapeHtml(name)}</h3><ul>${rows
        .map(
          ({ p, u }) => `<li>
            <span><strong>${storeName(p.store)}</strong> ${money(p.price)} · ${formatQty(p.size)} ${escapeHtml(p.unit)}<em>${u ? `${money(u.value)} por ${u.per} · ` : ""}${formatDate(p.date)}</em></span>
            <button type="button" class="tiny danger" data-price-del="${p.id}" aria-label="Quitar precio de ${escapeHtml(name)} en ${storeName(p.store)}">Quitar</button>
          </li>`
        )
        .join("")}</ul><button type="button" class="tiny" data-price-for="${escapeHtml(name)}">Anotar otro precio</button></article>`;
    })
    .join("")}`;
}

/** Abre la hoja para anotar un precio, con la presentación más probable. */
export function openPrice(name = "") {
  if (!ctx.canChange()) return;
  $("priceForm").reset();
  $("priceName").value = name;
  let store = "walmart";
  try {
    store = localStorage.getItem(LAST_STORE) || store;
  } catch {
    /* ignore */
  }
  $("priceStore").value = store;
  $("priceDate").value = todayISO();
  $("priceDate").max = todayISO();
  suggestSize(name);
  $("priceSheet").showModal();
  (name ? $("priceValue") : $("priceName")).focus();
}

function suggestSize(name) {
  const last = latestPrices(kitchen.prices).filter((p) => preferredName(p.name) === preferredName(name)).at(-1);
  const ing = ingredientOf(name);
  let one = { qty: 1, unit: "pzas" };
  if (last) one = { qty: last.size, unit: last.unit };
  else if (ing) one = buyAmount(ing, ing.bulk && ing.base !== "pza" ? 1000 : 1);
  if (one.unit === "latas") one = { qty: ing.pack, unit: "g" };
  $("priceSize").value = one.qty;
  $("priceUnit").value = one.unit;
}

async function onPrice(event) {
  event.preventDefault();
  const name = $("priceName").value.trim();
  const price = Number(String($("priceValue").value).replace(",", "."));
  const size = Number(String($("priceSize").value).replace(",", "."));
  if (!name || !(price > 0) || !(size > 0)) {
    ctx.toast("Faltan el producto, el precio o la presentación");
    return;
  }
  const row = {
    id: uid(),
    name: preferredName(name),
    store: $("priceStore").value,
    price,
    size,
    unit: $("priceUnit").value,
    date: $("priceDate").value || todayISO(),
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(LAST_STORE, row.store);
  } catch {
    /* ignore */
  }
  $("priceSheet").close();
  await change((k) => {
    // Se guarda el historial reciente; lo más viejo se suelta para no crecer sin fin.
    k.prices = [...k.prices, row].sort((a, b) => a.date.localeCompare(b.date)).slice(-1500);
  });
  ctx.toast(`${row.name}: ${money(price)} en ${storeName(row.store)}`);
}

async function onPriceClick(event) {
  const add = event.target.closest("[data-price-for]");
  if (add) {
    openPrice(add.dataset.priceFor);
    return;
  }
  const del = event.target.closest("[data-price-del]");
  if (!del) return;
  await change((k) => {
    k.prices = k.prices.filter((p) => p.id !== del.dataset.priceDel);
  });
}

/** Busca cualquier producto en las tres tiendas. */
let found = [];
async function onSearch(event) {
  event.preventDefault();
  const term = $("searchPrice").value.trim();
  const { city } = settings();
  const box = $("searchResults");
  if (!city) {
    box.innerHTML = `<p class="notice">Primero elige tu ciudad: toca Menú y luego Crear menú de la semana.</p>`;
    return;
  }
  if (term.length < 3) return;
  const btn = $("searchPriceBtn");
  btn.disabled = true;
  box.innerHTML = `<p class="hint">Buscando ${escapeHtml(term)}…</p>`;
  try {
    const res = await fetch(`/api/precios?ciudad=${encodeURIComponent(city)}&producto=${encodeURIComponent(term.toLowerCase())}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    found = data.precios;
    box.innerHTML = found.length
      ? `<ul class="found">${found
          .map(
            (p, i) => `<li><span><strong>${escapeHtml(p.product)}</strong><em>${storeName(p.store)} · ${escapeHtml(p.branch)} · ${shortDate(p.date)}</em></span><span class="found-side"><b>${money(p.price)}</b><button type="button" class="tiny" data-found="${i}">A Compras</button></span></li>`
          )
          .join("")}</ul><p class="hint">Fuente: Profeco, Quién es Quién en los Precios.</p>`
      : `<p class="hint">Profeco no tiene “${escapeHtml(term)}” en Walmart, Aurrerá ni Soriana de tu ciudad. Prueba con una sola palabra.</p>`;
  } catch (error) {
    box.innerHTML = `<p class="notice">${escapeHtml(error.message || "No pude buscar. Intenta otra vez.")}</p>`;
  } finally {
    btn.disabled = false;
  }
}

/** Guarda el precio encontrado y pone el producto en Compras. */
async function onFound(event) {
  const btn = event.target.closest("[data-found]");
  const p = found[Number(btn?.dataset.found)];
  if (!p || !ctx.canChange()) return;
  const name = p.product.slice(0, 80);
  btn.disabled = true;
  await change((k) => {
    k.prices = [...k.prices, { id: uid(), name: preferredName(name), store: p.store, price: p.price, size: p.size, unit: p.unit, date: p.date, updatedAt: new Date().toISOString() }].slice(-1500);
  });
  await ctx.putOnShopList(name, { quiet: true, qty: 1, unit: "pzas" });
  await ctx.save();
  btn.textContent = "Listo";
  ctx.toast("En Compras, con su precio");
}

export function render() {
  renderMenu();
  renderPrices();
}

/** Lo que viene en el menú, para que Jarvis lo sepa. */
export function menuContext() {
  const s = settings();
  const next = active()
    .sort((a, b) => a.day.localeCompare(b.day) || SLOTS.findIndex((x) => x.id === a.slot) - SLOTS.findIndex((x) => x.id === b.slot))
    .slice(0, 9)
    .map((m) => `${m.day} ${SLOTS.find((x) => x.id === m.slot)?.name.toLowerCase()}: ${recipeById(m.recipeId).name}`);
  return `Comen ${s.people} personas.${next.length ? ` Presupuesto semanal: $${s.budget}. Menú: ${next.join("; ")}.` : " No hay menú de la semana."}`;
}

/** Lo que Jarvis debe respetar al sugerir comida. */
export function tastes() {
  const s = settings();
  return { allergies: s.allergies, avoid: s.avoid, proteins: s.proteins };
}

export function bindMenu(context) {
  ctx = context;
  $("priceStore").innerHTML = STORES.map((s) => `<option value="${s.id}">${s.name}</option>`).join("");
  $("priceUnit").innerHTML = UNITS.map((u) => `<option value="${u}">${u}</option>`).join("");
  readPublished();
  $("wizForm").addEventListener("submit", onWizard);
  $("wizBack").addEventListener("click", () => (step ? showStep(step - 1) : $("wizard").close()));
  $("wizNobody").addEventListener("change", () => {
    if (!$("wizNobody").checked) return;
    document.querySelectorAll('#wizard input[name="allergy"]').forEach((x) => (x.checked = false));
    $("wizAvoid").value = "";
  });
  const someone = () => {
    $("wizNobody").checked = !checked("allergy").length && !$("wizAvoid").value.trim();
  };
  $("wizAllergies").addEventListener("change", someone);
  $("wizAvoid").addEventListener("input", someone);
  $("wizAll").addEventListener("change", () => {
    document.querySelectorAll('#wizard input[name="protein"]').forEach((x) => (x.checked = $("wizAll").checked));
  });
  $("wizProteins").addEventListener("change", () => {
    $("wizAll").checked = checked("protein").length === PROTEINS.length;
  });
  $("wizMoney").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-money]");
    if (chip) $("wizBudget").value = chip.dataset.money;
  });
  $("searchPriceForm").addEventListener("submit", onSearch);
  $("searchResults").addEventListener("click", onFound);
  $("menuBody").addEventListener("click", onMenuClick);
  $("priceBody").addEventListener("click", onPriceClick);
  $("priceForm").addEventListener("submit", onPrice);
  $("priceName").addEventListener("change", () => suggestSize($("priceName").value));
  $("priceCancel").addEventListener("click", () => $("priceSheet").close());
  $("addPriceBtn").addEventListener("click", () => openPrice(""));
}
