const CACHE = "mi-nevera-v33";
const ASSETS = ["./", "./index.html", "./css/styles.css", "./js/app.js", "./js/cloud.js", "./js/config.js", "./js/catalogo.js", "./js/cocina.js", "./js/recetas.js", "./js/ciudades.js", "./js/menu.js", "./js/chat.js", "./js/jarvis.js", "./js/unir.js", "./js/tarjetas.js", "./vendor/supabase.js", "./manifest.json", "./icons/fridge.svg", "./icons/icon-192.png", "./icons/apple-touch-icon.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  const live = url.pathname === "/" || /\.(?:html|js|css)$/.test(url.pathname);
  if (live) {
    event.respondWith(
      fetch(event.request)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
          return res;
        })
        .catch(() => caches.match(event.request))
    );
    return;
  }
  event.respondWith(caches.match(event.request).then((cached) => cached || fetch(event.request)));
});
