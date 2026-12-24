/**
 * Precios públicos de "Quién es Quién en los Precios" (Profeco).
 * Son precios de referencia que Profeco levanta en tiendas físicas; cada uno trae su fecha y sucursal.
 */
import { INGREDIENTS } from "../public/js/cocina.js";
import { CITIES } from "../public/js/ciudades.js";

const SOURCE = "https://qqp.profeco.gob.mx/api/precios";
const CHAINS = [
  [/^WAL-?MART/, "walmart"],
  [/^BODEGA AURRERA/, "aurrera"],
  [/SORIANA/, "soriana"],
];

/** ingrediente: [búsqueda, tipo de producto, nombre que sí, nombre que no, mínimo y máximo del envase]. */
const RULES = {
  huevo: ["huevo", /^HUEVO$/, /CON (12|18|30)/],
  jitomate: ["jitomate", /^JITOMATE$/, /SALADETT/, /SEGUNDA/],
  tomateverde: ["tomate", /^TOMATE$/, /VERDE/],
  cebolla: ["cebolla", /^CEBOLLA$/, /BLANCA/],
  ajo: ["ajo", /^AJO$/, /1 KG/],
  chile: ["chile fresco", /^CHILE FRESCO$/, /SERRANO|JALAPE/],
  poblano: ["chile fresco", /^CHILE FRESCO$/, /POBLANO/],
  cilantro: ["cilantro", /^CILANTRO$/],
  papa: ["papa", /^PAPA$/],
  zanahoria: ["zanahoria", /^ZANAHORIA$/],
  calabacita: ["calabaza", /^CALABAZA$/, /ITALIANA|JAPONESA/],
  nopal: ["nopal", /^NOPAL$/],
  champinon: ["champi", /^CHAMPI/, /1 KG|CHAROLA/],
  espinaca: ["espinaca", /^ESPINACA/],
  lechuga: ["lechuga", /^LECHUGA$/, /PZA|PIEZA/],
  pepino: ["pepino", /^PEPINO$/],
  aguacate: ["aguacate", /^AGUACATE$/],
  limon: ["limon", /^LIMON$/],
  platano: ["platano", /^PLATANO$/, /TABASCO|CHIAPAS/],
  manzana: ["manzana", /^MANZANA$/],
  elote: ["elote", /^ELOTE$/, /GRANO/, null, 200, 240],
  tortilla: ["tortilla", /^TORTILLA DE MAIZ$/, /1 KG/],
  tostada: ["tostada", /^TOSTADAS DE MAIZ$/, null, null, 200, 500],
  pan: ["pan de caja", /^PAN DE CAJA$/, /BLANCO|INTEGRAL/, /TOSTADO|MEDIA NOCHE|HAMBURGUESA/, 550, 750],
  bolillo: ["bolillo", /BOLILLO/, /PIEZA/],
  arroz: ["arroz", /^ARROZ$/, null, null, 800, 1000],
  frijol: ["frijol", /^FRIJOL$/, null, null, 800, 1000],
  lenteja: ["lenteja", /^LENTEJA$/, null, null, 400, 1000],
  espagueti: ["pasta para sopa", /^PASTA PARA SOPA$/, /SPAGHETT|ESPAGUET|SPAGUET/, null, 180, 250],
  sopa: ["pasta para sopa", /^PASTA PARA SOPA$/, /FIDEO|COD(O|ITO)/, null, 180, 250],
  avena: ["avena", /^AVENA$/, /HOJUELA|TRADICIONAL|3 MINUTOS/, /SEMOLA|ARANDANO|FRESA|CHOCOLATE|SABOR/, 300, 1000],
  harina: ["harina de trigo", /^HARINA DE TRIGO$/, null, null, 900, 1000],
  azucar: ["azucar", /^AZUCAR$/, /ESTANDAR/, null, 800, 2000],
  pollo: ["pierna con muslo", /^PIERNA CON MUSLO$/],
  pechuga: ["pechuga", /^PECHUGA$/, /SIN HUESO|FILETE/],
  molida: ["carne molida", /^CARNE MOLIDA$/, /RES|80\/20|SIRL/],
  bistec: ["bistec", /^BISTEC/, null, /CHULETA/],
  cerdo: ["chuleta", /^CHULETA$/, /NATURAL|FRESCA/, /AHUMAD/],
  jamon: ["jamon", /^JAMON$/, null, /SERRANO/, 200, 1000],
  chorizo: ["chorizo", /^CHORIZO$/],
  atun: ["atun", /^ATUN$/, /AGUA|ACEITE/, /SOYA|ENSALADA|BOLSA/, 130, 150],
  sardina: ["sardina", /^SARDINA$/, /TOMATE/, null, 400, 450],
  pescado: ["filete", /^(TILAPIA|BASA)$/, /FILETE/],
  queso: ["queso", /^QUESO (OAXACA|PANELA|CHIHUAHUA)$/, null, /IMITACION|VEGETAL/, 380, 1000],
  crema: ["crema", /^CREMA$/, null, /VEGETAL|CHANTILLY/, 400, 500],
  leche: ["leche", /^LECHE (ULTRA)?PASTEURIZADA$/, null, null, 1000, 1000],
  mantequilla: ["mantequilla", /^MANTEQUILLA$/, null, /MARGARINA/, 80, 100],
  yogurt: ["yoghurt", /^YOGHURT$/, /NATURAL/, null, 800, 1000],
  aceite: ["aceite", /^ACEITE$/, null, null, 750, 1000],
  mayonesa: ["mayonesa", /^MAYONESA$/, null, null, 340, 420],
  chipotle: ["chipotle", /^CHILES$/, /CHIPOTLE/, null, 180, 240],
  guajillo: ["guajillo", /^CHILE SECO$/, /GUAJILLO/],
};
/** Búsquedas extra cuando un ingrediente aparece con otro nombre. */
const EXTRA = { cerdo: ["pierna entera"], pescado: ["basa"] };
RULES.cerdo[1] = /^(CHULETA|PIERNA ENTERA\/PERNIL)$/;
RULES.cerdo[2] = /NATURAL|FRESCA|CERDO/;

