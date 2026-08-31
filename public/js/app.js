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
  peekInvite,
  renameHousehold,
  saveConfig,
  saveInventory,
  signInEmail,
  signInGoogle,
  signOut,
  userLabel,
} from "./cloud.js";

const STORAGE_KEY = "mi-nevera-v1";
const DOOR_KEY = "mi-nevera-door";
const API_URL = "/api/inventario";

const CATEGORIES = [
  "Lácteos",
  "Carnes y huevos",
  "Frutas y verduras",
  "Bebidas",
  "Congelados",
  "Salsas y condimentos",
  "Granos y enlatados",
  "Harinas y repostería",
  "Aceites y vinagres",
  "Especias y chiles",
  "Café y té",
  "Pan y tostadas",
  "Botanas y dulces",
  "Abarrotes",
  "Sobras",
  "Otros",
];

const PANTRY_CATEGORIES = new Set([
  "Granos y enlatados",
  "Harinas y repostería",
  "Aceites y vinagres",
  "Especias y chiles",
  "Café y té",
  "Pan y tostadas",
  "Botanas y dulces",
  "Abarrotes",
]);

const FRIDGE_SPOTS = [
  "Puerta",
  "Estante superior",
  "Estante medio",
  "Estante inferior",
  "Cajón de verduras",
  "Congelador",
];

const PANTRY_SPOTS = [
  "Alacena alta",
  "Alacena media",
  "Alacena baja",
  "Despensa",
  "Especias",
  "Botellas",
];

const LOCATIONS = [...FRIDGE_SPOTS, ...PANTRY_SPOTS];

const UNITS = ["pzas", "kg", "g", "l", "ml", "paquetes", "bolsas", "latas", "cajas", "docena"];

const UNIT_ALIASES = {
  pza: "pzas",
  pzas: "pzas",
  pieza: "pzas",
  piezas: "pzas",
  kg: "kg",
  kilo: "kg",
  kilos: "kg",
  g: "g",
  gr: "g",
  gramo: "g",
  gramos: "g",
  l: "l",
  lt: "l",
  litro: "l",
  litros: "l",
  ml: "ml",
  paquete: "paquetes",
  paquetes: "paquetes",
  bolsa: "bolsas",
  bolsas: "bolsas",
  lata: "latas",
  latas: "latas",
  caja: "cajas",
  cajas: "cajas",
  docena: "docena",
  docenas: "docena",
};

/** Misma cosa aunque digan singular, plural o inglés. */
const NAME_GROUPS = [
  { key: "huevo", names: ["huevo", "huevos", "egg", "eggs"], label: "Huevos" },
  { key: "jitomate", names: ["jitomate", "jitomates", "tomate", "tomates", "tomato", "tomatoes"], label: "Jitomate" },
  { key: "cebolla", names: ["cebolla", "cebollas", "onion", "onions"], label: "Cebolla" },
  { key: "limon", names: ["limon", "limones", "limón", "limones", "lemon", "lemons"], label: "Limón" },
  { key: "naranja", names: ["naranja", "naranjas", "orange", "oranges"], label: "Naranja" },
  { key: "platano", names: ["platano", "platanos", "plátano", "plátanos", "banana", "bananas"], label: "Plátano" },
  { key: "manzana", names: ["manzana", "manzanas", "apple", "apples"], label: "Manzana" },
  { key: "aguacate", names: ["aguacate", "aguacates", "avocado", "avocados"], label: "Aguacate" },
  { key: "chile", names: ["chile", "chiles", "chili", "chilis", "chilies"], label: "Chile" },
  { key: "papa", names: ["papa", "papas", "patata", "patatas", "potato", "potatoes"], label: "Papa" },
  { key: "ajo", names: ["ajo", "ajos", "garlic"], label: "Ajo" },
  { key: "tortilla", names: ["tortilla", "tortillas"], label: "Tortillas" },
  { key: "leche", names: ["leche", "leches", "milk"], label: "Leche" },
  { key: "crema", names: ["crema", "cremas", "cream"], label: "Crema" },
  { key: "queso", names: ["queso", "quesos", "cheese"], label: "Queso" },
  { key: "pan", names: ["pan", "panes", "bread"], label: "Pan" },
  { key: "arroz", names: ["arroz", "arroces", "rice"], label: "Arroz" },
  { key: "frijol", names: ["frijol", "frijoles", "frejol", "frejoles", "bean", "beans"], label: "Frijoles" },
  { key: "aceite", names: ["aceite", "aceites", "oil", "oils"], label: "Aceite" },
  { key: "azucar", names: ["azucar", "azúcares", "azúcar", "sugar"], label: "Azúcar" },
  { key: "cafe", names: ["cafe", "cafes", "café", "cafés", "coffee"], label: "Café" },
  { key: "agua", names: ["agua", "aguas", "water"], label: "Agua" },
  { key: "pollo", names: ["pollo", "pollos", "chicken"], label: "Pollo" },
  { key: "carne", names: ["carne", "carnes", "meat"], label: "Carne" },
];

