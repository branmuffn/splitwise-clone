import { createRequire } from 'node:module';
import http from 'node:http';
const require = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url);
const pw = require('playwright');
// Offline check (2026-12-20). Needs a production build running (npm run build && npx next start -p 3123).
// Run: node tests/e2e/offline.mjs [chromium|firefox]   (SITE=http://localhost:PORT for another port; Playwright is not a
// dependency here: PLAYWRIGHT_FROM=/path/to/a/package.json that has it)
// A relay on SITE's port + 1 stands in for the phone's connection, so the test can cut it.
const which = process.argv[2] || 'chromium', T = (process.env.SITE ?? 'http://localhost:3123').replace('localhost', '127.0.0.1'), out = `/tmp/st-offline-${which}`;
const PORT = Number(new URL(T).port), RELAY = PORT + 1;
let up = true, relay, socks = new Set();
function startRelay() { const s = http.createServer((q, r) => {
  const f = http.request({ host: '127.0.0.1', port: PORT, path: q.url, method: q.method, headers: q.headers }, x => { r.writeHead(x.statusCode, x.headers); x.pipe(r); });
  f.on('error', () => r.destroy()); q.pipe(f); });
  s.on('connection', c => { socks.add(c); c.on('close', () => socks.delete(c)); }); return new Promise(ok => s.listen(RELAY, '127.0.0.1', () => ok(s))); }