const plain = (text) => String(text || "").toUpperCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();

/** Contenido del envase a partir del nombre: "BOLSA 900 GR." → 900 g. */
export function parseSize(name) {
  const text = plain(name);
  const eggs = text.match(/CON (12|18|30)\b/);
  if (eggs) return { size: Number(eggs[1]), unit: "pzas" };
  const m = text.match(/(\d+(?:\.\d+)?)\s*(KGS?|GRS?|G|LTS?|L|ML)\b/);
  if (m) {
    const n = Number(m[1]);
    if (/^KG/.test(m[2])) return { size: n * 1000, unit: "g" };
    if (/^G/.test(m[2])) return { size: n, unit: "g" };
    if (/^L/.test(m[2])) return { size: n * 1000, unit: "ml" };
    return { size: n, unit: "ml" };
  }
  if (/MANOJO/.test(text)) return { size: 1, unit: "manojo" };
  if (/\b(PZA|PIEZA)\b/.test(text)) return { size: 1, unit: "pzas" };
  return null;
}

const titled = (text) =>
  String(text || "")
    .replace(/,\s*S\/M\s*,/g, ",")
    .replace(/\s+/g, " ")
    .replace(/\s*,\s*(,\s*)*/g, ", ")
    .toLowerCase()
    .replace(/(^|[.]\s)(\p{L})/gu, (all) => all.toUpperCase())
    .slice(0, 110);