function foldText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function singularStem(word) {
  const w = foldText(word);
  if (!w || w.length <= 3) return w;
  if (w.endsWith("ces") && w.length > 4) return `${w.slice(0, -3)}z`;
  if (/(nes|les|res|des|tes|zes)$/.test(w) && w.length > 5) return w.slice(0, -2);
  if (/[aeiou]s$/.test(w) && w.length > 3) return w.slice(0, -1);
  if (w.endsWith("es") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("s") && w.length > 3) return w.slice(0, -1);
  return w;
}

function nameKey(name) {
  const folded = foldText(name).replace(/^(el|la|los|las|un|una|unos|unas|the|a|an)\s+/, "");
  if (!folded) return "";
  const tokens = folded.split(" ");
  for (const group of NAME_GROUPS) {
    const aliases = group.names.map(foldText);
    const stems = aliases.map(singularStem);
    if (aliases.includes(folded) || stems.includes(singularStem(folded))) return group.key;
    if (tokens.some((t) => aliases.includes(t) || stems.includes(singularStem(t)))) return group.key;
  }
  return tokens.map(singularStem).join(" ");
}

function preferredName(name) {
  const key = nameKey(name);
  const group = NAME_GROUPS.find((g) => g.key === key);
  if (group) return group.label;
  const raw = String(name || "").trim();
  if (!raw) return "";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

function sameProduct(a, b) {
  const ka = nameKey(a);
  const kb = nameKey(b);
  return Boolean(ka) && ka === kb;
}

function findItemByName(name) {
  const key = nameKey(name);
  if (!key) return null;
  return state.items.find((i) => nameKey(i.name) === key) || null;
}

function mergeDuplicateItems(items) {
  const map = new Map();
  for (const raw of items || []) {
    const item = { ...raw };
    const key = nameKey(item.name) || foldText(item.name) || item.id;
    const prev = map.get(key);
    if (!prev) {
      item.name = preferredName(item.name) || item.name;
      map.set(key, item);
      continue;
    }
    const aQty = Number(prev.qty || 0);
    const bQty = Number(item.qty || 0);
    const merged = { ...prev };
    merged.name = preferredName(item.name) || preferredName(prev.name) || prev.name;
    const aTrack = trackingOf(prev);
    const bTrack = trackingOf(item);
    if (aTrack === "cuenta" || bTrack === "cuenta") {
      merged.tracking = "cuenta";
      merged.qty = aQty + bQty;
      if (merged.unit === "hay" || !merged.unit) merged.unit = item.unit !== "hay" ? item.unit || "pzas" : "pzas";
      merged.minQty = Math.max(Number(prev.minQty || 1), Number(item.minQty || 1));
    } else {
      merged.qty = aQty > 0 || bQty > 0 ? 1 : 0;
      merged.unit = "hay";
      merged.tracking = "hay";
    }
    merged.wanted = Boolean(prev.wanted || item.wanted);
    merged.buyQty = Math.max(Number(prev.buyQty || 0), Number(item.buyQty || 0));
    merged.buyFlex = Boolean(prev.buyFlex || item.buyFlex) && !(merged.buyQty > 0);
    merged.buyUnit = prev.buyUnit || item.buyUnit || merged.buyUnit;
    if (bQty >= aQty) {
      merged.location = item.location || merged.location;
      merged.zone = item.zone || merged.zone;
      merged.expiry = item.expiry || merged.expiry;
      merged.notes = item.notes || merged.notes;
      merged.category = item.category || merged.category;
    }
    merged.updatedAt = [prev.updatedAt, item.updatedAt].filter(Boolean).sort().at(-1) || merged.updatedAt;
    map.set(key, merged);
  }
  return [...map.values()];
}

const PRESENCE_WORDS = /leche|crema|yogurt|yogur|jocoque|mantequilla|queso|jugo|nectar|néctar|salsa|aderezo|mayonesa|catsup|ketchup|mostaza|mermelada|atole|horchata/;
const COUNT_WORDS = /huevo|jitomate|tomate|limon|limón|naranja|tortilla|manzana|cebolla|chile|aguacate|pieza|papa|ajo/;
const PANTRY_WORDS =
  /arroz|frijol|lenteja|garbanzo|avena|pasta|fideo|atun|atún|elote|chicharo|chícharo|aceite|azucar|azúcar|harina|cafe|café|te |té |cereal|galleta|pan|miel|vinagre|sal |consome|consomé|maizena|maicena|chocolate|granola|tostada|chile seco|canela|pimienta|oregano|orégano|comino|clavo|nuez|nueces|pasas|levadura|sopa|lata|papas fritas|churrito|cacahuate|dulce|gomita|mermelada|cajeta|cocoa|vainilla|polvo para hornear|bicarbonato/;

const FILTERS = [
  { id: "todos", label: "Todo" },
  { id: "nevera", label: "Nevera" },
  { id: "alacena", label: "Alacena" },
  { id: "hay", label: "Hay" },
  { id: "bajo", label: "Comprar" },
  { id: "caduca", label: "Caduca" },
  { id: "tirar", label: "Revisar" },
];

const IDEAS = [
  { kicker: "Merienda fácil", text: "Yogurt natural con fruta: proteína, poco lio y se siente casero." },
  { kicker: "Desayuno", text: "Un huevo en la mañana ayuda a llegar más tranquilo hasta la comida." },
  { kicker: "Agua primero", text: "A veces no es hambre: un vaso de agua al abrir la nevera aclara la idea." },
  { kicker: "Colores", text: "Si hay dos verduras de distinto color, hay más vitaminas en el plato sin pensarlo." },
  { kicker: "Plátano maduro", text: "Si ya está pintón, licuado o panqué. No tiene que ir al bote." },
  { kicker: "Sobras con estilo", text: "El pollo de ayer en quesadillas rinde y no se siente repetición." },
  { kicker: "Crema al rescate", text: "Un toque de crema alcanza para enchiladas de toda la casa. Úsala pronto." },
  { kicker: "Tortillas", text: "Bolsa bien cerrada duran más. Si se secan, sopa de tortilla y quedan nuevas." },
  { kicker: "Lonche completo", text: "Queso + una verdura gana a solo pan. Más sabor, más rato satisfecho." },
  { kicker: "Porciones", text: "Congela en tupper chicos. El tú de mañana te lo va a agradecer." },
  { kicker: "Jitomate", text: "Los más blanditos primero: salsa o recaudo. Los firmes pueden esperar." },
  { kicker: "Leche", text: "Si está bien, atole o café con leche. Calcio sin complicarse." },
];

const SUGGEST_NAMES = [
  "Pan",
  "Huevos",
  "Plátanos",
  "Jitomate",
  "Cebolla",
  "Tortillas",
  "Leche",
  "Frijoles",
  "Arroz",
  "Aceite",
  "Café",
  "Azúcar",
];

const state = {
  items: [],
  view: "inventario",
  filter: "todos",
  query: "",
  cloud: false,
  editingId: null,
  ideaIndex: 0,
  houseReady: false,
  glance: "casa",
};

const $ = (id) => document.getElementById(id);

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : `n-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const a = new Date(`${todayISO()}T00:00:00`);
  const b = new Date(`${dateStr}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

function guessTracking(name, category, unit) {
  const n = String(name || "").toLowerCase();
  if (COUNT_WORDS.test(n)) return "cuenta";
  if (PRESENCE_WORDS.test(n)) return "hay";
  if (["g", "kg", "ml", "l"].includes(String(unit || "").toLowerCase())) return "cuenta";
  if (["Lácteos", "Bebidas", "Salsas y condimentos", "Sobras"].includes(category)) return "hay";
  return "cuenta";
}

function trackingOf(item) {
  return item.tracking || guessTracking(item.name, item.category, item.unit);
}

function zoneOf(item) {
  if (item?.zone === "alacena" || item?.zone === "nevera") return item.zone;
  if (PANTRY_SPOTS.includes(item?.location)) return "alacena";
  return guessZone(item?.name, item?.category);
}

function guessZone(name, category) {
  const n = String(name || "").toLowerCase();
  if (PANTRY_WORDS.test(n)) return "alacena";
  if (PANTRY_CATEGORIES.has(category)) return "alacena";
  if (["Congelados", "Lácteos", "Carnes y huevos", "Sobras"].includes(category)) return "nevera";
  return "nevera";
}

function spotsFor(zone) {
  return zone === "alacena" ? PANTRY_SPOTS : FRIDGE_SPOTS;
}

function zoneLabel(zone) {
  return zone === "alacena" ? "Alacena" : "Nevera";
}

function inStock(item) {
  return Number(item.qty) > 0;
}

function inFridge(item) {
  return inStock(item);
}

function qtyStep(unit) {
  if (unit === "kg") return 0.5;
  if (unit === "l") return 0.25;
  if (unit === "g" || unit === "ml") return 50;
  return 1;
}

function roundQty(n, unit) {
  const step = qtyStep(unit);
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.max(0, num) / step) * step;
}

