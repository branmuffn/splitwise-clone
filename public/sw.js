// Split Tea offline copy (Brian, 2026-12-20: "offline versions"). Registered by src/components/offline-bar.tsx.
// - Pages: always asked from the site first. If it isn't here within 0.8 s (2026-12-26, "why does it load so slowly": it was
//   4 s), the copy of that page kept from the last visit is shown and fetches the fresh one behind it, marked with when it was kept (<html data-st-kept="time">, read by the offline
//   strip); the late answer is still kept for next time. Without a kept copy it waits 15 s, then shows a short note.
// - Taps inside the app aren't page loads, so the page asks for those to be kept too (message "keep", 2026-12-22).
// - App files (/_next/static/...): kept once, they never change.
// - Signed out (the site sends you to /login, or the page says "forget"): the kept pages are deleted, so the next person on
//   this phone sees nothing.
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

const after = (ms) => new Promise((ok) => setTimeout(ok, ms));
// One-time notices ("Payment recorded.") don't make another page: the newest copy is always under the plain address.
const NOTICES = ["paid", "deleted", "joined", "claimed", "added", "demo", "welcome", "left", "saved", "stopped", "receipt", "password"];
function keyOf(u) { const k = new URL(u); for (const n of NOTICES) k.searchParams.delete(n); return k.pathname + k.search; }
const isPage = (r) => r && r.ok && (r.headers.get("content-type") || "").includes("text/html");
// A page whose data failed to load still answers "200", with an error card inside: React marks it with an error code. The
// good copy from before stays (2026-12-22). Codes that start with NEXT_ aren't failures (not found, sent elsewhere).
const failed = (body) => /\$RX\("[^"]*","(?!NEXT_)[^"]+"|data-dgst="(?!NEXT_)[^"]+"/.test(body);
let gen = 0; // goes up when the kept pages are deleted, so an answer still on its way isn't kept afterwards
function forget() { gen++; return caches.delete(PAGES); }

async function keep(u, r, g) {
  if (!isPage(r)) return;
  const body = await r.text(), h = new Headers(r.headers);
  if (failed(body)) return;
  h.delete("content-encoding"); h.delete("content-length"); h.set("x-st-saved", String(Date.now()));
  if (g !== gen) return;
  await (await caches.open(PAGES)).put(keyOf(u), new Response(body, { headers: h }));
  if (g !== gen) await caches.delete(PAGES);
  return body;
}

