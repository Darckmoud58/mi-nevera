/** Tarjeta de producto y estado vacío. */
import { trackingOf, zoneOf, zoneLabel, inFridge, qtyStep, statusOf, statusLabel, needsToss, kitchenNudge, escapeHtml, formatQty, formatDate } from "./catalogo.js";

export function itemCard(item, mode) {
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

export function emptyState(title, text) {
  return `<div class="empty"><h3>${title}</h3><p>${text}</p></div>`;
}

