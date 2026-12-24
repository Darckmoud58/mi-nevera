import { ALLERGIES, ALL_PROTEINS, suggestRecipes } from "../../public/js/cocina.js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../../public/js/config.js";

const cors = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "no-store",
};

function todayISO() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(new Date());
}

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const a = new Date(`${todayISO()}T00:00:00`);
  const b = new Date(`${dateStr}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

function fold(text) {
  return String(text || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function snapshot(items) {
  return (items || []).slice(0, 120).map((item) => {
    const qty = Number(item.qty || 0);
    const days = daysUntil(item.expiry);
    let estado = qty > 0 ? "hay" : "no hay";
    if (qty > 0 && days !== null && days < 0) estado = "caduco";
    else if (qty > 0 && days !== null && days <= 3) estado = "por caducar";
    return {
      nombre: item.name,
      categoria: item.category,
      hay: qty > 0,
      cantidad: qty,
      unidad: item.unit || "",
      caducidad: item.expiry || "",
      dias: days,
      estado,
      ubicacion: item.location || "",
      zona: item.zone === "alacena" ? "alacena" : "nevera",
    };
  });
}

function usable(items) {
  return items.filter((i) => i.hay && i.estado !== "caduco");
}

function wantsRecipes(q) {
  return /receta|cocin|facil|almorz|cenar|desayun|prepar|enchilada|comida|que como|platillo|menu|cocinar|hacer de comer|que se te antoja/.test(q);
}

function normalizeRecipes(list) {
  if (!Array.isArray(list)) return [];
  return list.slice(0, 4).map((recipe, index) => ({
    id: String(recipe.id || `r-${index}`).slice(0, 60),
    name: String(recipe.name || "Receta").slice(0, 80),
    time: String(recipe.time || "fácil").slice(0, 40),
    how: String(recipe.how || "").slice(0, 280),
    have: Array.isArray(recipe.have) ? recipe.have.map((x) => String(x).slice(0, 40)).slice(0, 8) : [],
    missing: Array.isArray(recipe.missing) ? recipe.missing.map((x) => String(x).slice(0, 40)).slice(0, 8) : [],
  }));
}

function parseAi(text) {
  const raw = String(text || "").trim();
  const block = raw.match(/<!--RECIPES\s*([\s\S]*?)-->/i);
  if (block) {
    const reply = raw.replace(block[0], "").trim();
    try {
      return { reply, recipes: normalizeRecipes(JSON.parse(block[1])) };
    } catch {
      return { reply, recipes: [] };
    }
  }
  const fence = raw.match(/```json\s*([\s\S]*?)```/i);
  if (fence) {
    try {
      const data = JSON.parse(fence[1]);
      if (data && (data.reply || data.recipes)) {
        return {
          reply: String(data.reply || raw.replace(fence[0], "").trim()),
          recipes: normalizeRecipes(data.recipes),
        };
      }
    } catch {
      /* texto plano */
    }
  }
  return { reply: raw, recipes: [] };
}

function completionsUrl(base) {
  const b = String(base || "").replace(/\/$/, "");
  if (!b) return "https://api.openai.com/v1/chat/completions";
  if (b.endsWith("/chat/completions")) return b;
  if (b.endsWith("/v1")) return `${b}/chat/completions`;
  return `${b}/v1/chat/completions`;
}

async function chatOpenAI({ url, key, model, messages, extraHeaders = {} }) {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
      ...extraHeaders,
    },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      max_tokens: 1600,
      messages,
    }),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${raw.slice(0, 240)}`);
  const data = JSON.parse(raw);
  const text = data?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("sin texto");
  return text;
}

async function tryOpenAIModels(url, key, messages, extraHeaders) {
  const preferred = process.env.AI_MODEL;
  const models = [...new Set([preferred, "gpt-4o-mini", "gpt-5-mini", "gpt-4.1-mini", "openai/gpt-4o-mini"].filter(Boolean))];
  let last;
  for (const model of models) {
    try {
      return await chatOpenAI({ url, key, model, messages, extraHeaders });
    } catch (error) {
      last = error;
      if (!/404|400|model|not found|invalid/i.test(String(error.message))) throw error;
    }
  }
  throw last || new Error("sin modelo");
}

