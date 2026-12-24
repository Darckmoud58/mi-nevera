import { mergeDuplicateItems, normalizeItem } from "./catalogo.js";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./config.js";
import { clone, mergeById, mergeKitchen, normalizeKitchen } from "./unir.js";

const AUTH_OPTIONS = { persistSession: true, detectSessionInUrl: true, autoRefreshToken: true };
export const SERVER_DOWN = "El servidor de cuentas no responde. Puede estar en pausa o sin conexión. Mientras, puedes usar la app sin cuenta.";

let createClient = null;

/** El SDK se sirve desde nuestro dominio: se copia al publicar (npm run build). */
async function loadSdk() {
  if (createClient) return;
  if (!window.supabase?.createClient) {
    await new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = "./vendor/supabase.js";
      tag.onload = resolve;
      tag.onerror = () => {
        tag.remove();
        reject(new Error("No se pudo cargar el acceso. Revisa la conexión y vuelve a abrir la app."));
      };
      document.head.append(tag);
    });
  }
  createClient = window.supabase.createClient;
}

/** Falla de red o servidor caído, no un permiso negado. */
export function isOffline(error) {
  const text = `${error?.name || ""} ${error?.message || error || ""}`;
  return /failed to fetch|fetch failed|networkerror|load failed|AuthRetryableFetchError|timed? ?out|aborted/i.test(text);
}

/** Pregunta si el servidor de cuentas está vivo y si Google está activo. */
export async function authStatus() {
  try {
    const res = await fetch(`${config.url}/auth/v1/settings`, {
      headers: { apikey: config.anonKey },
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { up: false, google: false };
    const data = await res.json();
    return { up: true, google: Boolean(data?.external?.google) };
  } catch {
    return { up: false, google: false };
  }
}

const KEYS = "mi-nevera-supabase";
const HOUSE_KEY = "mi-nevera-hogar";
const HOUSE_COPY = "mi-nevera-hogar-copia";
const INVITE_KEY = "mi-nevera-invitacion";

let client = null;
let config = { url: "", anonKey: "" };
let session = null;
let household = null;
let members = [];
let role = "";

export function hasCloud() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}

export function isConfigured() {
  return Boolean(config.url && config.anonKey);
}

export function getSession() {
  return session;
}

export function getHousehold() {
  return household;
}

export function getMembers() {
  return members;
}

export function getRole() {
  return role;
}

export function canEdit() {
  return role === "owner" || role === "adult";
}

export function canInvite() {
  return role === "owner" || role === "adult";
}

function saveLocalConfig(next) {
  localStorage.setItem(KEYS, JSON.stringify(next));
}

export function readLocalConfig() {
  try {
    const local = JSON.parse(localStorage.getItem(KEYS) || "{}");
    if (local.url && local.anonKey) return local;
  } catch {
    /* ignore */
  }
  return { url: "", anonKey: "" };
}

async function resolveConfig() {
  try {
    const res = await fetch("/api/config", { headers: { Accept: "application/json" } });
    if (res.ok) {
      const data = await res.json();
      if (data.url && data.anonKey) return { url: String(data.url).trim(), anonKey: String(data.anonKey).trim() };
    }
  } catch {
    /* sin función o sin env */
  }
  if (SUPABASE_URL && SUPABASE_ANON_KEY) {
    return { url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY };
  }
  return readLocalConfig();
}

export async function saveConfig({ url, anonKey }) {
  const next = { url: String(url || "").trim().replace(/\/$/, ""), anonKey: String(anonKey || "").trim() };
  if (!next.url || !next.anonKey) throw new Error("Faltan la URL o la clave");
  saveLocalConfig(next);
  config = next;
  await loadSdk();
  client = createClient(config.url, config.anonKey, {
    auth: AUTH_OPTIONS,
  });
  const { data } = await client.auth.getSession();
  session = data.session || null;
  return true;
}

export async function initCloud() {
  config = await resolveConfig();
  if (!isConfigured()) {
    client = null;
    session = null;
    return { configured: false, session: null };
  }
  await loadSdk();
  if (!client) {
    client = createClient(config.url, config.anonKey, {
      auth: AUTH_OPTIONS,
    });
    client.auth.onAuthStateChange((_event, next) => {
      session = next;
    });
  }
  const { data, error } = await client.auth.getSession();
  session = data.session || null;
  return { configured: true, session, offline: Boolean(error && isOffline(error)) };
}

export function onAuth(callback) {
  if (!client) return () => {};
  const { data } = client.auth.onAuthStateChange((_event, next) => {
    session = next;
    callback(next);
  });
  return () => data.subscription.unsubscribe();
}

const returnUrl = () => `${location.origin}${location.pathname}`;

export async function signInEmail(email) {
  if (!client) throw new Error(SERVER_DOWN);
  const { error } = await client.auth.signInWithOtp({
    email: String(email || "").trim(),
    options: { emailRedirectTo: returnUrl(), shouldCreateUser: true },
  });
  if (error) throw error;
}

export async function signInGoogle() {
  if (!client) throw new Error(SERVER_DOWN);
  // Sin esta revisión, un servidor en pausa manda a una página de error del navegador.
  const status = await authStatus();
  if (!status.up) throw new Error(SERVER_DOWN);
  if (!status.google) throw new Error("Google no está activo en Supabase. Entra con el correo.");
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: returnUrl(), queryParams: { prompt: "select_account" } },
  });
  if (error) throw error;
}