function canonicalUnit(raw) {
  const key = String(raw || "").toLowerCase().trim();
  return UNIT_ALIASES[key] || (UNITS.includes(key) ? key : "");
}

function guessUnit(name) {
  const n = String(name || "").toLowerCase();
  if (/arroz|azucar|azúcar|harina|frijol|lenteja|papa/.test(n)) return "kg";
  if (/aceite|leche|jugo|agua/.test(n)) return "l";
  if (/atun|atún|elote|chicharo|chícharo/.test(n)) return "latas";
  if (/huevo/.test(n)) return "pzas";
  return "pzas";
}

function statusOf(item) {
  const days = daysUntil(item.expiry);
  if (inFridge(item) && days !== null && days < 0) return "expired";
  if (inFridge(item) && days !== null && days <= 3) return "soon";
  if (!inFridge(item)) return "low";
  if (trackingOf(item) === "cuenta" && Number(item.qty) < Number(item.minQty || 0)) return "low";
  return "ok";
}

function statusLabel(status, item) {
  const days = daysUntil(item.expiry);
  if (status === "expired") return "Caducó";
  if (status === "soon") return days === 0 ? "Caduca hoy" : `Caduca en ${days} d`;
  if (status === "low") return trackingOf(item) === "hay" ? "No hay" : "Por reponer";
  return "Hay";
}

