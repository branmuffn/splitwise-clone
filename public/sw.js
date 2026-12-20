// Split Tea offline copy (Brian, 2026-12-20: "offline versions"). Registered by src/components/offline-bar.tsx.
// - Pages: always asked from the site first (fresh data, as before). If nothing answers within 4 s, the copy of that
//   page kept from the last visit is shown. Pages never opened on this phone show a short note instead.
// - App files (/_next/static/...): kept once, they never change.
// - Signed out (the site sends you to /login): the kept pages are deleted, so the next person on this phone sees nothing.
// - Never touched: saving (POST), Supabase, other sites. Saving offline is handled in the page (src/lib/offline-queue.ts).
const PAGES = "st-pages-v1", FILES = "st-files-v1";
const SKIP = /^\/(login|signup|auth|forgot-password|reset-password|start|join|opengraph-image|sw\.js|manifest\.webmanifest)/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith("st-") && k !== PAGES && k !== FILES) await caches.delete(k);
    // No navigation preload: Firefox fails the whole page when the preload fails, before the kept copy can answer.
    if (self.registration.navigationPreload) await self.registration.navigationPreload.disable();
    await self.clients.claim();
  })());
});

function soon(p, ms) { return Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("slow")), ms))]); }
const NOT_SAVED = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline | Split Tea</title><body style="font:16px/1.5 system-ui,sans-serif;margin:0;background:#f6f7f6;color:#111">
<div style="background:#1cc29f;color:#fff;padding:14px 16px;font-weight:700">Split Tea</div>
<div style="background:#fff4d6;color:#5a3d00;border-bottom:2px solid #e0b24a;padding:8px 16px;font-weight:600;font-size:14px">📴 Offline</div>
<div style="max-width:640px;margin:0 auto;padding:20px 16px"><h1 style="font-size:22px;margin:0 0 8px">This page isn't saved on this phone yet</h1>
<p>Pages you've opened before work offline. This one will too, once you open it with a connection.</p>
<p><a href="/" style="color:#0b6b59;font-weight:600">Go to your groups</a></p></div></body>`;

async function page(e, u) {
  // (the response is kept below; FILES never needs updating since Next names each file by its contents)
  try {
    const r = await soon(fetch(e.request), 4000);
    if (r && (r.type === "opaqueredirect" || (r.status >= 300 && r.status < 400))) return r;
    if (r && r.ok && (r.headers.get("content-type") || "").includes("text/html")) {
      const c = r.clone(); caches.open(PAGES).then((x) => x.put(u.pathname + u.search, c));
    }
    return r;
  } catch {
    const kept = (await caches.match(u.pathname + u.search, { cacheName: PAGES })) || (await caches.match(u.pathname, { cacheName: PAGES, ignoreSearch: true }));
    return kept || new Response(NOT_SAVED, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "x-st-offline": "1" } });
  }
}

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  if (u.pathname.startsWith("/_next/static/") || /\.(?:png|svg|ico|woff2)$/.test(u.pathname)) {
    e.respondWith(caches.match(e.request, { cacheName: FILES }).then((hit) => hit || fetch(e.request).then((r) => {
      if (r.ok) { const c = r.clone(); caches.open(FILES).then((x) => x.put(e.request, c)); }
      return r;
    })));
    return;
  }
  if (e.request.mode === "navigate" && /^\/login/.test(u.pathname)) { e.waitUntil(caches.delete(PAGES)); return; }   // signed out
  if (e.request.mode === "navigate" && !SKIP.test(u.pathname)) e.respondWith(page(e, u));
  // Everything else (page data for in-app links, Supabase...) goes to the network as before. With no connection, an
  // in-app link falls back to a normal page load, which the kept copy above answers.
});