async function chatGemini({ base, key, messages }) {
  const preferred = process.env.AI_MODEL;
  const models = [...new Set([preferred, "gemini-2.0-flash", "gemini-2.5-flash", "gemini-flash-latest"].filter(Boolean))];
  const system = messages.find((m) => m.role === "system")?.content || "";
  const contents = messages
    .filter((m) => m.role !== "system")
    .map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    }));
  let last = "sin modelo";
  for (const model of models) {
    try {
      const text = await geminiComplete({ base, key, model, system, contents });
      if (text) return text;
      last = "sin texto";
    } catch (error) {
      last = String(error.message || error);
    }
  }
  throw new Error(last);
}

function geminiText(data) {
  const candidate = data?.candidates?.[0] || {};
  const parts = candidate.content?.parts || [];
  const text = parts
    .filter((part) => part && part.text && !part.thought)
    .map((part) => part.text)
    .join("")
    .trim();
  return { text, finishReason: candidate.finishReason || "" };
}

function looksCut(text, finishReason) {
  if (finishReason === "MAX_TOKENS") return true;
  const t = String(text || "").trim();
  if (!t) return true;
  if (/\*\*$/.test(t) || /[:(\-–,]$/.test(t)) return true;
  if ((t.match(/\*\*/g) || []).length % 2 === 1) return true;
  if (t.length < 220 && /receta|espagueti|boloñesa|ingrediente|prepara/i.test(t)) return true;
  return false;
}

async function geminiOnce({ base, key, model, system, contents }) {
  const generationConfig = {
    temperature: 0.5,
    maxOutputTokens: 4096,
  };
  if (/2\.5|2-5/.test(model)) {
    generationConfig.thinkingConfig = { thinkingBudget: 0 };
  }
  const res = await fetch(`${String(base).replace(/\/$/, "")}/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": key,
    },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig,
    }),
  });
  const raw = await res.text();
  if (!res.ok) throw new Error(`${res.status} ${raw.slice(0, 220)}`);
  return geminiText(JSON.parse(raw));
}

async function geminiComplete({ base, key, model, system, contents }) {
  let { text, finishReason } = await geminiOnce({ base, key, model, system, contents });
  if (text && looksCut(text, finishReason)) {
    const cont = await geminiOnce({
      base,
      key,
      model,
      system,
      contents: [
        ...contents,
        { role: "model", parts: [{ text }] },
        {
          role: "user",
          parts: [
            {
              text: "Se cortó. Continúa exactamente donde te quedaste. Completa ingredientes y pasos. No repitas lo ya escrito. Termina la receta.",
            },
          ],
        },
      ],
    });
    if (cont.text) text = `${text.trim()}\n\n${cont.text.trim()}`;
  }
  if (!text) throw new Error("sin texto");
  return text;
}

async function askModel(messages) {
  const attempts = [];

  const geminiKey = process.env.GEMINI_API_KEY;
  const geminiBase = process.env.GOOGLE_GEMINI_BASE_URL || "https://generativelanguage.googleapis.com";
  if (geminiKey) {
    attempts.push(() => chatGemini({ base: geminiBase, key: geminiKey, messages }));
  }

  const groq = process.env.GROQ_API_KEY;
  if (groq) {
    attempts.push(() =>
      chatOpenAI({
        url: "https://api.groq.com/openai/v1/chat/completions",
        key: groq,
        model: process.env.AI_MODEL || "llama-3.1-8b-instant",
        messages,
      })
    );
  }

  const gatewayKey = process.env.NETLIFY_AI_GATEWAY_KEY;
  const gatewayBase = process.env.NETLIFY_AI_GATEWAY_BASE_URL;
  if (gatewayKey && gatewayBase) {
    attempts.push(() => tryOpenAIModels(completionsUrl(gatewayBase), gatewayKey, messages));
  }

  const openaiKey = process.env.OPENAI_API_KEY;
  const openaiBase = process.env.OPENAI_BASE_URL;
  if (openaiKey && openaiBase) {
    const url = completionsUrl(openaiBase);
    const already = gatewayBase && completionsUrl(gatewayBase) === url && openaiKey === gatewayKey;
    if (!already) attempts.push(() => tryOpenAIModels(url, openaiKey, messages));
  } else if (openaiKey && !gatewayKey) {
    attempts.push(() => tryOpenAIModels(completionsUrl(openaiBase), openaiKey, messages));
  }

  const routerKey = process.env.OPENROUTER_API_KEY;
  const routerBase = process.env.OPENROUTER_BASE_URL;
  if (routerKey && routerBase) {
    attempts.push(() =>
      tryOpenAIModels(completionsUrl(routerBase).replace(/\/v1\/v1\//, "/v1/"), routerKey, messages)
    );
  }

  let lastError = "sin proveedor";
  for (const run of attempts) {
    try {
      const text = await run();
      if (text) return text;
    } catch (error) {
      lastError = String(error.message || error);
    }
  }
  throw new Error(lastError);
}

function localFridge(question, items) {
  const q = fold(question);
  const hay = usable(items);
  const caducos = items.filter((i) => i.estado === "caduco");
  const pronto = items.filter((i) => i.estado === "por caducar");
  const names = (list) => list.map((i) => i.nombre).join(", ");

  if (/caduc|tirar|vence|pasad/.test(q)) {
    if (!caducos.length && !pronto.length) return "Hoy no veo nada caducado en el registro.";
    return [caducos.length ? `Ya no conviene: ${names(caducos)}.` : "", pronto.length ? `Úsalo pronto: ${names(pronto)}.` : ""].join(" ").trim();
  }
  if (/que hay|inventario|que tenemos/.test(q)) {
    return hay.length ? `En la nevera hay: ${names(hay)}.` : "En el registro no hay productos vigentes.";
  }
  if (/hay |tenemos |queda /.test(q)) {
    const words = q.split(/\s+/).filter((w) => w.length > 3);
    const hits = items.filter((i) => words.some((w) => fold(i.nombre).includes(w)));
    if (hits.length) {
      return hits
        .map((i) => {
          if (i.estado === "caduco") return `${i.nombre}: mejor no, ya caducó.`;
          if (!i.hay) return `${i.nombre}: no hay.`;
          return `${i.nombre}: sí hay, en ${i.ubicacion || "la nevera"}.`;
        })
        .join(" ");
    }
  }
  return null;
}

/** Alergias y gustos del hogar, validados: solo valores conocidos y texto corto. */
function readTastes(raw) {
  const list = (value, known) => (Array.isArray(value) ? value.filter((x) => known.includes(x)) : []);
  const proteins = list(raw?.proteins, ALL_PROTEINS);
  return {
    allergies: list(raw?.allergies, ALLERGIES.map((a) => a.id)),
    avoid: String(raw?.avoid || "").replace(/[^\p{L}\d ,.]/gu, " ").slice(0, 160),
    proteins: proteins.length ? proteins : ALL_PROTEINS,
  };
}

function safetyPrompt(tastes) {
  const names = ALLERGIES.filter((a) => tastes.allergies.includes(a.id)).map((a) => a.name);
  if (!names.length && !tastes.avoid.trim()) return "";
  return `REGLA DE SEGURIDAD: en este hogar hay alergias o alimentos que evitar: ${[...names, tastes.avoid].filter(Boolean).join(", ")}. Nunca sugieras recetas, ingredientes ni sustitutos que los contengan. Recuerda revisar etiquetas.\n\n`;
}

function systemPrompt(items, tastes) {
  return `${safetyPrompt(tastes)}Eres Jarvis, el asistente de la nevera de esta casa. Español mexicano, cálido, claro.
Hablas con toda la familia. NUNCA uses nombres propios (ni Mario ni ningún otro) salvo que la persona se presente en el mensaje.
Di "en casa", "ustedes", "la nevera". No saludes como si hablaras con una sola persona.

Formato OBLIGATORIO. El chat sí respeta saltos de línea y listas:
- Párrafos cortos, cada uno en su línea.
- Títulos en **negrita**, solos en una línea.
- Listas con un ítem por línea, empezando con "- ".
- Pasos con "1. " "2. " cada uno en su línea.
Nunca escribas una receta en un solo párrafo. Nunca uses asteriscos sueltos en medio del renglón como si fueran viñetas.
Termina siempre la receta: ingredientes, pasos y un cierre. No te quedes a media frase ni a medias negritas.

Puedes responder de todo: nevera, recetas, compras, matemáticas, cultura, organización, bromas, lo cotidiano.

Tienes el inventario actual. NUNCA inventes que un producto está en la nevera si no aparece. Si caducó, avisa y no lo uses para cocinar. Si no hay, dilo y ofrece anotarlo en compras.

Si sugieres recetas, di qué ya hay y qué faltaría. Máximo 2 recetas concretas y COMPLETAS. Primero escribe toda la receta para la familia. Solo al final, si ya terminaste, puedes agregar este bloque:

<!--RECIPES
[{"id":"slug","name":"Nombre","time":"15 min","how":"pasos cortos","have":["lo que sí hay"],"missing":["lo que falta"]}]
-->

Si no hay recetas, no pongas ese bloque.
No des consejos médicos ni ayuda ilegal.
Inventario:
${JSON.stringify(items).slice(0, 7000)}`;
}

/** Quién pregunta. Sin sesión válida no se gasta la cuota de IA. */
async function whoAsks(req) {
  const token = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return null;
  const url = process.env.SUPABASE_URL || SUPABASE_URL;
  const apikey = process.env.SUPABASE_ANON_KEY || SUPABASE_ANON_KEY;
  const res = await fetch(`${url}/auth/v1/user`, { headers: { apikey, Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(8000) });
  if (!res.ok) return null;
  const user = await res.json();
  return user?.id ? { id: user.id, token, url, apikey } : null;
}

const recent = new Map();

/** Límite corto en memoria y límite diario en la base (patch-menu-precios.sql). */
async function withinLimit(user) {
  const now = Date.now();
  const hits = (recent.get(user.id) || []).filter((t) => now - t < 600000);
  if (hits.length >= 20) return false;
  recent.set(user.id, [...hits, now]);
  if (recent.size > 5000) recent.clear();
  const res = await fetch(`${user.url}/rest/v1/rpc/use_ai_quota`, {
    method: "POST",
    headers: { apikey: user.apikey, Authorization: `Bearer ${user.token}`, "Content-Type": "application/json" },
    body: "{}",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  // Mientras la función no exista en Supabase, queda el límite corto.
  if (!res?.ok) return true;
  return (await res.json()) !== false;
}

export default async (req) => {
  if (req.method === "GET") {
    return new Response(
      JSON.stringify({
        ok: true,
        ia: Boolean(
          process.env.NETLIFY_AI_GATEWAY_KEY ||
            process.env.OPENAI_API_KEY ||
            process.env.GROQ_API_KEY ||
            process.env.GEMINI_API_KEY ||
            process.env.OPENROUTER_API_KEY
        ),
      }),
      { headers: cors }
    );
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Método no permitido" }), { status: 405, headers: cors });
  }

  if (Number(req.headers.get("content-length")) > 300000) {
    return new Response(JSON.stringify({ error: "La consulta es demasiado grande." }), { status: 413, headers: cors });
  }
  try {
    const user = await whoAsks(req).catch(() => undefined);
    if (user === undefined) {
      return new Response(JSON.stringify({ error: "El servidor de cuentas no responde. Intenta más tarde." }), { status: 503, headers: cors });
    }
    if (!user) {
      return new Response(JSON.stringify({ error: "Entra a tu cuenta para platicar con Jarvis." }), { status: 401, headers: cors });
    }
    if (!(await withinLimit(user))) {
      return new Response(JSON.stringify({ error: "Ya fueron muchas preguntas por ahora. Intenta más tarde." }), { status: 429, headers: cors });
    }
    const body = await req.json();
    const question = String(body.question || "").trim().slice(0, 1200);
    if (!question) {
      return new Response(JSON.stringify({ error: "Falta la pregunta" }), { status: 400, headers: cors });
    }
    const items = snapshot(Array.isArray(body.items) ? body.items : []);
    const tastes = readTastes(body.tastes);
    const history = Array.isArray(body.history) ? body.history.slice(-12) : [];
    const messages = [
      { role: "system", content: systemPrompt(items, tastes) },
      ...history
        .filter((m) => m && m.role && m.content)
        .map((m) => ({
          role: m.role === "jarvis" || m.role === "assistant" ? "assistant" : "user",
          content: String(m.content).slice(0, 800),
        })),
      { role: "user", content: question },
    ];

    try {
      const parsed = parseAi(await askModel(messages));
      let recipes = parsed.recipes;
      if (!recipes.length && wantsRecipes(fold(question))) {
        recipes = suggestRecipes(body.items, 3, tastes);
      }
      return new Response(JSON.stringify({ reply: parsed.reply, source: "ia", recipes }), { headers: cors });
    } catch {
      const fridge = localFridge(question, items);
      const recipes = wantsRecipes(fold(question)) ? suggestRecipes(Array.isArray(body.items) ? body.items : [], 3, tastes) : [];
      const reply = recipes.length
        ? "Con lo que hay en casa, esto es lo más cercano:"
        : fridge || "Ahora no tengo conexión con la IA. Puedo ayudar con recetas, qué hay en casa y qué caduca.";
      return new Response(JSON.stringify({ reply, source: "casa", recipes }), { headers: cors });
    }
  } catch (error) {
    console.error("ayuda", error);
    return new Response(JSON.stringify({ error: "No pude responder" }), {
      status: 500,
      headers: cors,
    });
  }
};

export const config = {
  path: "/api/ayuda",
};