export async function signOut() {
  household = null;
  members = [];
  role = "";
  inventoryDoc.reset();
  kitchenDoc.reset();
  localStorage.removeItem(HOUSE_COPY);
  localStorage.removeItem(HOUSE_KEY);
  // Solo este teléfono: "global" sacaba también a los demás aparatos.
  if (client) await client.auth.signOut({ scope: "local" });
  session = null;
}

/** La invitación se guarda antes de entrar: al volver de Google o del correo ya no viene en la dirección. */
export function rememberInvite() {
  const token = new URLSearchParams(location.search).get("invitar");
  if (!token) return;
  localStorage.setItem(INVITE_KEY, token);
  const url = new URL(location.href);
  url.searchParams.delete("invitar");
  history.replaceState(null, "", url.pathname + url.search + url.hash);
}

export const pendingInvite = () => localStorage.getItem(INVITE_KEY) || "";

/** Une la invitación pendiente. Devuelve un aviso si ya no sirve, sin impedir la entrada. */
export async function usePendingInvite() {
  const token = pendingInvite();
  if (!token || !client || !session) return "";
  const { data, error } = await client.rpc("accept_invite", { p_token: token });
  if (error && isOffline(error)) return "";
  localStorage.removeItem(INVITE_KEY);
  if (error) return explainError(error);
  if (data) localStorage.setItem(HOUSE_KEY, data);
  return "";
}

export function parseInviteInput(value) {
  let token = String(value || "").trim();
  try {
    const u = new URL(token);
    token = u.searchParams.get("invitar") || token;
  } catch {
    /* texto plano */
  }
  return token.replace(/^invitar=/i, "").trim();
}

export async function joinWithToken(raw) {
  const token = parseInviteInput(raw);
  if (!client || !session) throw new Error("Inicia sesión");
  if (!token) throw new Error("Falta el código");
  const { data, error } = await client.rpc("accept_invite", { p_token: token });
  if (error) throw error;
  localStorage.setItem(HOUSE_KEY, data);
  return loadHousehold();
}

function useHouseCopy() {
  try {
    const copy = JSON.parse(localStorage.getItem(HOUSE_COPY) || "null");
    if (!copy?.household?.id || (session && copy.user !== session.user.id)) return null;
    ({ household, role, members } = copy);
    return household;
  } catch {
    return null;
  }
}

