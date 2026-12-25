import { createHash } from "node:crypto";
import { ALLERGIES, ALL_PROTEINS, suggestRecipes } from "../../public/js/cocina.js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "../../public/js/config.js";
import { answerHere, forbiddenIn, localReply, wantsRecipes } from "../../public/js/jarvis.js";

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

function snapshot(items) {
  return [...(items || [])].filter((i) => i && i.name).sort((a, b) => (Number(b.qty) > 0) - (Number(a.qty) > 0)).slice(0, 120).map((item) => {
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
  // El bloque puede llegar sin cerrar si la respuesta se cortó: nunca se muestra.
  const block = raw.match(/<!--\s*RECIPES\s*([\s\S]*?)(?:-->|$)/i);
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
    signal: AbortSignal.timeout(20000),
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
  const models = [...new Set([process.env.AI_MODEL, "gpt-4o-mini", "gpt-4.1-mini"].filter(Boolean))];
  let last;
  for (const model of models) {
    try {
      return await chatOpenAI({ url, key, model, messages, extraHeaders });
    } catch (error) {
      last = error;
      if (!/^(400|404)/.test(String(error.message))) throw error;
    }
  }
  throw last || new Error("sin modelo");
}

async function chatGemini({ base, key, messages }) {
  const preferred = process.env.AI_MODEL;
  const models = [...new Set([preferred, "gemini-flash-latest", "gemini-2.5-flash", "gemini-flash-lite-latest"].filter(Boolean))];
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
      // Con la clave rechazada, otro modelo no lo arregla.
      if (/^(401|403)/.test(last)) break;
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
  if (/[:(\-–,]$/.test(t)) return true;
  if ((t.match(/\*\*/g) || []).length % 2 === 1) return true;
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
    signal: AbortSignal.timeout(20000),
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

const RELAY = "https://mi-nevera.netlify.app/api/ayuda";
/** En Vercel sin clave propia, la IA la pone la versión de Netlify del mismo hogar. */
const relayUrl = () => (process.env.VERCEL ? process.env.JARVIS_URL || RELAY : "");

/** Recorta en un punto: un texto a medias hace que la IA siga con el tema anterior. */
function wholeSentences(text, max) {
  if (text.length <= max) return text;
  const part = text.slice(0, max);
  const end = Math.max(part.lastIndexOf(". "), part.lastIndexOf(".\n"));
  return end > 60 ? part.slice(0, end + 1) : `${part.slice(0, part.lastIndexOf(" "))}.`;
}

async function chatRelay({ url, question, items, tastes, context, history }) {
  const rule = safetyPrompt(tastes).trim();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(27000),
    body: JSON.stringify({
      question: `${rule ? `${rule}\n\n` : ""}(Responde directo, sin saludar ni despedirte. Si después te piden continuar y ya habías terminado, contesta solo FIN.)\n${question}`.slice(0, 1200),
      items,
      history: [
        ...(context ? [{ role: "user", content: `Datos de la casa: ${context}`.slice(0, 800) }, { role: "assistant", content: "Entendido." }] : []),
        ...history.slice(-4).map((m) => ({ ...m, content: wholeSentences(m.content, 350) })),
      ],
    }),
  });
  if (!res.ok) throw new Error(`relevo ${res.status}`);
  const data = await res.json();
  // "casa" es su respuesta de emergencia: aquí hay una mejor.
  if (data.source !== "ia" || !data.reply) throw new Error("relevo sin IA");
  const own = parseAi(String(data.reply).replace(/\s*\bFIN\b[.*]*\s*(?=<!--|$)/g, ""));
  // Ese sitio agrega recetas genéricas: solo valen las que la respuesta menciona.
  const told = own.reply.toLowerCase();
  const recipes = normalizeRecipes(data.recipes).filter((x) => told.includes(x.name.toLowerCase()));
  return { reply: own.reply, recipes };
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

/** Turnos alternados. La pregunta actual va aparte. */
function readHistory(raw) {
  const out = [];
  for (const m of Array.isArray(raw) ? raw.slice(-12) : []) {
    if (!m || !m.content) continue;
    const role = m.role === "jarvis" || m.role === "assistant" ? "assistant" : "user";
    const turn = { role, content: String(m.content).slice(0, 800) };
    if (out.at(-1)?.role === role) out[out.length - 1] = turn;
    else out.push(turn);
  }
  if (out.at(-1)?.role === "user") out.pop();
  while (out[0]?.role === "assistant") out.shift();
  return out;
}

function safetyPrompt(tastes) {
  const names = ALLERGIES.filter((a) => tastes.allergies.includes(a.id)).map((a) => a.name);
  if (!names.length && !tastes.avoid.trim()) return "";
  return `REGLA DE SEGURIDAD: en este hogar hay alergias o alimentos que evitar: ${[...names, tastes.avoid].filter(Boolean).join(", ")}. Nunca sugieras recetas, ingredientes ni sustitutos que los contengan. Recuerda revisar etiquetas.\n\n`;
}

function systemPrompt(items, tastes, context) {
  return `${safetyPrompt(tastes)}Eres Jarvis, el asistente de la nevera de esta casa. Español mexicano, cálido, claro.
Hablas con toda la familia. NUNCA uses nombres propios (ni Mario ni ningún otro) salvo que la persona se presente en el mensaje.
Di "en casa", "ustedes", "la nevera". Responde directo, sin saludar ni despedirte en cada mensaje.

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
${context ? `Datos de la casa: ${context}\n` : ""}Inventario:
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

function tooFast(id, limit) {
  const now = Date.now();
  const hits = (recent.get(id) || []).filter((t) => now - t < 600000);
  if (hits.length >= limit) return true;
  if (recent.size > 5000) recent.clear();
  recent.set(id, [...hits, now]);
  return false;
}

/** Sin cuenta: pocas preguntas al día por conexión y un tope para todos. Si la base no responde, no se gasta IA. */
async function guestAllowed(req) {
  const ip = req.headers.get("x-real-ip") || (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || "sin-ip";
  const key = createHash("sha256").update(`mi-nevera:${todayISO()}:${ip}`).digest("hex").slice(0, 32);
  if (tooFast(key, 8)) return false;
  const apikey = process.env.SUPABASE_ANON_KEY || SUPABASE_ANON_KEY;
  const res = await fetch(`${process.env.SUPABASE_URL || SUPABASE_URL}/rest/v1/rpc/use_ai_quota_guest`, {
    method: "POST",
    headers: { apikey, "Content-Type": "application/json" },
    body: JSON.stringify({ p_key: key }),
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  return Boolean(res?.ok) && (await res.json()) === true;
}

/** Límite corto en memoria y límite diario en la base (patch-menu-precios.sql). */
async function withinLimit(user) {
  if (tooFast(user.id, 20)) return false;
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
            process.env.OPENROUTER_API_KEY ||
            relayUrl()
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
    const hasSession = Boolean(req.headers.get("authorization"));
    const user = hasSession ? await whoAsks(req).catch(() => null) : null;
    const body = await req.json();
    const question = String(body.question || "").trim().slice(0, 1200);
    if (!question) {
      return new Response(JSON.stringify({ error: "Falta la pregunta" }), { status: 400, headers: cors });
    }
    const raw = (Array.isArray(body.items) ? body.items : []).filter((i) => i && typeof i === "object" && i.name).slice(0, 400);
    const items = snapshot(raw);
    const tastes = readTastes(body.tastes);
    const context = `Hoy es ${todayISO()}. ${String(body.context || "").replace(/\s+/g, " ")}`.trim().slice(0, 740);
    const history = readHistory(body.history);
    const json = (data) => new Response(JSON.stringify(data), { headers: cors });
    const atHome = (why) => {
      const found = answerHere(question, raw, tastes);
      return json({ reply: found ? found.reply : why, source: "casa", recipes: found?.recipes || [] });
    };

    // Lo que está en el inventario no necesita IA.
    const known = localReply(question, raw);
    if (known && !/chiste/i.test(question)) return json({ reply: known, source: "casa", recipes: [] });

    const allowed = user ? await withinLimit(user) : await guestAllowed(req);
    if (!allowed) return atHome(user ? "Ya fueron muchas preguntas por hoy. Mañana seguimos platicando." : "Se acabaron las preguntas sin cuenta por hoy. Entren con su cuenta desde Hogar para seguir.");

    try {
      let answer = null;
      try {
        answer = parseAi(
          await askModel([
            { role: "system", content: systemPrompt(items, tastes, context) },
            ...history,
            { role: "user", content: question },
          ])
        );
      } catch (error) {
        const url = relayUrl();
        if (!url) throw error;
        answer = await chatRelay({ url, question, items: raw.slice(0, 120), tastes, context, history });
      }
      if (!answer.reply && !answer.recipes.length) throw new Error("respuesta vacía");
      let recipes = answer.recipes.filter((r) => !forbiddenIn([r.name, r.how, ...r.have, ...r.missing].join(" . "), tastes).length);
      // Tarjetas propias solo si la IA no escribió ya la receta.
      if (!recipes.length && wantsRecipes(question) && !/men[uú]|\btoca\b/i.test(question) && !/ingredientes/i.test(answer.reply)) recipes = suggestRecipes(raw, 3, tastes);
      const risky = forbiddenIn(answer.reply, tastes);
      const warning = risky.length ? `**Revisen esto:** la respuesta menciona ${risky.join(", ")}, que puede llevar algo que en casa piden evitar.\n\n` : "";
      return json({ reply: `${warning}${answer.reply || "Estas opciones les pueden gustar:"}`, source: "ia", recipes });
    } catch (error) {
      console.error("ayuda ia", String(error?.message || error).slice(0, 200));
      return atHome("La IA no respondió esta vez. Intenten de nuevo en un minuto.");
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
