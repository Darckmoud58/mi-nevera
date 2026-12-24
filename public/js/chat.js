import { getAccessToken } from "./cloud.js";
import { escapeHtml } from "./catalogo.js";
import { suggestRecipes } from "./cocina.js";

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
    const token = await getAccessToken();
    if (!token) {
      wait.classList.remove("busy");
      wait.textContent = "Sin cuenta puedo sugerir recetas con lo que hay. Para platicar de lo demás, entren desde Hogar.";
      addRecipeCards(suggestRecipes(ctx.items(), 3, ctx.tastes()));
      return;
    }
    const res = await fetch("/api/ayuda", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        question,
        items: ctx.items(),
        tastes: ctx.tastes(),
        history: chatHistory.slice(-12),
      }),
    });
    const data = await res.json();
    const reply = data.reply || data.error || "Ahora mismo no pude responder. Intenta de nuevo.";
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

