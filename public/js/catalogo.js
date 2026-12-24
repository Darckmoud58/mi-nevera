/** Productos, unidades y texto. Sin estado ni pantalla. */
export const CATEGORIES = [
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

export const PANTRY_CATEGORIES = new Set([
  "Granos y enlatados",
  "Harinas y repostería",
  "Aceites y vinagres",
  "Especias y chiles",
  "Café y té",
  "Pan y tostadas",
  "Botanas y dulces",
  "Abarrotes",
]);

export const FRIDGE_SPOTS = [
  "Puerta",
  "Estante superior",
  "Estante medio",
  "Estante inferior",
  "Cajón de verduras",
  "Congelador",
];

export const PANTRY_SPOTS = [
  "Alacena alta",
  "Alacena media",
  "Alacena baja",
  "Despensa",
  "Especias",
  "Botellas",
];

export const LOCATIONS = [...FRIDGE_SPOTS, ...PANTRY_SPOTS];

export const UNITS = ["pzas", "kg", "g", "l", "ml", "paquetes", "bolsas", "latas", "cajas", "docena"];

export const UNIT_ALIASES = {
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
export const NAME_GROUPS = [
  { key: "huevo", names: ["huevo", "huevos", "huevo blanco", "huevo rojo", "egg", "eggs"], label: "Huevos" },
  { key: "jitomate", names: ["jitomate", "jitomates", "jitomate saladet", "tomate saladet", "tomate", "tomates", "tomato", "tomatoes"], label: "Jitomate" },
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

export function foldText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function singularStem(word) {
  const w = foldText(word);
  if (!w || w.length <= 3) return w;
  if (w.endsWith("ces") && w.length > 4) return `${w.slice(0, -3)}z`;
  if (/(nes|les|res|des|tes|zes)$/.test(w) && w.length > 5) return w.slice(0, -2);
  if (/[aeiou]s$/.test(w) && w.length > 3) return w.slice(0, -1);
  if (w.endsWith("es") && w.length > 4) return w.slice(0, -2);
  if (w.endsWith("s") && w.length > 3) return w.slice(0, -1);
  return w;
}

/**
 * Identidad del producto. Solo une nombres equivalentes completos (huevo = huevos = eggs).
 * "Queso crema" no es "Crema" y "Atún en agua" no es "Agua": eso arruinaría inventario y precios.
 */
export function nameKey(name) {
  const folded = foldText(name)
    .replace(/^(el|la|los|las|un|una|unos|unas|the|a|an)\s+/, "")
    .replace(/\s+(maduros?|maduras?)$/, "");
  if (!folded) return "";
  const stem = folded.split(" ").map(singularStem).join(" ");
  for (const group of NAME_GROUPS) {
    if (group.names.some((n) => foldText(n) === folded || foldText(n).split(" ").map(singularStem).join(" ") === stem)) {
      return group.key;
    }
  }
  return stem;
}

export function preferredName(name) {
  const key = nameKey(name);
  const group = NAME_GROUPS.find((g) => g.key === key);
  if (group) return group.label;
  const raw = String(name || "").trim();
  if (!raw) return "";
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}

export function sameProduct(a, b) {
  const ka = nameKey(a);
  const kb = nameKey(b);
  return Boolean(ka) && ka === kb;
}

export function mergeDuplicateItems(items) {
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

export const PRESENCE_WORDS = /leche|crema|yogurt|yogur|jocoque|mantequilla|queso|jugo|nectar|néctar|salsa|aderezo|mayonesa|catsup|ketchup|mostaza|mermelada|atole|horchata/;
export const COUNT_WORDS = /huevo|jitomate|tomate|limon|limón|naranja|tortilla|manzana|cebolla|chile|aguacate|pieza|papa|ajo/;
export const PANTRY_WORDS =
  /arroz|frijol|lenteja|garbanzo|avena|pasta|fideo|atun|atún|elote|chicharo|chícharo|aceite|azucar|azúcar|harina|cafe|café|te |té |cereal|galleta|pan|miel|vinagre|sal |consome|consomé|maizena|maicena|chocolate|granola|tostada|chile seco|canela|pimienta|oregano|orégano|comino|clavo|nuez|nueces|pasas|levadura|sopa|lata|papas fritas|churrito|cacahuate|dulce|gomita|mermelada|cajeta|cocoa|vainilla|polvo para hornear|bicarbonato/;

export const FILTERS = [
  { id: "todos", label: "Todo" },
  { id: "nevera", label: "Nevera" },
  { id: "alacena", label: "Alacena" },
  { id: "hay", label: "Hay" },
  { id: "bajo", label: "Comprar" },
  { id: "caduca", label: "Caduca" },
  { id: "tirar", label: "Revisar" },
];

export const IDEAS = [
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

export const SUGGEST_NAMES = [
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

export function todayISO() {
  // Fecha local: en México, después de las 6 p. m. la fecha UTC ya es la de mañana.
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  const a = new Date(`${todayISO()}T00:00:00`);
  const b = new Date(`${dateStr}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

export function guessTracking(name, category, unit) {
  const n = String(name || "").toLowerCase();
  if (COUNT_WORDS.test(n)) return "cuenta";
  if (PRESENCE_WORDS.test(n)) return "hay";
  if (["g", "kg", "ml", "l"].includes(String(unit || "").toLowerCase())) return "cuenta";
  if (["Lácteos", "Bebidas", "Salsas y condimentos", "Sobras"].includes(category)) return "hay";
  return "cuenta";
}

export function trackingOf(item) {
  return item.tracking || guessTracking(item.name, item.category, item.unit);
}

export function zoneOf(item) {
  if (item?.zone === "alacena" || item?.zone === "nevera") return item.zone;
  if (PANTRY_SPOTS.includes(item?.location)) return "alacena";
  return guessZone(item?.name, item?.category);
}

export function guessZone(name, category) {
  const n = String(name || "").toLowerCase();
  if (PANTRY_WORDS.test(n)) return "alacena";
  if (PANTRY_CATEGORIES.has(category)) return "alacena";
  if (["Congelados", "Lácteos", "Carnes y huevos", "Sobras"].includes(category)) return "nevera";
  return "nevera";
}

export function spotsFor(zone) {
  return zone === "alacena" ? PANTRY_SPOTS : FRIDGE_SPOTS;
}

export function zoneLabel(zone) {
  return zone === "alacena" ? "Alacena" : "Nevera";
}

export function inStock(item) {
  return Number(item.qty) > 0;
}

export function inFridge(item) {
  return inStock(item);
}

export function qtyStep(unit) {
  if (unit === "kg") return 0.5;
  if (unit === "l") return 0.25;
  if (unit === "g" || unit === "ml") return 50;
  return 1;
}

export function roundQty(n, unit) {
  const step = qtyStep(unit);
  const num = Number(n);
  if (!Number.isFinite(num)) return 0;
  return Math.round(Math.max(0, num) / step) * step;
}

export function canonicalUnit(raw) {
  const key = String(raw || "").toLowerCase().trim();
  return UNIT_ALIASES[key] || (UNITS.includes(key) ? key : "");
}

export function guessUnit(name) {
  const n = String(name || "").toLowerCase();
  if (/arroz|azucar|azúcar|harina|frijol|lenteja|papa/.test(n)) return "kg";
  if (/aceite|leche|jugo|agua/.test(n)) return "l";
  if (/atun|atún|elote|chicharo|chícharo/.test(n)) return "latas";
  if (/huevo/.test(n)) return "pzas";
  return "pzas";
}

export function statusOf(item) {
  const days = daysUntil(item.expiry);
  if (inFridge(item) && days !== null && days < 0) return "expired";
  if (inFridge(item) && days !== null && days <= 3) return "soon";
  if (!inFridge(item)) return "low";
  if (trackingOf(item) === "cuenta" && Number(item.qty) < Number(item.minQty || 0)) return "low";
  return "ok";
}

export function statusLabel(status, item) {
  const days = daysUntil(item.expiry);
  if (status === "expired") return "Caducó";
  if (status === "soon") return days === 0 ? "Caduca hoy" : `Caduca en ${days} d`;
  if (status === "low") return trackingOf(item) === "hay" ? "No hay" : "Por reponer";
  return "Hay";
}

export function guessCategory(name) {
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

export function needsBuy(item) {
  if (item.wanted) return true;
  const st = statusOf(item);
  if (st === "expired") return true;
  if (!inFridge(item)) return true;
  if (trackingOf(item) === "cuenta") return Number(item.qty) < Number(item.minQty || 0);
  return false;
}

export function needsToss(item) {
  return inFridge(item) && statusOf(item) === "expired";
}

export function kitchenNudge(item) {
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

export function shopWhy(item) {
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

export function isBuyFlex(item) {
  return Boolean(item.buyFlex) && !(Number(item.buyQty) > 0);
}

export function escapeHtml(value) {
  return String(value || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function formatQty(n) {
  const num = Number(n);
  if (!Number.isFinite(num)) return "0";
  const rounded = Math.round(num * 100) / 100;
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function formatDate(iso) {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
  return parts ? `${parts[3]}/${parts[2]}/${parts[1]}` : "";
}

export function parseQtyToken(token) {
  const t = String(token || "").replace(",", ".");
  if (t === "1/2" || t === "½") return 0.5;
  if (t === "1/4" || t === "¼") return 0.25;
  if (t === "3/4" || t === "¾") return 0.75;
  const n = Number(t);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function parseShopInput(raw) {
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

export function plannedBuy(item) {
  const n = Number(item.buyQty);
  if (n > 0) return n;
  if (trackingOf(item) === "cuenta") {
    const need = Number(item.minQty || 1);
    const have = Number(item.qty || 0);
    return Math.max(1, need - have);
  }
  return 1;
}

/** El identificador va dentro del HTML: solo letras, números y guiones, para que nadie inyecte código. */
export function safeId(id) {
  return String(id ?? "").replace(/[^\w-]/g, "").slice(0, 64) || "sin-id";
}

export function normalizeItem(item) {
  const tracking = trackingOf(item);
  const qty = tracking === "hay" ? (Number(item.qty) > 0 ? 1 : 0) : Number(item.qty || 0);
  const zone = zoneOf(item);
  return {
    ...item,
    id: safeId(item.id),
    name: String(item.name || "Producto").slice(0, 80),
    expiry: /^\d{4}-\d{2}-\d{2}$/.test(item.expiry || "") ? item.expiry : "",
    tracking,
    qty,
    zone,
    buyFlex: Boolean(item.buyFlex),
    buyUnit: canonicalUnit(item.buyUnit) || item.buyUnit || "",
    unit: item.unit === "hay" ? "hay" : canonicalUnit(item.unit) || item.unit || "pzas",
  };
}