/** Sin conexión se abre el último hogar visto en este teléfono. */
export async function loadHousehold() {
  household = null;
  members = [];
  role = "";
  if (!client || !session) return useHouseCopy();
  try {
    return await fetchHousehold();
  } catch (error) {
    if (isOffline(error) && useHouseCopy()) return household;
    throw error;
  }
}

async function fetchHousehold() {
  const { data: rows, error } = await client
    .from("household_members")
    .select("household_id, role, display_name")
    .eq("user_id", session.user.id);
  if (error) throw error;
  const list = rows || [];
  if (!list.length) {
    localStorage.removeItem(HOUSE_COPY);
    return null;
  }

  const ids = list.map((row) => row.household_id);
  const { data: houses, error: houseErr } = await client.from("households").select("id, name").in("id", ids);
  if (houseErr) throw houseErr;
  const saved = localStorage.getItem(HOUSE_KEY);
  const pick = list.find((row) => row.household_id === saved) || list[0];

  const { data: people, error: memErr } = await client
    .from("household_members")
    .select("user_id, role, display_name, created_at")
    .eq("household_id", pick.household_id)
    .order("created_at", { ascending: true });
  if (memErr) throw memErr;

  household = { id: pick.household_id, name: (houses || []).find((h) => h.id === pick.household_id)?.name || "Mi hogar" };
  role = pick.role;
  members = people || [];
  localStorage.setItem(HOUSE_KEY, household.id);
  localStorage.setItem(HOUSE_COPY, JSON.stringify({ user: session.user.id, household, role, members }));
  return household;
}

/** Quita a alguien del hogar. La base solo se lo permite al dueño. */
export async function removeMember(userId) {
  if (!client || !household) throw new Error("Sin hogar");
  const { data, error } = await client
    .from("household_members")
    .delete()
    .eq("household_id", household.id)
    .eq("user_id", userId)
    .select("user_id");
  if (error) throw error;
  if (!data?.length) throw new Error("No se pudo quitar. Falta correr instalar.sql en Supabase.");
  members = members.filter((m) => m.user_id !== userId);
}

export const myId = () => session?.user?.id || "";

export async function createHousehold(name) {
  if (!client) throw new Error(SERVER_DOWN);
  const { data: sess } = await client.auth.getSession();
  session = sess?.session || session;
  if (!session) throw new Error("Inicia sesión");
  const label = String(name || "").trim() || "Mi hogar";

  const rpc = await client.rpc("create_household", { p_name: label });
  if (!rpc.error && rpc.data) {
    localStorage.setItem(HOUSE_KEY, rpc.data);
    return loadHousehold();
  }

  const { error } = await client.from("households").insert({ name: label, created_by: session.user.id });
  if (error) throw error;
  return loadHousehold();
}

export async function renameHousehold(name) {
  if (!client || !household) throw new Error("Sin hogar");
  const label = String(name || "").trim();
  if (!label) return household;
  const { error } = await client.from("households").update({ name: label }).eq("id", household.id);
  if (error) throw error;
  household = { ...household, name: label };
  return household;
}

export async function createInvite(inviteRole = "adult") {
  if (!client || !household) throw new Error("Sin hogar");
  const { data, error } = await client.rpc("create_invite", {
    p_household_id: household.id,
    p_role: inviteRole,
  });
  if (error) throw error;
  const url = new URL(location.origin + location.pathname.replace(/index\.html$/, ""));
  url.search = "";
  url.hash = "";
  url.searchParams.set("invitar", data);
  return url.toString();
}

/**
 * Documento compartido por la familia. Antes cada guardado reemplazaba todo y el último
 * teléfono borraba lo del otro. Ahora solo escribe si nadie guardó antes; si alguien
 * guardó, une los dos cambios y reintenta.
 */