function guessCategory(name) {
  const n = String(name || "").toLowerCase();
  if (/leche|crema|yogurt|yogur|jocoque|mantequilla|queso/.test(n)) return "Lácteos";
  if (/huevo|pollo|carne|res|cerdo|jamon|jamón|salchicha/.test(n)) return "Carnes y huevos";
  if (/jitomate|tomate|limon|limón|naranja|manzana|cebolla|chile fresco|aguacate|platano|plátano|lechuga|fruta/.test(n)) {
    return "Frutas y verduras";
  }
  if (/jugo|agua|refresco|cerveza|atole|horchata/.test(n)) return "Bebidas";
  if (/hielo|nugget|helado/.test(n)) return "Congelados";
  if (/salsa|aderezo|mayonesa|catsup|ketchup|mostaza|mermelada|cajeta/.test(n)) return "Salsas y condimentos";
  if (/arroz|frijol|lenteja|garbanzo|avena|pasta|fideo|atun|atún|elote|chicharo|chícharo|sopa en lata|lata/.test(n)) {
    return "Granos y enlatados";
  }
  if (/harina|azucar|azúcar|maizena|maicena|levadura|cocoa|vainilla|polvo para hornear|bicarbonato|chocolate en polvo/.test(n)) {
    return "Harinas y repostería";
  }
  if (/aceite|vinagre|miel/.test(n)) return "Aceites y vinagres";
  if (/chile seco|canela|pimienta|oregano|orégano|comino|clavo|consome|consomé|sal |especias/.test(n)) {
    return "Especias y chiles";
  }
  if (/cafe|café|te |té /.test(n)) return "Café y té";
  if (/pan|tostada|bolillo|concha|galleta maría/.test(n)) return "Pan y tostadas";
  if (/galleta|cereal|granola|papas fritas|churrito|cacahuate|dulce|gomita|nueces|pasas|botana/.test(n)) {
    return "Botanas y dulces";
  }
  if (/servilleta|jabon|jabón|cloro|bolsa|papel/.test(n)) return "Abarrotes";
  return "Otros";
}

function needsBuy(item) {
  if (item.wanted) return true;
  const st = statusOf(item);
  if (st === "expired") return true;
  if (!inFridge(item)) return true;
  if (trackingOf(item) === "cuenta") return Number(item.qty) < Number(item.minQty || 0);
  return false;
}

function needsToss(item) {
  return inFridge(item) && statusOf(item) === "expired";
}

function kitchenNudge(item) {
  const days = daysUntil(item.expiry);
  const n = item.name.toLowerCase();
  const dairy = item.category === "Lácteos" || PRESENCE_WORDS.test(n);
  const produce = item.category === "Frutas y verduras";
  const meat = item.category === "Carnes y huevos";
  const leftover = item.category === "Sobras";

  if (needsToss(item)) {
    if (dairy) return "Mejor no usarla. Tírala y anota otra para el súper.";
    if (meat) return "Si duda, no la cocines. Reponer fresco es más barato que enfermarse.";
    if (leftover) return "Las sobras ya cumplieron. Un tupper limpio para lo de hoy.";
    return "Si ya pasó de fecha, al bote y a la lista. Sin drama.";
  }
  if (days === 0) {
    if (dairy) return "Hoy rinde en enchiladas, atole o un café.";
    if (produce) return "Hoy es buen día para salsa, licuado o recaudo.";
    return "Úsalo hoy y la nevera respira.";
  }
  if (days !== null && days > 0 && days <= 3) {
    if (meat) return "Cocínalo o al congelador. En dos días ya no conviene esperar.";
    if (leftover) return "Termínalo en quesadillas o sopa. Mañana ya es otro cuento.";
    return "Estos días, ponlo primero en la comida.";
  }
  return "";
}

