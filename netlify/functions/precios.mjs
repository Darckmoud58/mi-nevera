/** GET /api/precios?ciudad=1401 — ingredientes de las recetas. &producto=cloro — búsqueda libre. */
import { cityPrices, searchProduct, validCity } from "../../servidor/profeco.mjs";

const reply = (status, body, cache = "no-store") =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": cache } });

const hits = new Map();
/** Freno sencillo para búsquedas libres: 30 por dirección cada 10 minutos. */
function tooMany(req) {
  const who = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "?";
  const now = Date.now();
  const list = (hits.get(who) || []).filter((t) => now - t < 600000);
  if (hits.size > 5000) hits.clear();
  hits.set(who, [...list, now]);
  return list.length >= 30;
}

export default async (req) => {
  const params = new URL(req.url).searchParams;
  const city = params.get("ciudad") || "";
  const term = (params.get("producto") || "").trim();
  // Parámetros de más esquivarían la copia guardada y cargarían a Profeco sin necesidad.
  const allowed = [...params.keys()].every((k) => ["ciudad", "producto"].includes(k)) && params.getAll("ciudad").length === 1 && params.getAll("producto").length < 2;
  if (!validCity(city) || !allowed) return reply(400, { error: "Elige una ciudad de la lista" });
  if (params.has("producto") && !/^[\p{L}\d .%-]{3,40}$/u.test(term)) return reply(400, { error: "Escribe entre 3 y 40 letras" });
  if (term && tooMany(req)) return reply(429, { error: "Fueron muchas búsquedas seguidas. Espera unos minutos." });
  try {
    const found = term ? { rows: await searchProduct(city, term), failed: 0 } : await cityPrices(city);
    const body = { ciudad: city, fuente: "Profeco, Quién es Quién en los Precios", consultado: new Date().toISOString(), precios: found.rows };
    // Con fallas parciales se guarda poco tiempo, para reintentar pronto.
    const cache = found.failed || !found.rows.length ? "public, max-age=60, s-maxage=600" : "public, max-age=1800, s-maxage=43200, stale-while-revalidate=604800, stale-if-error=604800";
    return reply(200, body, cache);
  } catch (error) {
    console.error("precios", error);
    return reply(502, { error: "Profeco no respondió. Intenta en unos minutos." });
  }
};

export const config = { path: "/api/precios" };