relay = await startRelay();
async function net(on) { if (on === up) return; up = on; if (!on) await new Promise(ok => { relay.close(ok); socks.forEach(c => c.destroy()); }); else relay = await startRelay(); }
const B = `http://127.0.0.1:${RELAY}`;
const b = await pw[which].launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ...(which === 'chromium' ? { isMobile: true } : {}) });
await ctx.addInitScript(() => { try { localStorage.setItem('st-sw', '1'); } catch {} });
const p = await ctx.newPage(); const errs = [];
const step = (m) => console.log('.. ' + m);
const go = async (u) => { await p.evaluate((x) => { location.href = x; }, u).catch(() => {}); await p.waitForLoadState('load').catch(() => {}); };
p.on('pageerror', e => errs.push(e.message));
let fails = 0;
const ok = (n, c, i = '') => (c || fails++, 0) || console.log((c ? 'PASS ' : 'FAIL ') + which + ': ' + n, c ? '' : i);
step('login'); await p.goto(B + '/login');
await p.getByText('Try the demo first').click();
await p.waitForURL(/\/groups\//, { timeout: 60000 });
const group = new URL(p.url()).pathname;
step('signed in'); await p.evaluate(() => Promise.race([navigator.serviceWorker.ready, new Promise(r => setTimeout(r, 15000))]));
// open the pages once so this phone keeps them (as a person would)
await p.waitForSelector('main a[href*="/expenses/"]:not([href$="/new"])', { timeout: 30000 });
const eid = await p.evaluate(() => { const a = [...document.querySelectorAll('a[href*="/expenses/"]')].map(x => x.getAttribute('href')).find(h => /\/expenses\/[^/]+$/.test(h) && !h.endsWith('/new')); return a && a.split('/').pop(); });
for (const u of [group, group + '/expenses/new', `${group}/expenses/${eid}/edit`, group]) { await p.goto(B + u); await p.waitForLoadState('networkidle').catch(() => {}); }
// a page opened by tapping inside the app is kept as well (H7, 2026-12-22)
await p.locator(`main a[href$="/expenses/${eid}"]`).first().click();
await p.waitForURL(u => u.pathname.endsWith(`/expenses/${eid}`), { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(2500);
ok('a page opened with a tap is kept too', await p.evaluate(async (u) => !!(await caches.match(u, { cacheName: 'st-pages-v1' })), `${group}/expenses/${eid}`));
await p.goto(B + group);
await p.waitForTimeout(1500);
ok('pages kept on the phone', await p.evaluate(async (g) => !!(await caches.match(g, { cacheName: 'st-pages-v1' })), group));
await p.screenshot({ path: out + '-1-online.png' });
await net(false); if (which !== 'firefox') await ctx.setOffline(true); await p.evaluate(() => dispatchEvent(new Event('offline'))); await p.waitForTimeout(500);
ok('Live dot says Offline too', /Offline/.test(await p.locator('main').innerText()));
ok('strip shows when offline', await p.locator('header [data-offline-strip]').isVisible());
const cov = await p.evaluate(() => { const s = document.querySelector('[data-offline-strip]').getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect(); return { s: s.bottom, m: m.top }; });
ok('strip is part of the header (covers nothing)', cov.m >= cov.s - 1, JSON.stringify(cov));
await p.screenshot({ path: out + '-2-offline.png' });
// add an expense offline
await go(B + group + '/expenses/new'); await p.waitForTimeout(1500);
await p.fill('#description', 'Taxi to the airport');
await p.fill('input[name="amount"]', '30');
await p.evaluate(() => { const f = document.querySelector('main form'); f.requestSubmit(); f.requestSubmit(); }); // a double tap (H5)
await p.waitForURL(u => u.pathname === group, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(1500);
ok('new expense kept: "will send" row on the group page', /Taxi to the airport/.test(await p.locator('[data-pending-expenses]').innerText().catch(() => '')));
const dot = await p.locator('main [title^="Updates appear automatically"]').innerText();
ok('a page kept from last time says Offline, not Live', /^\s*Offline/.test(dot), dot);
ok('a double tap keeps it once', (await p.evaluate(() => JSON.parse(localStorage.getItem('st-off-queue') || '[]').filter(q => q.summary.description === 'Taxi to the airport').length)) === 1);
await p.screenshot({ path: out + '-3-queued.png' });
// edit offline
await go(B + `${group}/expenses/${eid}/edit`); await p.waitForTimeout(1500);
const oldDesc = await p.inputValue('#description');
await p.fill('#description', oldDesc + ' (mine)');
await p.evaluate(() => document.querySelector('main form').requestSubmit());
await p.waitForURL(u => u.pathname === group, { timeout: 15000 }).catch(() => {});
await p.waitForTimeout(1200);
ok('edit kept too', /Edit:/.test(await p.locator('[data-pending-expenses]').innerText().catch(() => '')));
// fold
await p.locator('[data-offline-strip]').click(); await p.waitForTimeout(200);
const h = await p.locator('[data-offline-strip]').evaluate(e => e.getBoundingClientRect().height);
ok('tap folds the strip (still says Offline)', h < 28 && /Offline/.test(await p.locator('[data-offline-strip]').innerText()), h);
await p.screenshot({ path: out + '-4-folded.png' });
// someone else changes the same expense meanwhile (another phone, online)
const ctx2 = await b.newContext({ storageState: await ctx.storageState() });
const p2 = await ctx2.newPage();
await p2.goto(T + `${group}/expenses/${eid}/edit`);
await p2.fill('#description', oldDesc + ' (theirs)');
await p2.evaluate(() => document.querySelector('main form').requestSubmit());
await p2.waitForURL(u => !u.pathname.endsWith('/edit'), { timeout: 30000 }).catch(() => {});
await ctx2.close();
// back online
if (which !== 'firefox') await ctx.setOffline(false); await net(true); await p.evaluate(() => dispatchEvent(new Event('online')));
await p.waitForSelector('[data-clash]', { timeout: 30000 }).catch(() => {});
ok('clash: both versions shown to pick from', /\(mine\)/.test(await p.locator('[data-clash]').innerText().catch(() => '')) && /\(theirs\)/.test(await p.locator('[data-clash]').innerText().catch(() => '')));
await p.screenshot({ path: out + '-5-clash.png' });
ok('nothing covers the sheet buttons', await p.evaluate(() => [...document.querySelectorAll('[data-clash] button')].every(b => { const r = b.getBoundingClientRect(); const pts = [[r.left + 4, r.top + r.height / 2], [r.right - 4, r.top + r.height / 2], [r.left + r.width / 2, r.top + r.height / 2]]; return pts.every(([x, y]) => b.contains(document.elementFromPoint(x, y))); })));
await p.getByRole('button', { name: 'Keep mine' }).click().catch(() => {});
await p.waitForTimeout(5000);
const left = await p.evaluate(() => JSON.parse(localStorage.getItem('st-off-queue') || '[]').length);
ok('back online: everything sent', left === 0, left);
await p.goto(B + group); await p.waitForTimeout(1500);
const txt = await p.locator('main').innerText();
ok('new expense is on the server', /Taxi to the airport/.test(txt));
ok('"Keep mine" won', txt.includes(oldDesc + ' (mine)') && !txt.includes(oldDesc + ' (theirs)'));
await p.screenshot({ path: out + '-6-after.png' });
// signing out clears the kept pages (M5, 2026-12-22)
await p.locator('header').getByRole('button', { name: 'Sign out' }).click();
await p.waitForURL(u => /^\/(login|signup)?$/.test(u.pathname), { timeout: 20000 }).catch(() => {});
await p.waitForTimeout(1500);
ok('signing out clears the pages kept on the phone', await p.evaluate(async (g) => !(await caches.match(g, { cacheName: 'st-pages-v1' }).catch(() => null)), group));
if (errs.length) console.log(errs.slice(0, 3).join('\n'));
await b.close(); relay.close(); process.exit(fails ? 1 : 0);