function shopWhy(item) {
  const unit = item.buyUnit || (trackingOf(item) === "hay" ? "pzas" : item.unit || "pzas");
  const n = Number(item.buyQty) > 0 ? Number(item.buyQty) : plannedBuy(item);
  const how = isBuyFlex(item) && !(Number(item.buyQty) > 0)
    ? `Cantidad al comprar · ${unit}`
    : `Traer ${formatQty(n)} ${unit}`;
  if (needsToss(item)) return `Caducó · ${how}`;
  if (item.wanted && inFridge(item)) return `Lo anotaste · ${how}`;
  if (!inFridge(item)) return `Se acabó · ${how}`;
  if (trackingOf(item) === "cuenta") return `Quedan pocas · ${how}`;
  return how;
}

function isBuyFlex(item) {
  return Boolean(item.buyFlex) && !(Number(item.buyQty) > 0);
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

function persistLocal() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({ items: state.items, updatedAt: new Date().toISOString() })
  );
}

async function persistCloud() {
  if (state.houseReady) {
    if (!canEdit()) {
      state.cloud = true;
      updateSyncPill();
      return;
    }
    try {
      await saveInventory(state.items);
      state.cloud = true;
    } catch {
      state.cloud = false;
    }
    updateSyncPill();
    return;
  }
  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: state.items, updatedAt: new Date().toISOString() }),
    });
    if (!res.ok) throw new Error("cloud");
    state.cloud = true;
  } catch {
    state.cloud = false;
  }
  updateSyncPill();
}

async function save() {
  persistLocal();
  await persistCloud();
  render();
}

function loadLocalItems() {
  try {
    const local = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const raw = (Array.isArray(local.items) ? local.items : []).map(normalizeItem);
    state.items = mergeDuplicateItems(raw);
    if (state.items.length < raw.length) persistLocal();
  } catch {
    state.items = [];
  }
}

async function load() {
  if (state.houseReady) {
    try {
      const items = await loadInventory();
      if (Array.isArray(items) && items.length) {
        const before = items.length;
        state.items = mergeDuplicateItems(items.map(normalizeItem));
        state.cloud = true;
        persistLocal();
        if (canEdit() && state.items.length < before) {
          try {
            await saveInventory(state.items);
          } catch {
            /* ignore sync of merge */
          }
        }
        return;
      }
      loadLocalItems();
      if (state.items.length && canEdit()) {
        await saveInventory(state.items);
        state.cloud = true;
      }
      return;
    } catch {
      loadLocalItems();
      return;
    }
  }
  try {
    const res = await fetch(API_URL, { headers: { Accept: "application/json" } });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data.items)) {
        state.items = mergeDuplicateItems(data.items.map(normalizeItem));
        state.cloud = true;
        persistLocal();
        return;
      }
    }
  } catch {
    /* usa copia local */
  }
  loadLocalItems();
}

function normalizeItem(item) {
  const tracking = trackingOf(item);
  const qty = tracking === "hay" ? (Number(item.qty) > 0 ? 1 : 0) : Number(item.qty || 0);
  const zone = zoneOf(item);
  return {
    ...item,
    tracking,
    qty,
    zone,
    buyFlex: Boolean(item.buyFlex),
    buyUnit: canonicalUnit(item.buyUnit) || item.buyUnit || "",
    unit: item.unit === "hay" ? "hay" : canonicalUnit(item.unit) || item.unit || "pzas",
  };
}