function sharedDoc({ table, column, normalize, merge }) {
  let base = null;
  let stamp = null;
  let owner = null;

  async function fetchRow() {
    const { data, error } = await client
      .from(table)
      .select(`${column}, updated_at`)
      .eq("household_id", household.id)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  return {
    reset() {
      base = null;
      stamp = null;
      owner = null;
    },
    base: () => clone(base),
    async load() {
      if (!client || !household) return null;
      const row = await fetchRow();
      base = normalize(row ? row[column] : null);
      stamp = row?.updated_at || null;
      owner = household.id;
      return clone(base);
    },
    async save(value, from) {
      if (!client || !household) throw new Error("Sin hogar");
      if (!canEdit()) throw new Error("Solo puedes consultar");
      let mine = clone(value);
      let known = owner === household.id ? base : null;
      if (from) known = normalize(from);
      if (owner !== household.id || from) {
        const row = await fetchRow();
        const theirs = normalize(row ? row[column] : null);
        mine = merge(known, mine, theirs);
        base = theirs;
        stamp = row?.updated_at || null;
        owner = household.id;
      }
      for (let turn = 0; turn < 5; turn += 1) {
        const next = { [column]: mine, updated_at: new Date().toISOString(), updated_by: session?.user?.id || null };
        const query = stamp
          ? client.from(table).update(next).eq("household_id", household.id).eq("updated_at", stamp)
          : client.from(table).insert({ ...next, household_id: household.id });
        const { data, error } = await query.select("updated_at");
        // 23505: otro teléfono creó la fila primero.
        if (error && error.code !== "23505") throw error;
        if (!error && data?.length) {
          base = clone(mine);
          stamp = data[0].updated_at;
          return clone(mine);
        }
        const row = await fetchRow();
        const theirs = normalize(row ? row[column] : null);
        mine = merge(base, mine, theirs);
        base = theirs;
        stamp = row?.updated_at || null;
      }
      throw new Error("Hay muchos cambios a la vez. Intenta de nuevo.");
    },
  };
}

const inventoryDoc = sharedDoc({
  table: "inventories",
  column: "items",
  normalize: (items) => mergeDuplicateItems((Array.isArray(items) ? items : []).map(normalizeItem)),
  merge: (base, mine, theirs) => mergeDuplicateItems(mergeById(base, mine, theirs)),
});

const kitchenDoc = sharedDoc({ table: "kitchens", column: "data", normalize: normalizeKitchen, merge: mergeKitchen });

export const loadInventory = () => inventoryDoc.load();
export const saveInventory = (items, from) => inventoryDoc.save(items, from);
export const loadKitchen = () => kitchenDoc.load();
export const saveKitchen = (data, from) => kitchenDoc.save(data, from);

/** La base aún no tiene la tabla del menú (falta correr patch-menu-precios.sql). */
export const isMissingTable = (error) => ["PGRST205", "42P01"].includes(error?.code) || /schema cache|does not exist/i.test(String(error?.message || ""));

export async function getAccessToken() {
  if (!client) return "";
  const { data } = await client.auth.getSession();
  session = data.session || null;
  return session?.access_token || "";
}

export function userLabel() {
  const email = session?.user?.email || "";
  return email ? email.split("@")[0] : "";
}

export function explainError(error) {
  const full = [error?.message || error?.details || error, error?.code].filter(Boolean).join(" ");
  if (isOffline(error)) return SERVER_DOWN;
  if (/schema cache|Could not find the function|relation .* does not exist|gen_random_bytes|pgcrypto/i.test(full)) {
    return "Falta preparar la base: corre supabase/instalar.sql en el SQL Editor de Supabase.";
  }
  if (/provider is not enabled/i.test(full)) return "Google no está activo en Supabase. Entra con el correo.";
  if (/rate limit|429|over_email_send_rate_limit/i.test(full)) return "Se mandaron muchos correos. Espera un rato o entra con Google.";
  if (/access_denied/i.test(full)) return "Se canceló la entrada con Google.";
  if (/otp_expired|link is invalid or has expired/i.test(full)) return "Ese enlace ya venció o ya se usó. Pide otro.";
  if (/refresh token|invalid jwt|jwt expired|session.*missing/i.test(full)) return "Tu sesión venció. Entra otra vez.";
  return String(error?.message || full).slice(0, 220);
}
