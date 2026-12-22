import { createRequire } from 'node:module';
import http from 'node:http';
// Taps while offline (Brian, 2026-12-22: "it wouldn't let me click anything"). Two ways to have no signal:
//   cut   the connection fails at once (plain airplane mode)
//   hang  the connection looks fine but nothing ever answers (airplane mode with a VPN on, or a dead Wi-Fi)
// Needs a production build running, like offline.mjs. Run: node tests/e2e/offline-taps.mjs [firefox|chromium] [cut|hang]
const pw = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const which = process.argv[2] || 'firefox', how = process.argv[3] || 'hang';
const PORT = Number(new URL(process.env.SITE ?? 'http://localhost:3123').port), RELAY = PORT + 10 + (how === 'hang' ? 1 : 0) + (which === 'firefox' ? 2 : 0);
let mode = 'up'; const socks = new Set();
const relay = http.createServer((q, r) => {
  if (mode === 'hang') return; // taken, never answered
  const f = http.request({ host: '127.0.0.1', port: PORT, path: q.url, method: q.method, headers: q.headers }, (x) => { r.writeHead(x.statusCode, x.headers); x.pipe(r); });
  f.on('error', () => r.destroy()); q.pipe(f);
});
relay.on('connection', (c) => { if (mode === 'cut') return c.destroy(); socks.add(c); c.on('close', () => socks.delete(c)); });
await new Promise((ok) => relay.listen(RELAY, '127.0.0.1', ok));
const down = () => { mode = how; socks.forEach((c) => c.destroy()); };
const B = `http://127.0.0.1:${RELAY}`, b = await pw[which].launch();
const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, ...(which === 'chromium' ? { isMobile: true } : {}) });
await ctx.addInitScript(() => { try { localStorage.setItem('st-sw', '1'); } catch {} }); // the offline worker on a local address
let p = await ctx.newPage(), fails = 0; const errs = []; const watch = (x) => x.on('pageerror', (e) => errs.push(e.message)); watch(p);
const ok = (n, c, i = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${which} ${how}: ${n}`, c ? '' : i); };
const tap = async (name, loc, want, ms = 8000) => { // a real tap; the page we want must be up within ms
  const t = Date.now(); let good = true;
  try { await loc.first().tap({ timeout: ms }); await p.waitForURL(want, { timeout: ms, waitUntil: 'commit' }); await p.locator('main h1, main h2, main form').first().waitFor({ timeout: ms }); } catch { good = false; }
  ok(`${name} (${((Date.now() - t) / 1000).toFixed(1)} s)`, good, p.url()); return good;
};
await p.goto(B + '/login'); await p.getByText('Try the demo first').click(); await p.waitForURL(/\/groups\//, { timeout: 60000 });
const group = new URL(p.url()).pathname;
await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(1500);
// only the group list is opened: the group and its Add page are kept with it
await p.evaluate(() => { sessionStorage.clear(); return caches.delete('st-pages-v1'); });
await p.goto(B + '/');
const near = await p.waitForFunction(async (g) => { const c = await caches.open('st-pages-v1'); return Boolean(await c.match(g)); }, group, { timeout: 12000, polling: 500 }).then(() => true, () => false);
ok('opening the list also saves the group', near);
// what a person does: the group list, the group, an expense, its Edit page, the Add page, then the home-screen icon is made
await p.goto(B + group); await p.locator('main a[href*="/expenses/"]:not([href$="/new"])').first().waitFor();
const eid = await p.evaluate(() => [...document.querySelectorAll('main a[href*="/expenses/"]')].map((a) => a.getAttribute('href')).find((h) => /\/expenses\/[^/]+$/.test(h) && !h.endsWith('/new')).split('/').pop());
for (const u of ['/', group, `${group}/expenses/${eid}`, `${group}/expenses/${eid}/edit`, `${group}/expenses/new`]) { await p.goto(B + u); await p.waitForTimeout(900); }
await p.waitForTimeout(1500); await p.close();
down(); if (how === 'cut' && which === 'chromium') await ctx.setOffline(true);
p = await ctx.newPage(); watch(p); // the icon: a fresh window on "/"
const t0 = Date.now(); await p.goto(B + '/', { timeout: 30000, waitUntil: 'commit' }).catch(() => {}); await p.locator(`main a[href="${group}"]`).first().waitFor({ timeout: 15000 }).catch(() => {});
ok(`the icon opens the group list (${((Date.now() - t0) / 1000).toFixed(1)} s)`, await p.locator(`main a[href="${group}"]`).count() > 0);
await p.waitForTimeout(2500);
ok('the Offline strip shows', await p.locator('[data-offline-strip]').isVisible().catch(() => false));
await tap('tap the group', p.locator(`main a[href="${group}"]`), (u) => u.pathname === group);
await tap('tap an expense', p.locator(`main a[href$="/expenses/${eid}"]`), (u) => u.pathname.endsWith(`/expenses/${eid}`));
await tap('tap All groups or back', p.locator('main a[href^="/groups/"], main a[href="/"]'), (u) => u.pathname === group || u.pathname === '/');
if (new URL(p.url()).pathname !== group) await p.goto(B + group).catch(() => {});
await tap('tap + to add an expense', p.locator('a[href$="/expenses/new"]:visible'), (u) => u.pathname.endsWith('/expenses/new'));
const t1 = Date.now(); let saved = false;
try { await p.fill('#description', 'Taxi'); await p.fill('input[name="amount"]', '30'); await p.locator('main form button[type="submit"]').first().tap({ timeout: 5000 }); await p.locator('[data-pending-expenses]').getByText('Taxi').first().waitFor({ timeout: 12000 }); saved = true; } catch (e) { errs.push(String(e.message).split('\n')[0]); }
ok(`Save keeps it on the phone (${((Date.now() - t1) / 1000).toFixed(1)} s)`, saved, p.url());
mode = 'up'; if (how === 'cut' && which === 'chromium') await ctx.setOffline(false);
const back = await p.waitForFunction(() => JSON.parse(localStorage.getItem('st-off-queue') || '[]').length === 0, null, { timeout: 45000 }).then(() => true, () => false);
ok('back online: it is sent by itself', back);
if (errs.length) console.log('page errors:', [...new Set(errs)].slice(0, 4));
console.log(fails ? `${fails} FAILED` : 'ALL OK'); await b.close(); relay.closeAllConnections?.(); relay.close(); process.exit(fails ? 1 : 0);
