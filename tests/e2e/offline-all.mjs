import { createRequire } from 'node:module';
import http from 'node:http';
// Installed on the home screen (Brian, 2026-12-22): 1) taps answer at once on a slow connection (every answer 800 ms late),
// 2) after one visit to the group list, every page a tap can reach opens offline, none says "isn't saved on this phone yet".
// Needs a production build running. Run: node tests/e2e/offline-all.mjs [firefox|chromium] [cut|hang]   (see offline-taps.mjs)
const pw = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const which = process.argv[2] || 'firefox', how = process.argv[3] || 'hang';
const PORT = Number(new URL(process.env.SITE ?? 'http://localhost:3123').port), RELAY = PORT + 20 + (how === 'hang' ? 1 : 0) + (which === 'firefox' ? 2 : 0);
let mode = 'up', late = 0; const socks = new Set();
const relay = http.createServer((q, r) => {
  if (mode === 'hang') return;
  const f = http.request({ host: '127.0.0.1', port: PORT, path: q.url, method: q.method, headers: q.headers }, (x) => setTimeout(() => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }, late));
  f.on('error', () => r.destroy()); q.pipe(f);
});
relay.on('connection', (c) => { if (mode === 'cut') return c.destroy(); socks.add(c); c.on('close', () => socks.delete(c)); });
await new Promise((ok) => relay.listen(RELAY, '127.0.0.1', ok));
const B = `http://127.0.0.1:${RELAY}`, b = await pw[which].launch();
const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, ...(which === 'chromium' ? { isMobile: true } : {}) });
await ctx.addInitScript(() => { try { localStorage.setItem('st-sw', '1'); } catch {} const mm = window.matchMedia.bind(window); window.matchMedia = (q) => (/display-mode: standalone/.test(q) ? { ...mm('all'), matches: true, addEventListener() {}, removeEventListener() {} } : mm(q)); });
let p = await ctx.newPage(), fails = 0;
const ok = (n, c, i = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${which} ${how}: ${n}`, c ? '' : i); };
await p.goto(B + '/login'); await p.getByText('Try the demo first').click(); await p.waitForURL(/\/groups\//, { timeout: 60000 });
const g = new URL(p.url()).pathname;
await p.evaluate(() => navigator.serviceWorker.ready); await p.goto(B + '/');
const saved = () => p.evaluate(async () => (await (await caches.open('st-pages-v1')).keys()).map((r) => new URL(r.url).pathname + new URL(r.url).search));
let n = -1, list = [], still = 0; const t0 = Date.now();
while (still < 4 && Date.now() - t0 < 60000) { await p.waitForTimeout(1000); list = await saved(); still = list.length === n && n > 5 ? still + 1 : 0; n = list.length; }
console.log(`.. ${n} pages saved in ${Math.round((Date.now() - t0) / 1000 - 4)} s`);
// 1) slow connection
await p.goto(B + '/'); await p.waitForTimeout(2500); late = 800;
const time = async (sel, seen) => { const t = Date.now(); await p.locator(sel).first().tap(); await p.locator(seen).first().waitFor({ timeout: 8000 }); return Date.now() - t; };
const speed = async (name, sel, seen, max) => { let ms = -1; try { ms = await time(sel, seen); } catch {} ok(`slow connection: ${name} answers in ${ms} ms`, ms >= 0 && ms < max, `over ${max}`); };
await speed('Friends tab', 'main nav a[href="/?tab=friends"]', 'main a[href^="/friends/"]:visible', 350);
await speed('Groups tab', 'main nav a[href="/"]', `main a[href="${g}"]:visible`, 350);
await speed('a group', `main a[href="${g}"]`, `main a[href="${g}/activity"]:visible`, 500);
await p.waitForTimeout(6000); // the group's pages load ahead, 800 ms late each
await speed('Activity', `main a[href="${g}/activity"]`, 'main h1:has-text("Activity"), main h2:has-text("Activity")', 500);
await p.goBack(); await p.waitForTimeout(1500); await p.locator(`main a[href*="${g}/expenses/"]:not([href$="/new"]):visible`).first().scrollIntoViewIfNeeded(); await p.waitForTimeout(2500); // a person reads the list first
await speed('an expense (the row dims, "Loading…" or the page)', `main a[href*="${g}/expenses/"]:not([href$="/new"]):visible`, 'main a[data-going], main p[role="status"]:has-text("Loading"), main a[href$="/edit"]', 500); // rows aren't loaded ahead since 2026-12-24
late = 0; await p.waitForTimeout(1500); await p.close();
// 2) offline: a fresh window, every kind of page by address and the main ones by tap
mode = how; socks.forEach((c) => c.destroy()); if (how === 'cut' && which === 'chromium') await ctx.setOffline(true);
p = await ctx.newPage(); await p.goto(B + '/', { waitUntil: 'commit', timeout: 30000 }).catch(() => {}); await p.locator(`main a[href="${g}"]`).first().waitFor({ timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1500);
const opens = async (name, sel, path) => {
  let bad = '';
  try { await p.locator(sel).first().tap({ timeout: 8000 }); await p.waitForURL((u) => u.pathname === path, { timeout: 10000, waitUntil: 'commit' }); await p.locator('main h1, main h2, main form, h1').first().waitFor({ timeout: 8000 }); } catch (e) { bad = String(e.message).split('\n')[0] + ' at ' + p.url(); }
  if (!bad && /isn't saved on this phone/.test(await p.locator('body').innerText())) bad = 'not saved';
  ok(`offline: ${name}`, !bad, bad);
};
const home = async (u) => { await p.goto(B + u, { waitUntil: 'commit', timeout: 20000 }).catch(() => {}); await p.locator('main a').first().waitFor({ timeout: 10000 }).catch(() => {}); await p.waitForTimeout(600); };
await p.locator('main nav a[href="/?tab=friends"]').first().tap(); const fr = await p.locator('main a[href^="/friends/"]').first().getAttribute('href');
await opens('a friend', `main a[href="${fr}"]:visible`, fr);
await home('/'); await opens('Profile', 'header a[href="/profile"]', '/profile');
for (const [name, end] of [['Activity', '/activity'], ['Settings', '/settings'], ['Charts', '/stats'], ['Settle up', '/settle']]) { await home(g); await opens(name, `main a[href="${g}${end}"]:visible`, g + end); }
await home(g); const ex = (await p.locator(`main a[href*="${g}/expenses/"]:not([href$="/new"])`).evaluateAll((a) => a.map((x) => x.getAttribute('href')))).slice(0, 25);
await opens('an expense', `main a[href="${ex.at(-1)}"]:visible`, ex.at(-1)); await opens('its Edit page', `a[href="${ex.at(-1)}/edit"]:visible`, `${ex.at(-1)}/edit`);
const missing = await p.evaluate(async (all) => { const c = await caches.open('st-pages-v1'), out = []; for (const u of all) if (!(await c.match(u))) out.push(u); return out; }, ex.flatMap((e) => [e, `${e}/edit`]));
ok(`offline: all ${ex.length} listed expenses and their Edit pages are saved`, missing.length === 0, missing.slice(0, 3));
console.log(fails ? `${fails} FAILED` : 'ALL OK'); await b.close(); relay.closeAllConnections?.(); relay.close(); process.exit(fails ? 1 : 0);