// The app files a page needs, for one that was opened by a tap (a first visit loads them before this worker is in charge).
async function keepFiles(body) {
  const c = await caches.open(FILES);
  for (const f of new Set((body || "").match(/\/_next\/static\/[^"'\\\s?]+\.(?:js|css|woff2)/g))) {
    if (await c.match(f)) continue;
    const r = await fetch(f);
    if (r.ok) await c.put(f, r);
  }
}

const savedAt = (r) => Number(r.headers.get("x-st-saved")) || 0;
async function kept(u) {
  const c = await caches.open(PAGES);
  const r = (await c.match(keyOf(u))) || (await c.matchAll(u.pathname, { ignoreSearch: true })).sort((a, b) => savedAt(b) - savedAt(a))[0];
  if (!r) return null;
  return new Response((await r.text()).replace("<html", `<html data-st-kept="${savedAt(r)}"`), { headers: { "content-type": "text/html; charset=utf-8" } });
}

const NOT_SAVED = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Offline | Split Tea</title><body style="font:16px/1.5 system-ui,sans-serif;margin:0;background:#f6f7f6;color:#111">
<div style="background:#0e7a63;color:#fff;padding:14px 16px;font-weight:700">Split Tea</div>
<div style="background:#fff4d6;color:#5a3d00;border-bottom:2px solid #e0b24a;padding:8px 16px;font-weight:600;font-size:14px">📴 Offline</div>
<div style="max-width:640px;margin:0 auto;padding:20px 16px"><h1 style="font-size:22px;margin:0 0 8px">This page isn't saved on this phone yet</h1>
<p>Pages you've opened before work offline. This one will too, once you open it with a connection.</p>
<p><a href="/" style="color:#0b6b59;font-weight:600">Go to your groups</a></p></div></body>`;

// A dead connection (2026-12-22, Brian's phone in airplane mode with a VPN on): requests don't fail, they never answer. Once
// one has gone unanswered, or the page says it is offline, saved pages come almost at once instead of after 4 seconds.
let deadUntil = 0, lastAnswer = 0;
const dead = () => Date.now() < deadUntil;
const mark = (isDead) => { if (!isDead) lastAnswer = Date.now(); deadUntil = isDead ? Date.now() + 60000 : 0; };

// A tap on a link inside the app asks for the page's data, not the page. No answer in time: say it failed, and Next opens
// the page itself, which gets the saved copy below. Without this the tap did nothing at all.
// The page asking for its own address again is a refresh in the background: nobody waits for it, and a failed one makes Next
// load the whole page anew, which wipes what is being typed (2026-12-23). So it gets 12 seconds, never the short limits.
function isRefresh(req, u) {
  if (!req.referrer) return false;
  const from = new URL(req.referrer), to = new URL(u);
  from.searchParams.delete("_rsc"); to.searchParams.delete("_rsc");
  return from.pathname === to.pathname && String(from.searchParams) === String(to.searchParams);
}

async function data(req, u) {
  const early = req.headers.get("next-router-prefetch") !== null; // loading ahead: nobody is waiting for it
  const stop = new AbortController(); // a request left hanging would hold up the ones after it, once there is signal again
  let gaveUp = false;
  const asked = Date.now(); // slow is not dead: another answer since then means the connection works
  const answer = fetch(req, { signal: stop.signal }).then((r) => { mark(false); return r; }, () => { if (!early && !gaveUp) mark(true); return null; });
  const refresh = isRefresh(req, u);
  let got = await Promise.race([answer, after(refresh ? 12000 : dead() ? 600 : 4000)]);
  if (got === undefined && !refresh && !dead() && !(await kept(u))) got = await Promise.race([answer, after(8000)]);
  if (got === undefined) { gaveUp = true; stop.abort(); if (!early && lastAnswer < asked) mark(true); }
  return got || Response.error();
}

// Right after saving something, or when the person loads the page again, an older copy would look wrong: those wait longer.
function patience(req, u) {
  const said = NOTICES.some((n) => new URL(u).searchParams.has(n));
  return said || req.cache === "reload" || req.cache === "no-cache" ? 4000 : 800;
}

async function page(net, u, first = 800) {
  const answer = net.then((r) => { mark(false); return { r }; }, () => { mark(true); return { r: null }; }); // r null: nothing got through
  const asked = Date.now(), was = dead();
  const silent = Promise.race([answer, after(4000)]).then((x) => { if (!x && lastAnswer < asked) mark(true); }); // slow is not dead: that takes 4 seconds
  let got = await Promise.race([answer, after(was ? 600 : first)]);
  if (got && got.r) return got.r;
  const copy = await kept(u);
  if (copy) return copy;
  if (!got) got = await Promise.race([answer, silent.then(() => after(11000))]);
  return (got && got.r) || new Response(NOT_SAVED, { status: 200, headers: { "content-type": "text/html; charset=utf-8", "x-st-offline": "1" } });
}

self.addEventListener("message", (e) => {
  const m = e.data || {};
  if (m.type === "forget") e.waitUntil(forget());
  if (m.type === "down") mark(Boolean(m.down));
  if (m.type !== "keep") return;
  const u = new URL(m.url, location.origin), g = gen;
  if (u.origin !== location.origin || SKIP.test(u.pathname)) { if (e.ports && e.ports[0]) e.ports[0].postMessage("done"); return; }
  e.waitUntil(fetch(keyOf(u), { credentials: "same-origin", redirect: "manual", headers: { accept: "text/html" } })
    .then((r) => keep(u, r, g)).then(keepFiles).catch(() => {})
    .then(() => { if (e.ports && e.ports[0]) e.ports[0].postMessage("done"); })); // the page saves the next one then
});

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
  if (e.request.mode === "navigate" && /^\/login/.test(u.pathname)) { e.waitUntil(forget()); return; }   // signed out
  if (e.request.mode !== "navigate" && e.request.headers.get("rsc") !== null && !SKIP.test(u.pathname)) {
    e.respondWith(data(e.request, u));
    return;
  }
  if (e.request.mode === "navigate" && !SKIP.test(u.pathname)) {
    const g = gen;
    let copy;
    const stop = new AbortController(); // a slow page may still come and be kept; after 20 seconds let it go
    const net = fetch(e.request, { signal: stop.signal }).then((r) => { if (isPage(r)) copy = r.clone(); return r; });
    after(20000).then(() => { if (!copy) stop.abort(); });
    e.waitUntil(net.then(() => copy && keep(u, copy, g)).catch(() => {}));
    e.respondWith(page(net, u, patience(e.request, u)));
  }
  // Everything else (page data for in-app links, Supabase...) goes to the network as before. With no connection, an
  // in-app link falls back to a normal page load, which the kept copy above answers.
});
