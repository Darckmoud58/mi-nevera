/** Lo que Jarvis sabe contestar sin IA. Lo usan el teléfono y el servidor. */
import { daysUntil, foldText, inStock } from "./catalogo.js";
import { ALLERGIES, INGREDIENTS, ingredientOf, recipeFilter, suggestRecipes } from "./cocina.js";

const JOKES = [
  "¿Qué le dijo el refri al yogurt? «Contigo todo es más fresco».",
  "¿Por qué la cebolla no juega a las escondidas? Porque siempre hace llorar al que la encuentra.",
  "¿Qué hace una abeja en el gimnasio? ¡Zum-ba!",
  "¿Cuál es el colmo de un panadero? Que lo dejen con las manos en la masa.",
];

const clean = (text) => foldText(text).replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const names = (list) => list.map((i) => i.name).join(", ");
const FILLER = new Set("hay tenemos tengo tienen queda quedan en la el los las un una de del casa nevera refri alacena algo mas todavia aun ya que cuanto cuanta cuantos cuantas para hoy si no y o me nos".split(" "));

export const wantsRecipes = (question) =>
  /receta|cocin|almorz|almuerz|cenar|\bceno\b|\bcena\b|desayun|prepar|platillo|hacer de comer|antoja|\bcomer\b|\bcomemos\b|\bcomida\b|\bmenu\b/.test(clean(question));

/** Contesta del inventario. Devuelve null si la pregunta necesita IA. */
export function localReply(question, items = []) {
  const q = clean(question);
  const good = items.filter((i) => inStock(i) && !(daysUntil(i.expiry) < 0 && i.expiry));
  const old = items.filter((i) => inStock(i) && i.expiry && daysUntil(i.expiry) < 0);
  const soon = items.filter((i) => inStock(i) && i.expiry && daysUntil(i.expiry) >= 0 && daysUntil(i.expiry) <= 3);

  if (/chiste|hazme reir/.test(q)) return JOKES[Math.floor(Math.random() * JOKES.length)];
  if (/caduc|tirar|vence|echar a perder|pasado/.test(q)) {
    if (!old.length && !soon.length) return "Hoy no veo nada caducado ni por caducar en lo que tienen registrado.";
    return [old.length ? `Ya caducó: ${names(old)}. Mejor no usarlo.` : "", soon.length ? `Úsenlo pronto: ${names(soon)}.` : ""].filter(Boolean).join("\n");
  }
  if (/que (falta|compr|hace falta)|lista de(l)? (compras|super)/.test(q)) {
    const out = items.filter((i) => !inStock(i));
    return out.length ? `Falta: ${names(out)}. Está en Compras.` : "No hay nada pendiente en Compras.";
  }
  if (wantsRecipes(question)) return null;
  if (/que (hay|tenemos|tengo|queda)|inventario/.test(q)) {
    return good.length ? `En casa hay: ${names(good)}.` : "Todavía no hay productos registrados. Toquen Registrar para empezar.";
  }
  if (/^(y )?(hay|tenemos|tengo|queda|quedan)\b|^cuant[oa]s? .*\b(hay|tenemos|tengo|quedan?)\b/.test(q)) {
    const words = q.split(" ").filter((w) => w.length > 1 && !FILLER.has(w));
    if (!words.length) return null;
    const term = words.join(" ");
    const ing = ingredientOf(term);
    const stem = term.replace(/(es|s)$/, "");
    const hits = items.filter((i) => (ing && ingredientOf(i.name)?.id === ing.id) || ` ${clean(i.name)}`.includes(` ${stem}`));
    if (!hits.length) return `No veo ${term} en lo que tienen registrado.`;
    return hits
      .map((i) => {
        if (!inStock(i)) return `${i.name}: no hay.`;
        if (old.includes(i)) return `${i.name}: hay, pero ya caducó. Mejor no usarlo.`;
        const qty = i.unit && i.unit !== "hay" && i.tracking !== "hay" ? ` (${i.qty} ${i.unit})` : "";
        return `${i.name}: sí hay${qty}${i.location ? `, en ${i.location.toLowerCase()}` : ""}.`;
      })
      .join("\n");
  }
  return null;
}

/** Alimentos a evitar que aparecen en un texto. */
export function forbiddenIn(text, tastes = {}) {
  const avoid = tastes.avoid || "";
  const allergies = tastes.allergies || [];
  if (!allergies.length && !avoid.trim()) return [];
  const { banned } = recipeFilter({ allergies, avoid });
  const words = new Set();
  for (const id of banned) if (INGREDIENTS[id]) [INGREDIENTS[id].label, ...INGREDIENTS[id].aliases].forEach((w) => words.add(clean(w)));
  for (const a of ALLERGIES) if (allergies.includes(a.id)) a.words.split(",").forEach((w) => words.add(clean(w)));
  avoid.split(/[,;\n]| y /).forEach((w) => words.add(clean(w)));
  // "sin huevo" o "no puedo sugerir huevo" no es un problema. Se mira frase por frase.
  const safe = String(text)
    .split(/[\n.;!?]+/)
    .filter((part) => !/\b(prohibid|evit|alergi|no puedo|no pueden|no lleva|no contiene|no us|en lugar de|en vez de)/.test(clean(part)));
  const body = ` ${clean(safe.join(" | "))} `.replace(/ sin (usar |agregar |nada de )?\S+/g, " ");
  const hits = [...words].filter((w) => w.length > 2 && new RegExp(` ${w}(s|es)? `).test(body));
  return hits.filter((w) => !hits.some((x) => x !== w && w.startsWith(x)));
}

/** Respuesta completa sin IA: texto y recetas de la casa. */
export function answerHere(question, items, tastes) {
  const reply = localReply(question, items);
  if (reply) return { reply, recipes: [] };
  if (wantsRecipes(question)) {
    const recipes = suggestRecipes(items, 3, tastes);
    if (recipes.length) return { reply: items.some(inStock) ? "Con lo que hay en casa, esto es lo más cercano:" : "Aún no hay productos registrados. Estas son fáciles:", recipes };
  }
  return null;
}
