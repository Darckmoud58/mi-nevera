import {
  canEdit,
  canInvite,
  createHousehold,
  createInvite,
  explainError,
  getHousehold,
  getMembers,
  getRole,
  getSession,
  hasCloud,
  initCloud,
  isConfigured,
  joinWithToken,
  loadHousehold,
  loadInventory,
  pendingInvite,
  usePendingInvite,
  rememberInvite,
  removeMember,
  myId,
  authStatus,
  SERVER_DOWN,
  renameHousehold,
  saveConfig,
  saveInventory,
  signInEmail,
  signInGoogle,
  signOut,
  userLabel,
} from "./cloud.js";
import {
  CATEGORIES,
  UNITS,
  nameKey,
  preferredName,
  sameProduct,
  mergeDuplicateItems,
  FILTERS,
  IDEAS,
  SUGGEST_NAMES,
  guessTracking,
  trackingOf,
  zoneOf,
  guessZone,
  spotsFor,
  zoneLabel,
  inFridge,
  qtyStep,
  roundQty,
  canonicalUnit,
  guessUnit,
  statusOf,
  guessCategory,
  needsBuy,
  needsToss,
  shopWhy,
  isBuyFlex,
  escapeHtml,
  formatQty,
  parseShopInput,
  plannedBuy,
  normalizeItem,
} from "./catalogo.js";
import { bindChat } from "./chat.js";
import { convertQty } from "./cocina.js";
import {
  bindMenu,
  forgetKitchen,
  loadKitchenData,
  openPrice,
  refreshPlanForm,
  render as renderKitchen,
} from "./menu.js";
import {
  clone,
  mergeById,
} from "./unir.js";
import { emptyState, itemCard } from "./tarjetas.js";

const STORAGE_KEY = "mi-nevera-v1";
const LOCAL_ONLY_KEY = "mi-nevera-solo-aqui";
const DOOR_KEY = "mi-nevera-door";

const state = {
  items: [],
  view: "inventario",
  filter: "todos",
  query: "",
  cloud: false,
  editingId: null,
  ideaIndex: 0,
  houseReady: false,
  /** Sin cuenta: todo queda en este teléfono. */
  localOnly: false,
  /** Inventario conocido antes de los cambios sin guardar. */
  pendingBase: null,
  glance: "casa",
};

