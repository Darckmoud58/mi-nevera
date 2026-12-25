import { getAccessToken } from "./cloud.js";
import { escapeHtml } from "./catalogo.js";
import { answerHere } from "./jarvis.js";

const $ = (id) => document.getElementById(id);
/** Lo que Jarvis necesita de la app: items(), putOnShopList(), save(), ctx.toast(). */
let ctx = null;

const CHAT_CHIPS = ["¿Qué puedo cocinar hoy?", "¿Qué ya caducó?", "Cuéntame un chiste", "¿Hay leche?"];
const chatHistory = [];

export function bindChat(context) {
  ctx = context;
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
    .replace(/^#{1,4}\s+(.+)$/gm, "**$1**")
    .trim();
  const escaped = escapeHtml(cleaned).replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>").replace(/\*\*/g, "");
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
    const ol = line.match(/^\s*(\d+)\.\s+(.+)/);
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
      out.push(`<li value="${Number(ol[1])}">${ol[2]}</li>`);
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
        <p class="recipe-meta">${escapeHtml(recipe.time || "fácil")}${recipe.steps?.length ? "" : ` · ${escapeHtml(recipe.how || "")}`}</p>
        ${have.length ? `<p>Ya hay: ${escapeHtml(have.join(", "))}</p>` : `<p>Hoy no tienes estos ingredientes.</p>`}
        ${missing.length ? `<p>Faltaría: <strong>${escapeHtml(missing.join(", "))}</strong></p>` : `<p>No falta nada.</p>`}
        ${recipe.steps?.length ? `<details><summary>Ver receta</summary><ol>${recipe.steps.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ol></details>` : ""}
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
        ctx.toast(`Perfecto: ${recipe} sale con lo de hoy`);
        addBubble("jarvis", `Órale. ${recipe} sale con lo que ya hay. Cuando la hagas, tacha lo que se acabe.`);
        return;
      }
      let added = 0;
      for (const name of missing) {
        if (await ctx.putOnShopList(name, { quiet: true })) added += 1;
      }
      await ctx.save();
      ctx.toast(added ? `${added} ingrediente(s) a compras` : "Ya estaban en la lista");
      addBubble("jarvis", `Listo: para ${recipe} anoté ${missing.join(", ")} en Compras. ¿Las traemos del súper?`);
      btn.disabled = true;
      btn.textContent = "Anotado en compras";
    });
  });
  $("chatLog").scrollTop = $("chatLog").scrollHeight;
}

let busy = false;

async function onChatSubmit(event) {
  event.preventDefault();
  const question = $("chatInput").value.trim();
  if (!question || busy) return;
  busy = true;
  $("chatInput").value = "";
  const mine = addBubble("me", question);
  const wait = addBubble("jarvis busy", "Déjame ver…");
  $("chatSend").disabled = true;
  const show = (text) => {
    wait.classList.remove("busy");
    wait.innerHTML = formatChatHtml(text);
  };
  try {
    const token = await getAccessToken().catch(() => "");
    const res = await fetch("/api/ayuda", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      signal: AbortSignal.timeout(55000),
      body: JSON.stringify({
        question,
        items: ctx.items().map(({ name, category, qty, unit, tracking, expiry, location, zone, minQty }) => ({ name, category, qty, unit, tracking, expiry, location, zone, minQty })),
        tastes: ctx.tastes(),
        context: ctx.menuContext(),
        history: chatHistory.slice(-10),
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.reply) throw new Error(data.error || "sin respuesta");
    show(data.reply);
    addRecipeCards(data.recipes);
    chatHistory.push({ role: "user", content: question }, { role: "jarvis", content: data.reply });
  } catch {
    const here = answerHere(question, ctx.items(), ctx.tastes());
    show(here ? here.reply : navigator.onLine === false ? "No hay internet. Sin conexión puedo decirles qué hay, qué caduca y sugerir recetas." : "No pude responder esta vez. Intenten de nuevo en un minuto.");
    addRecipeCards(here?.recipes);
  } finally {
    busy = false;
    $("chatSend").disabled = false;
    // La respuesta se lee desde el principio, no desde el final.
    const log = $("chatLog");
    log.scrollTop += mine.getBoundingClientRect().top - log.getBoundingClientRect().top - 12;
  }
}