export function normalizeRow(row) {
  const store = CHAINS.find(([re]) => re.test(plain(row.cadena_comercial)))?.[1];
  const size = parseSize(row.producto);
  const price = Number(row.precio);
  if (!store || !size || !(price > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(row.fecha_observacion || "")) return null;
  return {
    store,
    product: titled(row.producto),
    price,
    ...size,
    // Lo que se vende por kilo se paga por lo que pese.
    loose: size.unit === "g" && size.size === 1000 && /S\/M|GRANEL/.test(plain(row.producto)),
    date: row.fecha_observacion,
    branch: String(row.establecimiento || "").slice(0, 80),
    raw: { type: plain(row.tipo_producto), name: plain(row.producto) },
  };
}

/** De todo lo encontrado, la opción más barata por kilo, litro o pieza en cada tienda. */
export function pickPrices(rows) {
  const all = rows.map(normalizeRow).filter(Boolean);
  const newest = all.reduce((d, r) => (r.date > d ? r.date : d), "");
  const limit = newest && new Date(Date.parse(`${newest}T12:00:00Z`) - 45 * 86400000).toISOString().slice(0, 10);
  const out = [];
  for (const [id, [, type, yes, no, min = 0, max = Infinity]] of Object.entries(RULES)) {
    const ing = INGREDIENTS[id];
    const best = {};
    for (const row of all) {
      if (row.date < limit || !type.test(row.raw.type) || (yes && !yes.test(row.raw.name)) || (no && no.test(row.raw.name))) continue;
      const size = row.unit === "manojo" ? ing.pack : row.size;
      const unit = row.unit === "manojo" ? ing.base : row.unit;
      const base = unit === "pzas" ? "pza" : unit;
      // Crema y mayonesa vienen en g o ml según la marca; para cocinar rinden igual.
      const fits = base === ing.base || (base !== "pza" && ing.base !== "pza");
      if (!fits || size < min || size > max) continue;
      const value = row.price / size;
      if (!best[row.store] || value < best[row.store].value) {
        const { raw, ...clean } = row;
        best[row.store] = { value, row: { ...clean, ing: id, size, unit: ing.base === "pza" ? "pzas" : ing.base } };
      }
    }
    for (const b of Object.values(best)) out.push(b.row);
  }
  return out;
}

async function query(city, term) {
  const url = `${SOURCE}?${new URLSearchParams({ clave_ciudad: city, busqueda: term })}`;
  const res = await fetch(url, { headers: { Accept: "application/json", "User-Agent": "MiNevera/2.2 (app familiar de cocina)" }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Profeco ${res.status}`);
  const data = await res.json();
  return Array.isArray(data?.data?.productos) ? data.data.productos : [];
}

export const TERMS = [...new Set([...Object.values(RULES).map((r) => r[0]), ...Object.values(EXTRA).flat()])];

/** Precios de todos los ingredientes de las recetas en una ciudad. */
export async function cityPrices(city) {
  const rows = [];
  const pending = [...TERMS];
  let failed = 0;
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      while (pending.length) {
        const term = pending.shift();
        try {
          rows.push(...(await query(city, term)));
        } catch {
          failed += 1;
        }
      }
    })
  );
  if (failed > TERMS.length / 2) throw new Error("Profeco no responde");
  return { rows: pickPrices(rows), failed };
}

/** Búsqueda libre: lo más barato de cada tienda para lo que se escriba. */
export async function searchProduct(city, term) {
  const words = plain(term).split(/\s+/);
  const seen = new Map();
  for (const row of (await query(city, words[0].toLowerCase())).map(normalizeRow).filter(Boolean)) {
    if (!words.every((w) => row.raw.name.includes(w.replace(/S$/, "")))) continue;
    const key = `${row.store}|${row.raw.name}`;
    if (!seen.has(key) || row.price < seen.get(key).price) {
      const { raw, ...clean } = row;
      seen.set(key, clean.unit === "manojo" ? { ...clean, unit: "pzas" } : clean);
    }
  }
  return [...seen.values()].sort((a, b) => a.price / a.size - b.price / b.size).slice(0, 40);
}

export const validCity = (id) => CITIES.some((c) => c.id === id);