const $ = (id) => document.getElementById(id);

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `n-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function findItemByName(name) {
  const key = nameKey(name);
  if (!key) return null;
  return state.items.find((i) => nameKey(i.name) === key) || null;
}

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.remove("show"), 2400);
}

function buzz() {
  if (navigator.vibrate) navigator.vibrate(12);
}

function readLocal() {
  try {
    const local = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    return { ...local, items: mergeDuplicateItems((Array.isArray(local.items) ? local.items : []).map(normalizeItem)) };
  } catch {
    return { items: [] };
  }
}

function persistLocal() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      items: state.items,
      house: getHousehold()?.id || "",
      base: state.pendingBase,
      updatedAt: new Date().toISOString(),
    })
  );
}

let saved = [];
let queue = Promise.resolve();

/** Un guardado a la vez, para que un toque rápido no pise al anterior. */
function persistCloud() {
  queue = queue.then(pushCloud, pushCloud);
  return queue;
}

async function pushCloud() {
  if (!state.houseReady) {
    state.cloud = false;
    updateSyncPill();
    return;
  }
  if (canEdit()) {
    const sent = clone(state.items);
    try {
      const merged = await saveInventory(sent, state.offline ? state.pendingBase : undefined);
      state.items = mergeById(sent, state.items, merged);
      saved = merged;
      state.offline = false;
      state.cloud = true;
      state.pendingBase = null;
    } catch {
      state.offline = true;
      state.cloud = false;
      toast("Sin conexión: quedó en este teléfono y se sube después");
    }
    persistLocal();
  }
  updateSyncPill();
}

async function save() {
  if (state.houseReady && !state.pendingBase) state.pendingBase = clone(saved);
  persistLocal();
  render();
  await persistCloud();
  render();
}

async function load() {
  const local = readLocal();
  state.pendingBase = null;
  state.offline = false;
  if (!state.houseReady) {
    state.items = local.house ? [] : local.items;
    return;
  }
  const mine = local.house === getHousehold().id;
  try {
    let items = await loadInventory();
    const unsent = mine && local.base;
    // Primera vez: lo anotado sin cuenta entra al hogar solo si el hogar está vacío.
    const firstTime = !local.house && local.items.length && !items.length;
    if (canEdit() && (unsent || firstTime)) items = await saveInventory(local.items, unsent ? local.base : []);
    state.items = items;
    saved = clone(items);
    state.cloud = true;
    persistLocal();
  } catch {
    state.items = mine ? local.items : [];
    state.pendingBase = (mine && local.base) || clone(state.items);
    state.offline = true;
    state.cloud = false;
  }
}

/** Al volver a la app, trae lo que cambió la familia. */
async function refreshFromFamily() {
  if (document.hidden || !state.houseReady || document.activeElement?.matches("input, select")) return;
  await queue;
  await load();
  await loadKitchenData();
  render();
}

function updateSyncPill() {
  const pill = $("syncPill");
  const house = getHousehold();
  if (state.houseReady && house) {
    pill.textContent = state.cloud ? house.name : `${house.name} · sin conexión`;
    pill.classList.toggle("cloud", state.cloud);
    return;
  }
  pill.textContent = state.localOnly ? "Solo este teléfono" : "Hogar";
  pill.classList.toggle("cloud", state.cloud);
}

function fillSelect(el, values, selected = "") {
  if (!el) return;
  el.innerHTML = values.map((v) => `<option value="${v}">${v}</option>`).join("");
  if (selected && values.includes(selected)) el.value = selected;
}

function fillLocationSelect(zone, selected = "") {
  const spots = spotsFor(zone);
  fillSelect($("itemLocation"), spots, spots.includes(selected) ? selected : spots[1] || spots[0]);
}

function syncUnitStep() {
  const unit = $("itemUnit")?.value || "pzas";
  const step = String(qtyStep(unit));
  if ($("itemCountQty")) $("itemCountQty").step = step;
  if ($("itemMin")) $("itemMin").step = step;
}

function setTracking(mode, guessed = false) {
  $("itemTracking").value = mode;
  $("modeHay").classList.toggle("is-on", mode === "hay");
  $("modeCuenta").classList.toggle("is-on", mode === "cuenta");
  $("presenceFields").hidden = mode !== "hay";
  $("countFields").hidden = mode !== "cuenta";
  $("modeHint").textContent =
    mode === "hay"
      ? "Para crema, leche o salsa: un toque si está o ya se acabó."
      : guessed
        ? "Se cuenta por piezas, como huevos o jitomates."
        : "Huevos, tortillas o frutas: cuántas hay y el mínimo para reponer.";
}

function setPresent(hasIt) {
  $("itemQty").value = hasIt ? "1" : "0";
  $("presentYes").classList.toggle("is-on", hasIt);
  $("presentNo").classList.toggle("is-on", !hasIt);
}

function currentTracking() {
  return $("itemTracking").value || "hay";
}

function setView(view) {
  if (view !== state.view) window.scrollTo(0, 0);
  state.view = view;
  document.querySelectorAll(".view").forEach((v) => v.classList.toggle("is-active", v.dataset.view === view));
  document.querySelectorAll(".dock-btn").forEach((b) => {
    const go = b.dataset.go;
    const on = go === view || (view === "hay" && go === "inventario");
    b.classList.toggle("is-active", on);
  });
  if (view === "qr") drawQr();
  if (view === "hogar") renderHogar();
  if (view === "hay") renderGlance();
  if (view === "registrar" && !state.editingId) resetForm();
  syncDeepLinkUrl(view);
}

function syncDeepLinkUrl(view) {
  const url = new URL(location.href);
  url.hash = "";
  ["donde", "zona"].forEach((k) => url.searchParams.delete(k));
  if (view === "hay") {
    url.searchParams.set("donde", state.glance === "casa" ? "casa" : state.glance);
    url.hash = glanceHash();
  } else if (view === "inventario") {
    /* inicio limpio */
  } else if (view && view !== "inventario") {
    url.hash = view;
  }
  history.replaceState(null, "", url.pathname + url.search + url.hash);
}

function glanceHash() {
  if (state.glance === "nevera") return "hay-nevera";
  if (state.glance === "alacena") return "hay-alacena";
  return "hay";
}

function readDoorFromUrl() {
  const params = new URLSearchParams(location.search);
  const q = String(params.get("donde") || params.get("zona") || "").toLowerCase();
  if (q === "nevera" || q === "alacena" || q === "casa") return q;
  const hash = location.hash.replace("#", "").toLowerCase();
  if (hash === "hay-nevera" || hash === "nevera") return "nevera";
  if (hash === "hay-alacena" || hash === "alacena") return "alacena";
  if (hash === "hay" || hash === "casa") return "casa";
  return "";
}

function rememberDoor(door) {
  if (!door) return;
  try {
    sessionStorage.setItem(DOOR_KEY, door);
  } catch {
    /* ignore */
  }
}

function takeRememberedDoor() {
  try {
    return sessionStorage.getItem(DOOR_KEY) || "";
  } catch {
    return "";
  }
}

function clearRememberedDoor() {
  try {
    sessionStorage.removeItem(DOOR_KEY);
  } catch {
    /* ignore */
  }
}

function applyDeepLink() {
  const door = readDoorFromUrl() || takeRememberedDoor();
  if (door) rememberDoor(door);
  if (door === "casa") {
    clearRememberedDoor();
    setView("inventario");
    return;
  }
  if (door === "nevera" || door === "alacena") {
    state.glance = door;
    clearRememberedDoor();
    setView("hay");
    return;
  }
  const hash = location.hash.replace("#", "");
  if (hash === "hay" || hash === "hay-nevera" || hash === "hay-alacena") {
    state.glance = hash === "hay-nevera" ? "nevera" : hash === "hay-alacena" ? "alacena" : "casa";
    if (state.glance === "casa") setView("inventario");
    else setView("hay");
    return;
  }
  setView(["inventario", "menu", "precios", "compras", "registrar", "qr", "hogar"].includes(hash) ? hash : "inventario");
}

function applyHash() {
  applyDeepLink();
}

function filteredItems() {
  const q = state.query.trim().toLowerCase();
  return state.items
    .filter((item) => {
      if (q && !`${item.name} ${item.notes || ""} ${item.category}`.toLowerCase().includes(q)) return false;
      const st = statusOf(item);
      if (state.filter === "nevera") return zoneOf(item) === "nevera";
      if (state.filter === "alacena") return zoneOf(item) === "alacena";
      if (state.filter === "hay") return inFridge(item) && st !== "expired";
      if (state.filter === "bajo") return needsBuy(item);
      if (state.filter === "caduca") return st === "soon" || st === "expired";
      if (state.filter === "tirar") return needsToss(item);
      return true;
    })
    .sort((a, b) => {
      const rank = { expired: 0, soon: 1, low: 2, ok: 3 };
      return rank[statusOf(a)] - rank[statusOf(b)] || a.name.localeCompare(b.name, "es");
    });
}

function renderFilters() {
  $("filterChips").innerHTML = FILTERS.map(
    (f) => `<button class="chip ${state.filter === f.id ? "is-on" : ""}" data-filter="${f.id}">${f.label}</button>`
  ).join("");
}

function renderSummary() {
  $("statTotal").textContent = state.items.filter((i) => inFridge(i) && zoneOf(i) === "nevera" && statusOf(i) !== "expired").length;
  if ($("statPantry")) {
    $("statPantry").textContent = state.items.filter((i) => inFridge(i) && zoneOf(i) === "alacena" && statusOf(i) !== "expired").length;
  }
  $("statLow").textContent = state.items.filter(needsBuy).length;
  const shopCount = state.items.filter(needsBuy).length;
  const badge = $("shopBadge");
  badge.hidden = shopCount === 0;
  badge.textContent = shopCount;
  renderHello();
}

function renderHello() {
  const el = $("helloLine");
  if (!el) return;
  const fridge = Number($("statTotal").textContent);
  const pantry = Number($("statPantry")?.textContent || 0);
  const low = Number($("statLow").textContent);
  if (!fridge && !pantry) el.textContent = "Hoy partimos de cero. Nevera y alacena, a llenar.";
  else if (low) el.textContent = "Hay de qué en casa, y unas cositas para el súper.";
  else el.textContent = "Hoy la casa está surtida.";
}

function renderIdea() {
  const care = state.items.find(needsToss);
  const pool = care
    ? [
        { kicker: "Un toque de orden", text: `La ${care.name} ya no conviene. Tírala desde Inventario y déjala en compras.` },
        ...IDEAS,
      ]
    : IDEAS;
  const idea = pool[Math.abs(state.ideaIndex) % pool.length];
  $("ideaKicker").textContent = idea.kicker;
  $("ideaText").textContent = idea.text;
}

function renderInventory() {
  const items = filteredItems();
  $("inventoryList").innerHTML = items.length
    ? items.map((item) => itemCard(item, "inventory")).join("")
    : emptyState(
        state.items.length ? "Nada coincide" : "Casa vacía",
        state.items.length
          ? "Prueba Nevera, Alacena u otra búsqueda."
          : "Pulsa Registrar. Lo fresco a nevera, arroz y aceite a alacena."
      );
}

function renderShop() {
  const items = state.items.filter(needsBuy).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const onList = new Set(items.map((i) => nameKey(i.name)));
  const ideas = SUGGEST_NAMES.filter((n) => !onList.has(nameKey(n))).slice(0, 5);
  $("shopSuggest").innerHTML = ideas.length
    ? `<p>Súmale un toque</p><div class="suggest-row">${ideas
        .map((n) => `<button type="button" class="chip" data-suggest="${escapeHtml(n)}">${escapeHtml(n)}</button>`)
        .join("")}</div>`
    : "";
  $("shopList").innerHTML = items.length
    ? items
        .map((item) => {
          const unit = item.buyUnit || item.unit || "pzas";
          const flex = isBuyFlex(item);
          const shown = flex ? "" : escapeHtml(formatQty(Math.max(qtyStep(unit), plannedBuy(item) || 1)));
          return `<article class="shop-row" data-id="${item.id}">
            <button type="button" class="check" data-act="bought" data-id="${item.id}" aria-label="Ya lo compré" title="Ya lo compré"></button>
            <div class="shop-main">
              <h3>${escapeHtml(item.name)}</h3>
              <p>${escapeHtml(shopWhy(item))}</p>
              <div class="shop-qty-row">
                <span class="shop-qty-label">Cantidad</span>
                <div class="qty shop-qty">
                  <button type="button" data-act="buy-minus" data-id="${item.id}" aria-label="Menos a comprar">−</button>
                  <input class="qty-input" type="number" min="0" step="${qtyStep(unit)}" inputmode="decimal" data-qty="buy" data-id="${item.id}" value="${shown}" placeholder="1" aria-label="Cantidad a comprar" />
                  <button type="button" data-act="buy-plus" data-id="${item.id}" aria-label="Más a comprar">+</button>
                </div>
                <select class="buy-unit" data-buy-unit data-id="${item.id}" aria-label="Unidad">
                  ${UNITS.map((u) => `<option value="${u}" ${u === unit ? "selected" : ""}>${u}</option>`).join("")}
                </select>
              </div>
            </div>
            <div class="shop-side">
              <button type="button" class="tiny buy" data-act="bought" data-id="${item.id}">Ya lo compré</button>
              <button type="button" class="tiny" data-act="price" data-id="${item.id}">Anotar precio</button>
              ${needsToss(item) ? `<button type="button" class="tiny danger" data-act="toss" data-id="${item.id}">Ya la tiré</button>` : `<button type="button" class="tiny" data-act="unlist" data-id="${item.id}">Quitar</button>`}
            </div>
          </article>`;
        })
        .join("")
    : emptyState("Lista en blanco", "Escribe arriba o toca una idea. Si no sabes cuánto, déjalo en blanco y lo decides al comprar.");
}

function renderGlance() {
  const title = $("glanceTitle");
  const hint = $("glanceHint");
  const chips = $("glanceChips");
  const body = $("glanceBody");
  const actions = $("glanceActions");
  if (!title || !body) return;
  const labels = { casa: "Casa", nevera: "Nevera", alacena: "Alacena" };
  const place = state.glance === "casa" ? "casa" : state.glance;
  title.textContent = place === "casa" ? "Inventario de casa" : `Inventario · ${labels[place]}`;
  hint.textContent =
    place === "alacena"
      ? "Escaneaste la alacena. Marca lo que se acabó o anota lo que falta."
      : place === "nevera"
        ? "Escaneaste la nevera. Marca lo que se acabó o anota lo que falta."
        : "Vista de puerta: nevera y alacena.";
  chips.innerHTML = ["nevera", "alacena"]
    .map(
      (id) =>
        `<button type="button" class="chip ${state.glance === id ? "is-on" : ""}" data-glance="${id}">${labels[id]}</button>`
    )
    .join("");
  if (actions) {
    const zone = place === "casa" ? "nevera" : place;
    actions.innerHTML = `
      <button type="button" class="btn primary" data-glance-reg="${zone}">Registrar aquí</button>
      <button type="button" class="btn ghost" data-glance-shop="${zone}">Anotar falta</button>
      <button type="button" class="btn ghost" data-go-inv>Ver inventario completo</button>`;
  }
  const stock = state.items
    .filter((i) => inFridge(i) && statusOf(i) !== "expired")
    .filter((i) => (place === "casa" ? true : zoneOf(i) === place))
    .sort((a, b) => a.name.localeCompare(b.name, "es"));
  if (!stock.length) {
    body.innerHTML = `${emptyState(
      place === "casa" ? "Nada anotado" : `Nada en ${labels[place].toLowerCase()}`,
      "Pulsa Registrar aquí o Anotar falta si ya se te acabó algo."
    )}`;
    return;
  }
  const groups =
    place === "casa"
      ? [
          { id: "nevera", title: "Nevera" },
          { id: "alacena", title: "Alacena" },
        ]
      : [{ id: place, title: labels[place] }];
  body.innerHTML = groups
    .map((group) => {
      const rows = stock.filter((i) => zoneOf(i) === group.id);
      if (!rows.length) {
        return `<section class="glance-block"><h3>${group.title}</h3><p class="muted">Nada anotado.</p></section>`;
      }
      return `<section class="glance-block"><h3>${group.title}</h3><ul class="glance-list">${rows
        .map((item) => {
          const amount =
            trackingOf(item) === "hay" ? "Hay" : `${formatQty(item.qty)} ${item.unit === "hay" ? "" : item.unit || "pzas"}`.trim();
          return `<li class="glance-item">
            <div>
              <strong>${escapeHtml(item.name)}</strong>
              <span class="glance-amt">${escapeHtml(amount)}</span>
              <em>${escapeHtml(item.location || "")}</em>
            </div>
            <div class="glance-item-acts">
              <button type="button" class="tiny danger" data-act="gone" data-id="${item.id}">Ya se terminó</button>
              <button type="button" class="tiny" data-act="need" data-id="${item.id}">Falta</button>
            </div>
          </li>`;
        })
        .join("")}</ul></section>`;
    })
    .join("");
  const low = state.items.filter((i) => (place === "casa" ? true : zoneOf(i) === place)).filter(needsBuy).length;
  if (low) {
    body.innerHTML += `<p class="glance-low">${low} en lista de compras · <button type="button" class="linkish" data-go-shop>Ir a Compras</button></p>`;
  }
}

function render() {
  renderFilters();
  renderSummary();
  renderIdea();
  renderInventory();
  renderShop();
  if (state.view === "hogar") renderHogar();
  if (state.view === "hay") renderGlance();
  renderKitchen();
  updateSyncPill();
  document.body.classList.toggle("readonly", state.houseReady && !canEdit());
}

function roleLabel(value) {
  if (value === "owner") return "Dueño";
  if (value === "guest") return "Visita";
  return "Familia";
}

function renderHogar() {
  const box = $("hogarBody");
  if (!box) return;
  if (!hasCloud() && !isConfigured()) {
    box.innerHTML = `<form class="form hogar-form" id="setupForm">
      <p>Crea un proyecto Free en <a href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">supabase.com</a>, corre el SQL de la carpeta supabase y pega aquí las dos claves públicas.</p>
      <label>URL del proyecto
        <input id="setupUrl" required placeholder="https://xxxx.supabase.co" />
      </label>
      <label>anon public
        <input id="setupKey" required placeholder="eyJ..." />
      </label>
      <button type="submit" class="btn primary">Guardar y entrar</button>
      <p class="hint">No pongas la service_role. Esa no se comparte.</p>
    </form>`;
    $("setupForm").addEventListener("submit", onSetup);
    return;
  }
  if (!getSession()) {
    box.innerHTML = `<div class="empty"><h3>Solo en este teléfono</h3><p>Entra con tu correo o Google para compartir la nevera, el menú y los precios con la familia.</p><button type="button" class="btn primary" id="enterBtn">Entrar</button></div>`;
    $("enterBtn").addEventListener("click", () => {
      setLocalOnly(false);
      bootCloud();
    });
    return;
  }
  const house = getHousehold();
  if (!house) {
    box.innerHTML = `<div class="empty"><h3>Aún no hay hogar</h3><p>Créalo arriba o abre el enlace de invitación.</p></div>`;
    return;
  }
  const people = getMembers()
    .map(
      (m) =>
        `<li><strong>${escapeHtml(m.display_name || "Familiar")}</strong> · ${roleLabel(m.role)}${
          getRole() === "owner" && m.user_id !== myId()
            ? ` <button type="button" class="tiny danger" data-remove-member="${escapeHtml(m.user_id)}" data-name="${escapeHtml(m.display_name || "esta persona")}">Quitar</button>`
            : ""
        }</li>`
    )
    .join("");
  const ownerBits =
    getRole() === "owner"
      ? `<form id="renameForm" class="hogar-rename">
          <label>Nombre
            <input id="renameName" maxlength="60" value="${escapeHtml(house.name)}" />
          </label>
          <button type="submit" class="btn ghost">Guardar nombre</button>
        </form>`
      : "";
  const inviteBits = canInvite()
    ? `<div class="form-actions">
        <button type="button" class="btn primary" id="inviteAdult">Invitar a la familia</button>
        <button type="button" class="btn ghost" id="inviteGuest">Invitar visita (solo mira)</button>
      </div>
      <p class="hint" id="inviteHint">El enlace dura 7 días. Mándalo por WhatsApp.</p>`
    : `<p class="hint">Puedes ver la nevera. Quien te invitó puede darte permiso para editar.</p>`;
  box.innerHTML = `${ownerBits}
    <h3 class="hogar-title">Quién está</h3>
    <ul class="hogar-list">${people}</ul>
    ${inviteBits}
    <p class="hint">Sesión: ${escapeHtml(userLabel() || "cuenta")}</p>
    <button type="button" class="btn ghost" id="signOutBtn">Cerrar sesión</button>`;
  $("renameForm")?.addEventListener("submit", onRenameHouse);
  $("inviteAdult")?.addEventListener("click", () => onInvite("adult"));
  $("inviteGuest")?.addEventListener("click", () => onInvite("guest"));
  $("signOutBtn")?.addEventListener("click", onSignOut);
  box.querySelector(".hogar-list")?.addEventListener("click", onRemoveMember);
}

async function onSetup(event) {
  event.preventDefault();
  try {
    await saveConfig({ url: $("setupUrl").value, anonKey: $("setupKey").value });
    toast("Claves guardadas");
    await bootCloud();
  } catch (error) {
    toast(explainError(error));
  }
}

async function onRenameHouse(event) {
  event.preventDefault();
  try {
    await renameHousehold($("renameName").value);
    toast("Nombre actualizado");
    renderHogar();
    updateSyncPill();
  } catch (error) {
    toast(explainError(error));
  }
}

async function onInvite(inviteRole) {
  const hint = $("inviteHint");
  try {
    if (hint) hint.textContent = "Generando enlace…";
    const url = await createInvite(inviteRole);
    try {
      await navigator.clipboard.writeText(url);
      if (hint) hint.textContent = "Enlace copiado. Pégalo en WhatsApp.";
      toast("Invitación copiada");
    } catch {
      if (hint) hint.textContent = url;
      toast("Copia el enlace que aparece abajo");
    }
  } catch (error) {
    const msg = explainError(error);
    if (hint) hint.textContent = msg;
    toast(msg);
  }
}

async function onSignOut() {
  if (state.pendingBase && !confirm("Hay cambios sin subir en este teléfono. Si sales, se pierden. ¿Salir?")) return;
  await signOut();
  // En un teléfono prestado no deben quedar los datos de la casa.
  forgetHouse();
  render();
  await bootCloud();
}

async function onRemoveMember(event) {
  const btn = event.target.closest("[data-remove-member]");
  if (!btn || !confirm(`¿Quitar a ${btn.dataset.name} del hogar? Ya no podrá ver ni editar.`)) return;
  try {
    await removeMember(btn.dataset.removeMember);
    toast("Ya no tiene acceso");
    renderHogar();
  } catch (error) {
    toast(explainError(error));
  }
}

function showGate(id, on) {
  const el = $(id);
  if (el) {
    el.hidden = !on;
    el.classList.toggle("is-open", on);
  }
  const blocked = Boolean($("authGate")?.classList.contains("is-open") || $("houseGate")?.classList.contains("is-open"));
  document.body.classList.toggle("gated", blocked);
}

const arrival = new URL(location.href);
const arrivalHash = new URLSearchParams(arrival.hash.slice(1));

/** Se abrió desde el enlace del correo, Google o una invitación. */
function hasAuthReturn() {
  return Boolean(pendingInvite() || arrivalHash.get("access_token") || arrival.searchParams.get("code") || arrivalError());
}

/** Google y el correo devuelven el motivo en la dirección; antes se perdía sin avisar. */
function arrivalError() {
  const get = (k) => arrivalHash.get(k) || arrival.searchParams.get(k) || "";
  return [get("error_description") || get("error"), get("error_code") || get("error")].filter(Boolean).join(" ").trim();
}

/** Datos de una cuenta que ya no está en este teléfono. */
function forgetHouse() {
  if (readLocal().house) localStorage.removeItem(STORAGE_KEY);
  forgetKitchen();
  state.items = [];
  state.houseReady = false;
  state.cloud = false;
  state.pendingBase = null;
}

/** Revisa el servidor antes de que alguien toque un botón que no va a funcionar. */
async function checkServer() {
  const hint = $("authHint");
  const status = await authStatus();
  $("googleBtn").hidden = status.up && !status.google;
  if (!status.up) hint.textContent = SERVER_DOWN;
  else if (hint.textContent === SERVER_DOWN) hint.textContent = "";
}

function setLocalOnly(on) {
  state.localOnly = on;
  try {
    if (on) localStorage.setItem(LOCAL_ONLY_KEY, "1");
    else localStorage.removeItem(LOCAL_ONLY_KEY);
  } catch {
    /* ignore */
  }
}

/** Usa la app sin cuenta. Todo queda en este teléfono. */
async function startLocal() {
  setLocalOnly(true);
  state.houseReady = false;
  showGate("authGate", false);
  await load();
  await loadKitchenData();
  refreshPlanForm();
  render();
  applyDeepLink();
}

async function bootCloud() {
  if (state.localOnly && !hasAuthReturn()) {
    await startLocal();
    return;
  }
  try {
    const { configured, session, offline } = await initCloud();
    if (!configured) {
      await startLocal();
      return;
    }

    if (!session && !offline) {
      rememberDoor(readDoorFromUrl() || takeRememberedDoor());
      showGate("houseGate", false);
      showGate("authGate", true);
      const problem = arrivalError();
      if (problem) $("authHint").textContent = explainError(problem);
      else if (pendingInvite()) $("authHint").textContent = "Entra con tu cuenta para unirte al hogar que te invitó.";
      renderHogar();
      checkServer();
      return;
    }

    const problem = await usePendingInvite();
    const house = await loadHousehold();
    if (problem) toast(problem);
    if (!house) {
      if (offline) throw new Error(SERVER_DOWN);
      forgetHouse();
      showGate("authGate", false);
      showGate("houseGate", true);
      renderHogar();
      return;
    }
    state.houseReady = true;
    setLocalOnly(false);
    await load();
    await loadKitchenData();
    showGate("authGate", false);
    showGate("houseGate", false);
    refreshPlanForm();
    render();
    applyDeepLink();
    if (getRole() === "guest") toast("Entraste como visita: puedes ver, no editar");
  } catch (error) {
    showGate("houseGate", false);
    showGate("authGate", true);
    $("authHint").textContent = explainError(error);
  }
}

function findItem(id) {
  return state.items.find((i) => i.id === id);
}

function resetForm() {
  state.editingId = null;
  $("itemForm").reset();
  $("itemId").value = "";
  $("itemCountQty").value = "1";
  $("itemMin").value = "1";
  setTracking("hay");
  setPresent(true);
  $("formTitle").textContent = "Registrar producto";
  $("saveBtn").textContent = "Guardar";
  $("cancelEditBtn").hidden = true;
  $("itemZone").value = "nevera";
  fillLocationSelect("nevera");
  syncUnitStep();
}

function fillForm(item) {
  state.editingId = item.id;
  $("itemId").value = item.id;
  $("itemName").value = item.name;
  $("itemCategory").value = item.category;
  $("itemZone").value = zoneOf(item);
  fillLocationSelect(zoneOf(item), item.location);
  $("itemUnit").value = item.unit && UNITS.includes(item.unit) ? item.unit : "pzas";
  $("itemMin").value = item.minQty ?? 1;
  $("itemCountQty").value = trackingOf(item) === "cuenta" ? item.qty : 1;
  $("itemExpiry").value = item.expiry || "";
  $("itemNotes").value = item.notes || "";
  setTracking(trackingOf(item));
  setPresent(inFridge(item));
  syncUnitStep();
  $("formTitle").textContent = "Editar producto";
  $("saveBtn").textContent = "Actualizar";
  $("cancelEditBtn").hidden = false;
  setView("registrar");
}

async function onListClick(event) {
  const btn = event.target.closest("[data-act]");
  if (!btn) return;
  const item = findItem(btn.dataset.id);
  if (!item) return;
  if (state.houseReady && !canEdit() && btn.dataset.act !== "edit") {
    toast("En este hogar solo puedes consultar");
    return;
  }
  if (btn.dataset.act === "price") {
    openPrice(item.name);
    return;
  }
  buzz();
  if (["toggle", "plus", "minus", "toss", "unlist"].includes(btn.dataset.act)) item.updatedAt = new Date().toISOString();
  if (btn.dataset.act === "toggle") {
    item.qty = inFridge(item) ? 0 : 1;
    toast(inFridge(item) ? `${item.name}: hay` : `${item.name}: se acabó, a compras`);
  }
  if (btn.dataset.act === "plus") item.qty = roundQty(Number(item.qty) + qtyStep(item.unit), item.unit);
  if (btn.dataset.act === "minus") item.qty = roundQty(Number(item.qty) - qtyStep(item.unit), item.unit);
  if (btn.dataset.act === "toss") {
    item.qty = 0;
    toast(`${item.name} tirada. Quedó en la lista de compras`);
  }
  if (btn.dataset.act === "delete") {
    if (!confirm(`¿Quitar ${item.name} del inventario?`)) return;
    state.items = state.items.filter((i) => i.id !== item.id);
    toast("Producto quitado");
  }
  if (btn.dataset.act === "unlist") {
    if (item.source === "shop" && Number(item.qty) === 0) {
      state.items = state.items.filter((i) => i.id !== item.id);
    } else {
      item.wanted = false;
    }
    toast(`${item.name} salió de la lista`);
  }
  if (btn.dataset.act === "edit") {
    fillForm(item);
    return;
  }
  if (btn.dataset.act === "buy-plus") {
    const unit = item.buyUnit || item.unit || "pzas";
    const base = Number(item.buyQty) > 0 ? Number(item.buyQty) : 0;
    item.buyQty = roundQty(base + qtyStep(unit), unit) || qtyStep(unit);
    item.buyFlex = false;
    item.updatedAt = new Date().toISOString();
  }
  if (btn.dataset.act === "buy-minus") {
    const unit = item.buyUnit || item.unit || "pzas";
    item.buyQty = roundQty(Math.max(0, Number(item.buyQty || 0) - qtyStep(unit)), unit);
    item.buyFlex = !(item.buyQty > 0);
    item.updatedAt = new Date().toISOString();
  }
  if (btn.dataset.act === "bought") {
    const row = btn.closest(".shop-row");
    const qtyInput = row?.querySelector('input[data-qty="buy"]');
    const unitSel = row?.querySelector("[data-buy-unit]");
    if (unitSel?.value) item.buyUnit = unitSel.value;
    if (qtyInput) {
      const typed = Number(String(qtyInput.value || "").replace(",", "."));
      if (Number.isFinite(typed) && typed > 0) {
        item.buyQty = typed;
        item.buyFlex = false;
      }
    }
    if (!markBought(item)) return;
  }
  await save();
}

function qtyMin(input) {
  return 0;
}

function unitOfInput(input) {
  const item = findItem(input.dataset.id);
  if (!item) return "pzas";
  return input.dataset.qty === "buy" ? item.buyUnit || item.unit || "pzas" : item.unit || "pzas";
}

function readQtyInput(input) {
  const raw = Number(String(input.value || "").replace(",", "."));
  const min = qtyMin(input);
  if (!Number.isFinite(raw) || raw < min) return min;
  return roundQty(raw, unitOfInput(input));
}

function applyQtyInput(input, { commit = false } = {}) {
  const item = findItem(input.dataset.id);
  if (!item) return false;
  if (state.houseReady && !canEdit()) {
    toast("En este hogar solo puedes consultar");
    input.value = input.dataset.qty === "buy" ? (isBuyFlex(item) ? "" : plannedBuy(item)) : item.qty;
    return false;
  }
  const empty = String(input.value).trim() === "";
  if (input.dataset.qty === "buy" && empty) {
    if (!commit) return false;
    item.buyQty = 0;
    item.buyFlex = true;
    const why = input.closest(".shop-row")?.querySelector("p");
    if (why) why.textContent = shopWhy(item);
    return true;
  }
  if (empty && !commit) return false;
  const n = readQtyInput(input);
  if (commit) input.value = String(n);
  item.updatedAt = new Date().toISOString();
  if (input.dataset.qty === "buy") {
    item.buyQty = n;
    item.buyFlex = !(n > 0);
    const why = input.closest(".shop-row")?.querySelector("p");
    if (why) why.textContent = shopWhy(item);
  } else {
    item.qty = Math.max(0, n);
  }
  return true;
}

async function onQtyTyped(event) {
  const input = event.target.closest("input[data-qty]");
  if (!input) return;
  if (event.type === "keydown") {
    if (event.key !== "Enter") return;
    event.preventDefault();
    input.blur();
    return;
  }
  if (event.type === "input") {
    applyQtyInput(input);
    return;
  }
  applyQtyInput(input, { commit: true });
  await save();
}

function markBought(item) {
  const unit = item.buyUnit || (UNITS.includes(item.unit) ? item.unit : guessUnit(item.name));
  const expired = needsToss(item);
  item.zone = item.zone || guessZone(item.name, item.category);
  const spots = spotsFor(item.zone);
  if (!spots.includes(item.location)) item.location = spots[1] || spots[0];
  item.category = item.category || guessCategory(item.name);
  item.updatedAt = new Date().toISOString();
  item.wanted = false;
  item.buyFlex = false;

  if (trackingOf(item) === "hay") {
    item.qty = 1;
    item.unit = "hay";
    item.expiry = "";
    item.buyQty = 0;
    toast(`${item.name}: ya hay en ${zoneLabel(item.zone).toLowerCase()}`);
    return true;
  }

  let n = Number(item.buyQty);
  if (!(n > 0)) n = plannedBuy(item);
  if (!(n > 0)) n = qtyStep(unit) || 1;
  // Lo que quedaba se suma a lo comprado; lo caducado no.
  const left = expired || !(Number(item.qty) > 0) ? 0 : convertQty(item.name, item.qty, item.unit, unit);
  if (!left) item.expiry = "";
  item.tracking = "cuenta";
  item.minQty = Number(item.minQty || 0);
  if (item.unit !== unit) item.minQty = Math.min(convertQty(item.name, item.minQty, item.unit, unit) ?? n, n);
  item.unit = unit;
  item.qty = Math.round((n + (left || 0)) * 100) / 100;
  item.buyQty = 0;
  // Si trajeron menos del mínimo, no debe quedarse en compras.
  if (item.qty < item.minQty) item.minQty = item.qty;
  toast(`${item.name}: ${formatQty(n)} ${unit} en ${zoneLabel(item.zone).toLowerCase()}`);
  return true;
}

async function putOnShopList(name, { quiet = false, qty, unit, zone, flex = false } = {}) {
  if (state.houseReady && !canEdit()) {
    if (!quiet) toast("En este hogar solo puedes consultar");
    return false;
  }
  const parsed = parseShopInput(name);
  const label = parsed.name;
  if (!label) return false;
  const buyFlex = flex || !(qty || parsed.qty);
  const buyQty = buyFlex ? 0 : Number(qty || parsed.qty);
  const buyUnit = canonicalUnit(unit || parsed.unit) || guessUnit(label);
  const dest = zone || guessZone(label);
  const existing = findItemByName(label);
  if (existing) {
    existing.wanted = true;
    existing.buyQty = buyQty;
    existing.buyUnit = buyUnit;
    existing.buyFlex = buyFlex;
    existing.zone = existing.zone || dest;
    existing.name = preferredName(label) || existing.name;
    existing.updatedAt = new Date().toISOString();
    return true;
  }
  const category = guessCategory(label);
  const tracking = guessTracking(label, category, buyUnit);
  state.items.unshift({
    id: uid(),
    name: preferredName(label) || label,
    category,
    zone: dest,
    location: spotsFor(dest)[1] || spotsFor(dest)[0],
    tracking,
    qty: 0,
    unit: tracking === "hay" ? "hay" : buyUnit,
    minQty: 1,
    expiry: "",
    notes: "",
    wanted: true,
    buyQty,
    buyUnit,
    buyFlex,
    source: "shop",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  if (!quiet) {
    toast(buyFlex ? `${label}: a la lista, cantidad al comprar` : `${label}: traer ${formatQty(buyQty)} ${buyUnit}`);
  }
  return true;
}

function guessShopFields(name) {
  if ($("shopAddUnit")) $("shopAddUnit").value = guessUnit(name);
  if ($("shopAddZone")) $("shopAddZone").value = guessZone(name);
}

async function addToShop(event) {
  event.preventDefault();
  const raw = $("shopAddName").value.trim();
  if (!raw) return;
  const parsed = parseShopInput(raw);
  if (!parsed.name) return;
  const qtyField = Number(String($("shopAddQty")?.value || "").replace(",", "."));
  const qty = parsed.qty || (qtyField > 0 ? qtyField : null);
  const unit = parsed.unit || $("shopAddUnit")?.value || guessUnit(parsed.name);
  const zone = $("shopAddZone")?.value || guessZone(parsed.name);
  // Se limpia antes de guardar: con red lenta, borraba lo que ya se estaba escribiendo.
  $("shopAddName").value = "";
  if ($("shopAddQty")) {
    $("shopAddQty").value = "";
    $("shopAddQty").classList.remove("is-asking");
  }
  $("shopAddName").focus();
  const existing = findItemByName(parsed.name);
  if (existing && needsBuy(existing) && Number(existing.buyQty || 0) === Number(qty || 0) && Boolean(existing.buyFlex) === !qty) {
    toast(`${existing.name} ya está en la lista`);
  } else {
    await putOnShopList(parsed.name, { qty, unit, zone, flex: !qty });
    await save();
  }
}

async function onSubmit(event) {
  event.preventDefault();
  if (state.houseReady && !canEdit()) {
    toast("En este hogar solo puedes consultar");
    return;
  }
  const tracking = currentTracking();
  const payload = {
    id: $("itemId").value || uid(),
    name: $("itemName").value.trim(),
    category: $("itemCategory").value,
    zone: $("itemZone")?.value || guessZone($("itemName").value, $("itemCategory").value),
    location: $("itemLocation").value,
    tracking,
    qty: tracking === "hay" ? Number($("itemQty").value) : Number($("itemCountQty").value || 0),
    unit: tracking === "hay" ? "hay" : $("itemUnit").value,
    minQty: tracking === "hay" ? 1 : Number($("itemMin").value || 0),
    expiry: $("itemExpiry").value || "",
    notes: $("itemNotes").value.trim(),
    updatedAt: new Date().toISOString(),
  };
  if (!payload.name) return;
  payload.name = preferredName(payload.name) || payload.name;
  const idx = state.items.findIndex((i) => i.id === payload.id);
  if (idx >= 0) {
    const twin = state.items.find((i, n) => n !== idx && sameProduct(i.name, payload.name));
    if (twin) {
      state.items = state.items.filter((i) => i.id !== twin.id);
      state.items[state.items.findIndex((i) => i.id === payload.id)] = {
        ...state.items.find((i) => i.id === payload.id),
        ...payload,
        qty:
          trackingOf({ ...payload }) === "cuenta"
            ? Number(payload.qty || 0) + Number(twin.qty || 0)
            : Number(payload.qty) > 0 || Number(twin.qty) > 0
              ? Math.max(Number(payload.qty || 0), Number(twin.qty || 0), 1)
              : 0,
        wanted: Boolean(payload.wanted || twin.wanted),
      };
      save();
      toast(`Actualizado y unido con el duplicado`);
    } else {
      state.items[idx] = { ...state.items[idx], ...payload };
      save();
      toast("Producto actualizado");
    }
  } else {
    const twin = findItemByName(payload.name);
    if (twin) {
      Object.assign(twin, {
        ...payload,
        id: twin.id,
        createdAt: twin.createdAt,
        name: preferredName(payload.name) || twin.name,
        qty:
          trackingOf(payload) === "cuenta" || trackingOf(twin) === "cuenta"
            ? Number(twin.qty || 0) + Number(payload.qty || 0)
            : Number(payload.qty) > 0 || Number(twin.qty) > 0
              ? 1
              : 0,
        wanted: Boolean(twin.wanted || payload.wanted),
      });
      save();
      toast(`Se unió con ${twin.name}`);
    } else {
      state.items.unshift({ ...payload, createdAt: payload.updatedAt });
      save();
      toast("Producto registrado");
    }
  }
  resetForm();
  setView("inventario");
}

function publicUrl() {
  const url = new URL(window.location.href);
  url.hash = "";
  url.search = "";
  url.pathname = url.pathname.replace(/index\.html$/, "");
  return url.toString();
}

function glanceUrl(kind = "casa") {
  const url = new URL(publicUrl());
  url.search = "";
  url.hash = "";
  url.searchParams.set("donde", kind);
  url.hash = kind === "nevera" ? "hay-nevera" : kind === "alacena" ? "hay-alacena" : "casa";
  return url.toString();
}

function qrSrc(url) {
  return "https://api.qrserver.com/v1/create-qr-code/?size=280x280&margin=8&ecc=M&data=" + encodeURIComponent(url);
}

function drawQr() {
  const casa = glanceUrl("casa");
  if ($("qrUrl")) $("qrUrl").textContent = casa;
  if ($("qrCasa")) $("qrCasa").src = qrSrc(casa);
  if ($("qrNevera")) $("qrNevera").src = qrSrc(glanceUrl("nevera"));
  if ($("qrAlacena")) $("qrAlacena").src = qrSrc(glanceUrl("alacena"));
  if ($("qrImage")) $("qrImage").src = qrSrc(casa);
}

function bind() {
  fillSelect($("itemCategory"), CATEGORIES);
  fillSelect($("itemUnit"), UNITS);
  fillSelect($("shopAddUnit"), UNITS, "pzas");
  fillLocationSelect("nevera");

  document.querySelectorAll(".dock-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (btn.dataset.go === "registrar" && state.houseReady && !canEdit()) {
        toast("En este hogar solo puedes consultar");
        return;
      }
      setView(btn.dataset.go);
    });
  });

  $("modeHay").addEventListener("click", () => setTracking("hay"));
  $("modeCuenta").addEventListener("click", () => setTracking("cuenta"));
  $("presentYes").addEventListener("click", () => setPresent(true));
  $("presentNo").addEventListener("click", () => setPresent(false));
  $("itemName").addEventListener("input", () => {
    if (state.editingId) return;
    const name = $("itemName").value;
    setTracking(guessTracking(name, $("itemCategory").value), true);
    const zone = guessZone(name, $("itemCategory").value);
    $("itemZone").value = zone;
    fillLocationSelect(zone);
    if ($("itemUnit")) $("itemUnit").value = guessUnit(name);
    syncUnitStep();
  });
  $("itemCategory").addEventListener("change", () => {
    if (state.editingId) return;
    const name = $("itemName").value;
    setTracking(guessTracking(name, $("itemCategory").value), true);
    const zone = guessZone(name, $("itemCategory").value);
    $("itemZone").value = zone;
    fillLocationSelect(zone);
  });
  $("itemZone")?.addEventListener("change", () => fillLocationSelect($("itemZone").value));
  $("itemUnit")?.addEventListener("change", syncUnitStep);

  $("filterChips").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-filter]");
    if (!chip) return;
    state.filter = chip.dataset.filter;
    render();
  });

  $("searchInput").addEventListener("input", (e) => {
    state.query = e.target.value;
    renderInventory();
  });

  $("inventoryList").addEventListener("click", onListClick);
  $("shopList").addEventListener("click", onListClick);
  for (const list of ["inventoryList", "shopList"]) {
    $(list).addEventListener("input", onQtyTyped);
    $(list).addEventListener("change", onQtyTyped);
    $(list).addEventListener("keydown", onQtyTyped);
  }
  $("shopSuggest").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-suggest]");
    if (!chip) return;
    $("shopAddName").value = chip.dataset.suggest;
    guessShopFields(chip.dataset.suggest);
    $("shopAddQty")?.focus();
  });
  $("shopAddName")?.addEventListener("input", () => guessShopFields($("shopAddName").value));
  $("shopList").addEventListener("change", async (e) => {
    const sel = e.target.closest("[data-buy-unit]");
    if (!sel) return;
    const item = findItem(sel.dataset.id);
    if (!item) return;
    if (state.houseReady && !canEdit()) return;
    item.buyUnit = sel.value;
    item.updatedAt = new Date().toISOString();
    await save();
  });
  $("glanceChips")?.addEventListener("click", (e) => {
    const chip = e.target.closest("[data-glance]");
    if (!chip) return;
    state.glance = chip.dataset.glance;
    setView("hay");
  });
  const onGlanceAction = async (e) => {
    const reg = e.target.closest("[data-glance-reg]");
    if (reg) {
      if (state.houseReady && !canEdit()) {
        toast("En este hogar solo puedes consultar");
        return;
      }
      const zone = reg.dataset.glanceReg || "nevera";
      resetForm();
      $("itemZone").value = zone;
      fillLocationSelect(zone);
      setView("registrar");
      return;
    }
    const shop = e.target.closest("[data-glance-shop]");
    if (shop) {
      const zone = shop.dataset.glanceShop || "nevera";
      if ($("shopAddZone")) $("shopAddZone").value = zone;
      setView("compras");
      $("shopAddName")?.focus();
      return;
    }
    if (e.target.closest("[data-go-inv]")) {
      setView("inventario");
      return;
    }
    if (e.target.closest("[data-go-shop]")) {
      setView("compras");
      return;
    }
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const item = findItem(btn.dataset.id);
    if (!item) return;
    if (state.houseReady && !canEdit()) {
      toast("En este hogar solo puedes consultar");
      return;
    }
    if (btn.dataset.act === "gone") {
      item.qty = 0;
      item.wanted = true;
      item.buyFlex = true;
      item.buyQty = 0;
      item.updatedAt = new Date().toISOString();
      toast(`${item.name}: se terminó · quedó en Compras`);
      await save();
      return;
    }
    if (btn.dataset.act === "need") {
      await putOnShopList(item.name, {
        quiet: true,
        flex: true,
        zone: zoneOf(item),
        unit: item.buyUnit || item.unit,
      });
      toast(`${item.name}: anotado en Compras`);
      await save();
    }
  };
  $("glanceActions")?.addEventListener("click", onGlanceAction);
  $("glanceBody")?.addEventListener("click", onGlanceAction);
  $("openGlanceBtn")?.addEventListener("click", () => {
    state.glance = "nevera";
    setView("hay");
  });
  window.addEventListener("hashchange", () => {
    if (!document.body.classList.contains("gated")) applyDeepLink();
  });
  window.addEventListener("popstate", () => {
    if (!document.body.classList.contains("gated")) applyDeepLink();
  });
  $("shopAddQty")?.addEventListener("input", () => {
    $("shopAddQty").classList.remove("is-asking");
  });
  $("ideaNext").addEventListener("click", () => {
    state.ideaIndex += 1;
    try {
      sessionStorage.setItem("mi-nevera-idea", String(state.ideaIndex));
    } catch {
      /* ignore */
    }
    renderIdea();
    buzz();
  });
  $("shopAddForm").addEventListener("submit", addToShop);
  $("itemForm").addEventListener("submit", onSubmit);
  $("cancelEditBtn").addEventListener("click", () => {
    resetForm();
    setView("inventario");
  });
  $("printQrBtn").addEventListener("click", () => {
    setView("qr");
    window.print();
  });
  $("copyLinkBtn").addEventListener("click", async () => {
    await navigator.clipboard.writeText(glanceUrl("casa"));
    toast("Enlace copiado: al escanear se ve qué hay");
  });
  $("syncPill").addEventListener("click", () => setView("hogar"));
  $("emailForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    $("emailBtn").disabled = true;
    $("authHint").textContent = "Mandando el enlace…";
    try {
      await signInEmail($("emailInput").value);
      $("authHint").textContent = "Listo. Revisa tu correo, también en no deseados, y abre el enlace en este teléfono.";
    } catch (error) {
      $("authHint").textContent = explainError(error);
    } finally {
      $("emailBtn").disabled = false;
    }
  });
  $("googleBtn").addEventListener("click", async () => {
    const btn = $("googleBtn");
    btn.disabled = true;
    $("authHint").textContent = "Abriendo Google…";
    try {
      await signInGoogle();
    } catch (error) {
      $("authHint").textContent = explainError(error);
    } finally {
      btn.disabled = false;
    }
  });
  $("houseForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const btn = $("houseBtn");
    const hint = $("houseHint");
    if (btn) btn.disabled = true;
    if (hint) hint.textContent = "Creando el hogar…";
    try {
      await createHousehold($("houseName").value);
      if (hint) hint.textContent = "Listo. Entrando…";
      toast("Hogar listo");
      await bootCloud();
    } catch (error) {
      const msg = explainError(error);
      if (hint) hint.textContent = msg;
      toast(msg);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  $("joinForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
      await joinWithToken($("joinToken").value);
      toast("Ya eres de la familia");
      await bootCloud();
    } catch (error) {
      toast(explainError(error));
    }
  });
  $("gateSignOut").addEventListener("click", onSignOut);
  $("localBtn").addEventListener("click", startLocal);
  $("comparePrices").addEventListener("click", () => setView("precios"));
  $("openQrBtn").addEventListener("click", () => setView("qr"));
  document.addEventListener("visibilitychange", refreshFromFamily);
  const canChange = () => {
    if (!state.houseReady || canEdit()) return true;
    toast("En este hogar solo puedes consultar");
    return false;
  };
  const shared = { items: () => state.items, save, toast, setView, putOnShopList, canChange, canEdit, house: () => (state.houseReady ? getHousehold()?.id || "" : "") };
  bindMenu(shared);
  bindChat(shared);
}

async function init() {
  try {
    state.ideaIndex = Number(sessionStorage.getItem("mi-nevera-idea") || 0) || 0;
  } catch {
    state.ideaIndex = 0;
  }
  rememberInvite();
  rememberDoor(readDoorFromUrl());
  bind();
  render();
  try {
    state.localOnly = localStorage.getItem(LOCAL_ONLY_KEY) === "1";
  } catch {
    state.localOnly = false;
  }
  if (hasCloud() && !state.localOnly) showGate("authGate", true);
  bootCloud().then(() => {
    if (!document.body.classList.contains("gated")) applyDeepLink();
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").then((reg) => reg.update()).catch(() => {});
  }
}

init();