function updateSyncPill() {
  const pill = $("syncPill");
  const house = getHousehold();
  if (state.houseReady && house) {
    pill.textContent = house.name;
    pill.classList.add("cloud");
    return;
  }
  pill.textContent = state.cloud ? "Nube familiar" : "Hogar";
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
  setView(["inventario", "compras", "registrar", "qr", "hogar"].includes(hash) ? hash : "inventario");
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

function itemCard(item, mode) {
  const st = statusOf(item);
  const nudge = kitchenNudge(item);
  const presence = trackingOf(item) === "hay";
  const control = presence
    ? `<button type="button" class="switch ${inFridge(item) ? "on" : ""}" data-act="toggle" data-id="${item.id}">
        ${inFridge(item) ? "Hay" : "No hay"}
      </button>`
    : `<div class="qty">
        <button type="button" data-act="minus" data-id="${item.id}" aria-label="Restar">−</button>
        <input class="qty-input" type="number" min="0" step="${qtyStep(item.unit)}" inputmode="decimal" data-qty="have" data-id="${item.id}" value="${escapeHtml(formatQty(item.qty))}" aria-label="Cantidad" />
        <span class="qty-unit">${escapeHtml(item.unit || "pzas")}</span>
        <button type="button" data-act="plus" data-id="${item.id}" aria-label="Sumar">+</button>
      </div>`;

  const actions =
    mode === "shop"
      ? `${needsToss(item) ? `<button class="tiny danger" data-act="toss" data-id="${item.id}">Ya lo tiré</button>` : ""}
         <button class="tiny buy" data-act="bought" data-id="${item.id}">Ya lo compré</button>
         <button class="tiny" data-act="edit" data-id="${item.id}">Editar</button>`
      : `${needsToss(item) ? `<button class="tiny danger" data-act="toss" data-id="${item.id}">Ya lo tiré</button>` : ""}
         <button class="tiny" data-act="edit" data-id="${item.id}">Editar</button>
         <button class="tiny danger" data-act="delete" data-id="${item.id}">Quitar</button>`;

  return `<article class="card ${st}" data-id="${item.id}">
    <div>
      <h3>${escapeHtml(item.name)}</h3>
      <div class="meta">
        <span class="pill ${st}">${statusLabel(st, item)}</span>
        <span>${escapeHtml(item.category)}</span>
        <span class="pill zone">${escapeHtml(zoneLabel(zoneOf(item)))}</span>
        <span>${escapeHtml(item.location || "")}</span>
        ${item.expiry ? `<span>Cad. ${formatDate(item.expiry)}</span>` : ""}
      </div>
    </div>
    ${control}
    ${nudge && (st === "soon" || st === "expired") ? `<p class="idea-line">${escapeHtml(nudge)}</p>` : ""}
    <div class="card-actions">${actions}</div>
  </article>`;
}

function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function formatQty(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "0";
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

function formatDate(iso) {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function emptyState(title, text) {
  return `<div class="empty"><h3>${title}</h3><p>${text}</p></div>`;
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
  if (!isConfigured()) {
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
    box.innerHTML = `<div class="empty"><h3>Entra primero</h3><p>Usa el correo o Google. Luego creas el hogar e invitas.</p></div>`;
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
        `<li><strong>${escapeHtml(m.display_name || "Familiar")}</strong> · ${roleLabel(m.role)}</li>`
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
  await signOut();
  state.houseReady = false;
  state.cloud = false;
  await bootCloud();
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

async function bootCloud() {
  try {
    const { configured, session } = await initCloud();
    if (!configured) {
      showGate("authGate", false);
      showGate("houseGate", false);
      state.houseReady = false;
      await load();
      render();
      applyDeepLink();
      renderHogar();
      return;
    }

    if (!session) {
      rememberDoor(readDoorFromUrl() || takeRememberedDoor());
      showGate("houseGate", false);
      showGate("authGate", true);
      renderHogar();
      return;
    }

    const house = await loadHousehold();
    if (!house) {
      if (peekInvite()) {
        toast(explainError("Invitación inválida o caducada"));
      }
      showGate("authGate", false);
      showGate("houseGate", true);
      renderHogar();
      return;
    }
    showGate("authGate", false);
    showGate("houseGate", false);
    state.houseReady = true;
    await load();
    render();
    applyDeepLink();
    if (getRole() === "guest") toast("Entraste como visita: puedes ver, no editar");
  } catch (error) {
    showGate("houseGate", false);
    showGate("authGate", true);
    const hint = $("authHint");
    if (hint) hint.textContent = explainError(error);
    toast(explainError(error));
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
  buzz();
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

function parseQtyToken(token) {
  const t = String(token || "").replace(",", ".");
  if (t === "1/2" || t === "½") return 0.5;
  if (t === "1/4" || t === "¼") return 0.25;
  if (t === "3/4" || t === "¾") return 0.75;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseShopInput(raw) {
  let text = String(raw || "").trim();
  let qty = null;
  let unit = null;
  const unitAlt = Object.keys(UNIT_ALIASES).sort((a, b) => b.length - a.length).join("|");
  const qtyBit = "(\\d+(?:[.,]\\d+)?|1\\/2|1\\/4|3\\/4|½|¼|¾)";
  let m = text.match(new RegExp(`^${qtyBit}\\s*(${unitAlt})\\s+(?:de\\s+)?(.+)$`, "i"));
  if (m) {
    qty = parseQtyToken(m[1]);
    unit = canonicalUnit(m[2]);
    text = m[3].trim();
  } else {
    m = text.match(new RegExp(`^(.+?)\\s+${qtyBit}\\s*(${unitAlt})$`, "i"));
    if (m) {
      text = m[1].trim();
      qty = parseQtyToken(m[2]);
      unit = canonicalUnit(m[3]);
    } else {
      const lead = text.match(new RegExp(`^${qtyBit}\\s*(?:x\\s*)?(.+)$`, "i"));
      const trailX = text.match(new RegExp(`^(.+?)\\s*[x×]\\s*${qtyBit}$`, "i"));
      const trail = text.match(new RegExp(`^(.+?)\\s+${qtyBit}$`));
      if (lead && lead[2] && /[a-záéíóúñ]/i.test(lead[2])) {
        qty = parseQtyToken(lead[1]);
        text = lead[2].trim();
      } else if (trailX) {
        text = trailX[1].trim();
        qty = parseQtyToken(trailX[2]);
      } else if (trail && trail[2] && /[a-záéíóúñ]/i.test(trail[1])) {
        text = trail[1].trim();
        qty = parseQtyToken(trail[2]);
      }
    }
  }
  text = text.replace(/^(unas?|unos|unosos)\s+/i, "");
  return { name: text, qty: qty && qty > 0 ? qty : null, unit };
}

function plannedBuy(item) {
  const n = Number(item.buyQty);
  if (n > 0) return n;
  if (trackingOf(item) === "cuenta") {
    const need = Number(item.minQty || 1);
    const have = Number(item.qty || 0);
    return Math.max(1, need - have);
  }
  return 1;
}

function markBought(item) {
  const unit = item.buyUnit || (UNITS.includes(item.unit) ? item.unit : guessUnit(item.name));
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
    item.expiry = item.expiry || "";
    item.buyQty = 0;
    toast(`${item.name}: ya hay en ${zoneLabel(item.zone).toLowerCase()}`);
    return true;
  }

  let n = Number(item.buyQty);
  if (!(n > 0)) n = plannedBuy(item);
  if (!(n > 0)) n = qtyStep(unit) || 1;
  item.buyQty = n;
  item.tracking = "cuenta";
  item.unit = unit;
  item.qty = n;
  const min = Number(item.minQty || 1);
  item.minQty = min;
  // Si trajiste exactamente el mínimo, ya no debe quedarse en compras.
  if (item.qty <= item.minQty) item.minQty = Math.max(0, item.qty - 1);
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
  const existing = findItemByName(parsed.name);
  if (existing && needsBuy(existing) && Number(existing.buyQty || 0) === Number(qty || 0) && Boolean(existing.buyFlex) === !qty) {
    toast(`${existing.name} ya está en la lista`);
  } else {
    await putOnShopList(parsed.name, { qty, unit, zone, flex: !qty });
    await save();
  }
  $("shopAddName").value = "";
  if ($("shopAddQty")) {
    $("shopAddQty").value = "";
    $("shopAddQty").classList.remove("is-asking");
  }
  $("shopAddName").focus();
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
      await save();
      toast(`Actualizado y unido con el duplicado`);
    } else {
      state.items[idx] = { ...state.items[idx], ...payload };
      await save();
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
      await save();
      toast(`Se unió con ${twin.name}`);
    } else {
      state.items.unshift({ ...payload, createdAt: payload.updatedAt });
      await save();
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
    $("authHint").textContent = "Revisa el correo. El enlace llega en un minuto.";
    try {
      await signInEmail($("emailInput").value);
      toast("Te mandé el enlace");
    } catch (error) {
      $("authHint").textContent = explainError(error);
    } finally {
      $("emailBtn").disabled = false;
    }
  });
  $("googleBtn").addEventListener("click", async () => {
    try {
      await signInGoogle();
    } catch (error) {
      $("authHint").textContent = explainError(error);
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
  bindChat();
}

const CHAT_CHIPS = ["¿Qué puedo cocinar hoy?", "¿Qué ya caducó?", "Cuéntame un chiste", "¿Hay leche?"];
const chatHistory = [];

function bindChat() {
  $("chatChips").innerHTML = CHAT_CHIPS.map((q) => `<button type="button" class="chip" data-q="${escapeHtml(q)}">${escapeHtml(q)}</button>`).join("");
  $("askOpen").addEventListener("click", openChat);
  $("askClose").addEventListener("click", closeChat);
  $("chatForm").addEventListener("submit", onChatSubmit);
  $("chatChips").addEventListener("click", (e) => {
    const chip = e.target.closest("[data-q]");
    if (!chip) return;
    $("chatInput").value = chip.dataset.q;
    onChatSubmit({ preventDefault() {} });
  });
}

function openChat() {
  $("chatPanel").hidden = false;
  document.body.classList.add("chat-open");
  if (!$("chatLog").dataset.ready) {
    addBubble("jarvis", "¡Hola! Soy Jarvis, de la nevera de la casa. Pregúntenme recetas, qué hay o lo que se ofrezca.");
    $("chatLog").dataset.ready = "1";
  }
  $("chatInput").focus();
}

function closeChat() {
  $("chatPanel").hidden = true;
  document.body.classList.remove("chat-open");
}

function formatChatHtml(text) {
  const cleaned = String(text || "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+\*[ \t]+\*\*/g, "\n- **")
    .replace(/([^\n])(\d+)\.\s+\*\*/g, "$1\n$2. **")
    .replace(/\*\*$/g, "")
    .trim();
  const escaped = escapeHtml(cleaned).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
  const lines = escaped.split("\n");
  const out = [];
  let list = "";
  const closeList = () => {
    if (!list) return;
    out.push(list === "ul" ? "</ul>" : "</ol>");
    list = "";
  };
  for (const line of lines) {
    const ul = line.match(/^\s*(?:[-•]|\*)\s+(.+)/);
    const ol = line.match(/^\s*\d+\.\s+(.+)/);
    if (ul) {
      if (list !== "ul") {
        closeList();
        out.push("<ul>");
        list = "ul";
      }
      out.push(`<li>${ul[1]}</li>`);
    } else if (ol) {
      if (list !== "ol") {
        closeList();
        out.push("<ol>");
        list = "ol";
      }
      out.push(`<li>${ol[1]}</li>`);
    } else if (!line.trim()) {
      closeList();
    } else {
      closeList();
      out.push(`<p>${line}</p>`);
    }
  }
  closeList();
  return out.join("") || "<p></p>";
}

function addBubble(who, text) {
  const el = document.createElement("div");
  el.className = `bubble ${who}`;
  if (who.includes("jarvis") && !who.includes("busy")) {
    el.innerHTML = formatChatHtml(text);
  } else {
    el.textContent = text;
  }
  $("chatLog").appendChild(el);
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
  return el;
}

function addRecipeCards(recipes) {
  if (!Array.isArray(recipes) || !recipes.length) return;
  const wrap = document.createElement("div");
  wrap.className = "recipe-stack";
  wrap.innerHTML = recipes
    .map((recipe) => {
      const missing = recipe.missing || [];
      const have = recipe.have || [];
      const btn = missing.length
        ? `<button type="button" class="tiny buy" data-add-missing="${escapeHtml(missing.join("|"))}" data-recipe="${escapeHtml(recipe.name)}">Sí, hacerla · agregar ${missing.length} a compras</button>`
        : `<button type="button" class="tiny buy" data-add-missing="" data-recipe="${escapeHtml(recipe.name)}">Sí, la hago · ya tienes todo</button>`;
      return `<article class="recipe-card">
        <h3>${escapeHtml(recipe.name)}</h3>
        <p class="recipe-meta">${escapeHtml(recipe.time || "fácil")} · ${escapeHtml(recipe.how || "")}</p>
        ${have.length ? `<p>Ya hay: ${escapeHtml(have.join(", "))}</p>` : `<p>Hoy no tienes estos ingredientes.</p>`}
        ${missing.length ? `<p>Faltaría: <strong>${escapeHtml(missing.join(", "))}</strong></p>` : `<p>No falta nada.</p>`}
        ${btn}
      </article>`;
    })
    .join("");
  $("chatLog").appendChild(wrap);
  wrap.querySelectorAll("[data-add-missing]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const missing = (btn.dataset.addMissing || "").split("|").filter(Boolean);
      const recipe = btn.dataset.recipe || "la receta";
      if (!missing.length) {
        toast(`Perfecto: ${recipe} sale con lo de hoy`);
        addBubble("jarvis", `Órale. ${recipe} sale con lo que ya hay. Cuando la hagas, tacha lo que se acabe.`);
        return;
      }
      let added = 0;
      for (const name of missing) {
        if (await putOnShopList(name, { quiet: true })) added += 1;
      }
      await save();
      toast(added ? `${added} ingrediente(s) a compras` : "Ya estaban en la lista");
      addBubble("jarvis", `Listo: para ${recipe} anoté ${missing.join(", ")} en Compras. ¿Las traemos del súper?`);
      btn.disabled = true;
      btn.textContent = "Anotado en compras";
    });
  });
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
}

async function onChatSubmit(event) {
  event.preventDefault();
  const question = $("chatInput").value.trim();
  if (!question) return;
  $("chatInput").value = "";
  addBubble("me", question);
  chatHistory.push({ role: "user", content: question });
  const wait = addBubble("jarvis busy", "Ya te leo…");
  $("chatSend").disabled = true;
  try {
    const res = await fetch("/api/ayuda", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        question,
        items: state.items,
        history: chatHistory.slice(-12),
      }),
    });
    const data = await res.json();
    const reply = data.reply || "Ahora mismo no pude responder. Intenta de nuevo.";
    wait.classList.remove("busy");
    if (reply) wait.innerHTML = formatChatHtml(reply);
    else wait.textContent = "Ahora mismo no pude responder. Intenta de nuevo.";
    chatHistory.push({ role: "jarvis", content: reply });
    addRecipeCards(data.recipes);
  } catch {
    wait.classList.remove("busy");
    wait.textContent = "Se me fue la señal. Revisa la red y pregúntame otra vez.";
  } finally {
    $("chatSend").disabled = false;
    $("chatLog").scrollTop = $("chatLog").scrollHeight;
  }
}

async function init() {
  try {
    state.ideaIndex = Number(sessionStorage.getItem("mi-nevera-idea") || 0) || 0;
  } catch {
    state.ideaIndex = 0;
  }
  rememberDoor(readDoorFromUrl());
  bind();
  render();
  if (hasCloud()) showGate("authGate", true);
  if (!hasCloud()) applyDeepLink();
  bootCloud().then(() => {
    if (!document.body.classList.contains("gated")) applyDeepLink();
  });
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").then((reg) => reg.update()).catch(() => {});
  }
}

init();
