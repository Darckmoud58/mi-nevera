import assert from "node:assert/strict";
import test from "node:test";
import { answerHere, forbiddenIn, localReply, wantsRecipes } from "../public/js/jarvis.js";
import { addDays } from "../public/js/cocina.js";
import { todayISO } from "../public/js/catalogo.js";

const items = [
  { name: "Leche Lala", qty: 1, unit: "l", tracking: "hay", location: "Puerta" },
  { name: "Huevos", qty: 6, unit: "pzas", tracking: "cuenta", minQty: 1, location: "Puerta" },
  { name: "Crema", qty: 1, unit: "pzas", tracking: "hay", expiry: addDays(todayISO(), -2) },
  { name: "Arroz", qty: 0, unit: "kg", tracking: "cuenta" },
];

test("contesta del inventario sin IA", () => {
  assert.match(localReply("¿Hay leche?", items), /Leche Lala: sí hay/);
  assert.match(localReply("¿Cuántos huevos hay?", items), /6 pzas/);
  assert.match(localReply("¿hay crema?", items), /ya caducó/);
  assert.match(localReply("¿Hay arroz?", items), /no hay/);
  assert.match(localReply("¿Hay jamón?", items), /No veo jamon/);
  assert.match(localReply("¿Qué ya caducó?", items), /Crema/);
  assert.match(localReply("¿Qué hay?", items), /Leche Lala, Huevos/);
  for (const q of ["¿Cuánto es 25 por 4?", "¿Cuántos gramos tiene una taza de harina?", "¿Cómo quito una mancha de vino?", "¿Qué hay para cenar?", "¿Con qué sustituyo la leche?"]) assert.equal(localReply(q, items), null, q);
});

test("solo ofrece recetas cuando se piden", () => {
  assert.equal(wantsRecipes("¿Qué puedo cocinar hoy?"), true);
  assert.equal(answerHere("¿Cuál es la capital de Francia?", items, {}), null);
  assert.equal(answerHere("¿Qué cocino?", items, { allergies: ["huevo"] }).recipes.some((r) => /huevo/i.test(r.name)), false);
});

test("detecta lo que hay que evitar", () => {
  assert.deepEqual(forbiddenIn("Omelette con dos huevos", { allergies: ["huevo"] }), ["huevo"]);
  assert.deepEqual(forbiddenIn("Agrega kiwi", { avoid: "kiwi" }), ["kiwi"]);
  assert.deepEqual(forbiddenIn("Panqué sin huevo", { avoid: "huevo" }), []);
  const fish = { allergies: ["pescado"] };
  assert.deepEqual(forbiddenIn("Pasta sin usar pescado.", fish), []);
  assert.deepEqual(forbiddenIn("No puedo sugerirles pescado por la alergia.", fish), []);
  assert.deepEqual(forbiddenIn("No puedo darles camarón.\n- 500 g de pescado", fish), ["pescado"]);
  assert.deepEqual(forbiddenIn("Arroz blanco", { allergies: ["huevo"] }), []);
});

const ask = async (body, routes, env = { VERCEL: "1" }) => {
  const calls = [];
  const oldFetch = globalThis.fetch;
  Object.assign(process.env, env);
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    const key = Object.keys(routes).find((k) => String(url).includes(k));
    return key ? routes[key]() : new Response("x", { status: 500 });
  };
  try {
    const { default: handler } = await import("../netlify/functions/ayuda.mjs");
    const res = await handler(new Request("http://x/api/ayuda", { method: "POST", body: JSON.stringify(body), headers: { "x-real-ip": String(Math.random()), ...body.headers } }));
    return { data: await res.json(), calls };
  } finally {
    globalThis.fetch = oldFetch;
    for (const k of Object.keys(env)) delete process.env[k];
  }
};
const ok = (x) => () => Response.json(x);

test("Jarvis usa el relevo, no duplica la pregunta ni manda la sesión", async () => {
  const { data, calls } = await ask(
    { question: "¿Capital de Francia?", items, tastes: { allergies: ["huevo"] }, history: [{ role: "user", content: "hola" }, { role: "jarvis", content: "hola" }, { role: "user", content: "¿Capital de Francia?" }], headers: { authorization: "Bearer secreto" } },
    { "/auth/v1/user": ok({ id: "u1" }), use_ai_quota: ok(true), "netlify.app": ok({ source: "ia", reply: "París <!--RECIPES [", recipes: [] }) }
  );
  assert.equal(data.reply, "París");
  assert.equal(data.source, "ia");
  const relay = calls.find((c) => c.url.includes("netlify.app"));
  assert.match(relay.body.question, /REGLA DE SEGURIDAD.*Huevo/s);
  assert.equal(relay.body.history.filter((h) => /Francia/.test(h.content)).length, 0);
  assert.equal(JSON.stringify(relay).includes("secreto"), false);
});

test("avisa si la IA menciona un alérgeno y quita la tarjeta", async () => {
  const { data } = await ask(
    { question: "¿Qué ceno?", items: [], tastes: { allergies: ["huevo"] } },
    { quota_guest: ok(true), "netlify.app": ok({ source: "ia", reply: "Ingredientes: huevo", recipes: [{ name: "Huevo frito", have: [], missing: ["Huevo"] }] }) }
  );
  assert.match(data.reply, /Revisen esto/);
  assert.equal(data.recipes.length, 0);
});

test("sin cuota no gasta IA, y si la IA cae responde de casa", async () => {
  const none = await ask({ question: "¿Capital de Francia?", items }, { quota_guest: ok(false) });
  assert.equal(none.calls.some((c) => c.url.includes("netlify.app")), false);
  assert.match(none.data.reply, /sin cuenta/);
  const down = await ask({ question: "¿Qué cocino hoy?", items }, { quota_guest: ok(true) });
  assert.equal(down.data.source, "casa");
  assert.equal(down.data.recipes.length, 3);
});

test("no agrega recetas ajenas a la pregunta", async () => {
  const cards = [{ name: "Quesadillas", have: [], missing: ["Queso"] }, { name: "Tacos de papa", have: [], missing: ["Papa"] }];
  const wine = await ask({ question: "¿Cómo quito una mancha de vino?", items }, { quota_guest: ok(true), "netlify.app": ok({ source: "ia", reply: "Con sal.", recipes: cards }) });
  assert.equal(wine.data.recipes.length, 0);
  const menu = await ask({ question: "¿Qué toca comer mañana según el menú?", items }, { quota_guest: ok(true), "netlify.app": ok({ source: "ia", reply: "Arroz con pollo.", recipes: cards }) });
  assert.equal(menu.data.recipes.length, 0);
  const tacos = await ask({ question: "Dame una receta de tacos", items }, { quota_guest: ok(true), "netlify.app": ok({ source: "ia", reply: "**Tacos de papa** Ingredientes: papa", recipes: cards }) });
  assert.deepEqual(tacos.data.recipes.map((x) => x.name), ["Tacos de papa"]);
});

test("limpia el cierre y no manda historial a medias", async () => {
  const long = "Primera frase completa que explica algo de la cocina de esta casa. " + "palabra ".repeat(90);
  const { data, calls } = await ask(
    { question: "¿Capital de Francia?", items, history: [{ role: "user", content: "hola" }, { role: "jarvis", content: long }] },
    { quota_guest: ok(true), "netlify.app": ok({ source: "ia", reply: "París.\n\nFIN", recipes: [] }) }
  );
  assert.equal(data.reply, "París.");
  assert.equal(calls.at(-1).body.history.at(-1).content, "Primera frase completa que explica algo de la cocina de esta casa.");
});
