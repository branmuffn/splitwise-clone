import { createRequire } from 'node:module';
import http from 'node:http';
// Coming back online, second look 2026-12-23. Needs a production build running, like offline.mjs.
// Run: node tests/e2e/offline-back.mjs [firefox|chromium] [slow|clock|lost|date|hang]   (no part named: all five, one after the other)
//   slow   signal returns, but every answer takes 1.3 to 5 s: the page must not load anew, and what was typed stays
//   clock  the phone's clock is 5 minutes fast: a page must not refresh without end
//   lost   the expense was stored but the answer was an error; corrected from 30 to 35 and saved: it is 35, once
//   date   an expense kept offline keeps its own date when it is opened again
//   hang   the save never gets an answer (airplane mode with a VPN) and the page is loaded anew: the expense is there once, an edit too
const pw = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const which = process.argv[2] || 'firefox', only = process.argv[3], parts = ['slow', 'clock', 'lost', 'date', 'hang'];
const PORT = Number(new URL(process.env.SITE ?? 'http://localhost:3123').port), RELAY = PORT + 40 + (which === 'firefox' ? 4 : 0) + Math.max(0, parts.indexOf(only));
let mode = 'up', wait = 0; const socks = new Set(), seen = [];
const relay = http.createServer((q, r) => {
  seen.push({ method: q.method, url: q.url, rsc: Boolean(q.headers.rsc), ahead: Boolean(q.headers['next-router-prefetch']), page: q.headers['sec-fetch-mode'] === 'navigate' });
  if (mode === 'hang' && q.method === 'POST') { q.resume(); return; } // never reaches the site
  const f = http.request({ host: '127.0.0.1', port: PORT, path: q.url, method: q.method, headers: q.headers }, (x) => {
    if (mode === 'mute' && q.method === 'POST') { x.resume(); return; } // stored, but no answer ever comes
    if (mode === 'lost' && q.method === 'POST') { x.resume(); x.on('end', () => { r.writeHead(500, { 'content-type': 'text/plain' }); r.end('lost'); }); return; }
    setTimeout(() => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }, q.url.startsWith('/_next/') ? 0 : wait);
  });
  f.on('error', () => r.destroy()); q.pipe(f);
});
relay.on('connection', (c) => { if (mode === 'cut') return c.destroy(); socks.add(c); c.on('close', () => socks.delete(c)); });
await new Promise((ok) => relay.listen(RELAY, '127.0.0.1', ok));
const set = (m, ms = 0) => { mode = m; wait = ms; if (m === 'cut') socks.forEach((c) => c.destroy()); };
const B = `http://127.0.0.1:${RELAY}`, b = await pw[which].launch();
let fails = 0, me = null; // me: the one demo account all parts use (only so many can be made in an hour)
const ok = (n, c, i = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'} ${which}: ${n}`, c ? '' : i); };
async function phone(fast = 0) {
  set('up');
  const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, ...(which === 'chromium' ? { isMobile: true } : {}), ...(me ? { storageState: me.state } : {}) });
  await ctx.addInitScript((ms) => { try { localStorage.setItem('st-sw', '1'); } catch {} if (ms) { const now = Date.now; Date.now = () => now() + ms; } }, fast);
  const p = await ctx.newPage();
  if (me) await p.goto(B + me.group);
  else { await p.goto(B + '/login'); await p.getByText('Try the demo first').click(); await p.waitForURL(/\/groups\//, { timeout: 60000 }); }
  await p.evaluate(() => navigator.serviceWorker.ready);
  me ??= { group: new URL(p.url()).pathname, state: await ctx.storageState() };
  return { ctx, p, group: me.group };
}
const offline = async (ctx, p) => { set('cut'); if (which === 'chromium') await ctx.setOffline(true); await p.evaluate(() => dispatchEvent(new Event('offline'))).catch(() => {}); };
const online = async (ctx, p, ms) => { set('up', ms); if (which === 'chromium') await ctx.setOffline(false); await p.evaluate(() => dispatchEvent(new Event('online'))).catch(() => {}); };

const run = {
  async slow() {
    for (const kept of [true, false]) { // the saved copy, and a page that was open when the signal went
      const { ctx, p, group } = await phone(), name = kept ? 'saved copy' : 'open page';
      await p.goto(`${B}${group}/expenses/new`); await p.waitForTimeout(1500);
      await offline(ctx, p);
      if (kept) { await p.goto(`${B}${group}/expenses/new`, { waitUntil: 'commit' }).catch(() => {}); await p.waitForTimeout(1500); }
      await p.fill('#description', 'Taxi to the airport'); await p.fill('input[name="amount"]', '30');
      await p.evaluate(() => { window.__same = true; }); // gone once the page is loaded anew
      await online(ctx, p, 1300); await p.waitForTimeout(9000);
      ok(`slow line, ${name}: the page doesn't load anew`, await p.evaluate(() => window.__same === true));
      ok(`slow line, ${name}: what was typed is still there`, (await p.inputValue('#description')) === 'Taxi to the airport' && (await p.inputValue('input[name="amount"]')) === '30');
      ok(`slow line, ${name}: the Offline strip is gone`, !(await p.locator('[data-offline-strip]').isVisible().catch(() => false)));
      await ctx.close();
    }
    const { ctx, p, group } = await phone(); // nothing typed: the saved copy is replaced by the current page, without a load
    await p.goto(B + group); await p.waitForTimeout(1500); await offline(ctx, p);
    await p.goto(B + group, { waitUntil: 'commit' }).catch(() => {}); await p.waitForTimeout(1500);
    await p.evaluate(() => { window.__same = true; }); // gone once the page is loaded anew
    await online(ctx, p, 5000); await p.waitForTimeout(14000); // slower than the 4 seconds a tap gets
    ok('slow line, nothing typed: the group is current again, without loading anew', await p.evaluate(() => window.__same === true && document.documentElement.dataset.stKept === undefined), await p.evaluate(() => `same page: ${window.__same}, kept: ${document.documentElement.dataset.stKept}`));
    await ctx.close();
  },
  async clock() {
    const { ctx, p, group } = await phone(5 * 60000);
    await p.goto(B + '/'); await p.waitForTimeout(3000);
    seen.length = 0;
    await p.locator(`main a[href="${group}"]`).first().tap(); await p.waitForURL((u) => u.pathname === group); await p.waitForTimeout(6000);
    const n = seen.filter((x) => x.rsc && !x.ahead && x.url.split('?')[0] === group).length;
    ok('clock 5 minutes fast: the group is asked for at most twice', n <= 2, `${n} times in 6 s`);
    await ctx.close();
  },
  async lost() {
    const { ctx, p, group } = await phone(), what = `Taxi ${Date.now() % 100000}`;
    await p.goto(`${B}${group}/expenses/new`); await p.waitForTimeout(1200);
    await p.fill('#description', what); await p.fill('input[name="amount"]', '30');
    const save = () => p.evaluate(() => document.querySelector('main form').requestSubmit());
    set('lost'); await save(); await p.waitForTimeout(3500); set('up');
    ok('answer lost: the form is still there', /\/expenses\/new/.test(p.url()) && (await p.inputValue('input[name="amount"]').catch(() => '')) === '30', p.url());
    await p.fill('input[name="amount"]', '35'); await save();
    await p.waitForURL((u) => u.pathname === group, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1500);
    await p.goto(B + group); await p.waitForTimeout(1200);
    const rows = await p.locator('main a[href*="/expenses/"]').filter({ hasText: what }).allInnerTexts();
    ok('corrected to 35 and saved: it is 35, and there once', rows.length === 1 && /35\.00/.test(rows[0]), JSON.stringify(rows));
    await ctx.close();
  },
  async hang() {
    const { ctx, p, group } = await phone();
    const save = () => p.evaluate(() => document.querySelector('main form').requestSubmit());
    const back = async () => { // the page is loaded anew while the save hangs, then the line is good again
      await p.waitForTimeout(1500); await p.goto(B + group, { waitUntil: 'commit' }).catch(() => {}); set('up');
      await p.waitForTimeout(6000); await p.goto(B + group); await p.waitForTimeout(2500);
    };
    const rows = (what) => p.locator('main a[href*="/expenses/"]').filter({ hasText: what }).evaluateAll((all) => all.map((a) => a.innerText.replace(/\s+/g, ' ') + ' ' + a.getAttribute('href')));
    for (const [m, name] of [['hang', 'never reached the site'], ['mute', 'stored, but no answer']]) {
      const what = `Taxi ${m} ${Date.now() % 100000}`;
      await p.goto(`${B}${group}/expenses/new`); await p.waitForTimeout(1200);
      await p.fill('#description', what); await p.fill('input[name="amount"]', '30');
      set(m); await save(); await back();
      let list = await rows(what);
      ok(`${name}, page loaded anew: the expense is there once`, list.length === 1 && /30\.00/.test(list[0]) && !/will send/i.test(list[0]), JSON.stringify(list));
      const href = (list[0] ?? '').match(/\/groups\/\S+\/expenses\/[0-9a-f-]{36}/)?.[0];
      if (!href) continue;
      await p.goto(`${B}${href}/edit`); await p.waitForTimeout(1200);
      await p.fill('input[name="amount"]', '35'); set(m); await save(); await back();
      list = await rows(what);
      ok(`${name}, an edit: it is 35, once`, list.length === 1 && /35\.00/.test(list[0]) && !/will send/i.test(list[0]), JSON.stringify(list));
    }
    await ctx.close();
  },
  async date() {
    const { ctx, p, group } = await phone();
    await p.goto(`${B}${group}/expenses/new`); await p.waitForTimeout(1200);
    await offline(ctx, p);
    await p.fill('#description', 'Kept taxi'); await p.fill('input[name="amount"]', '30');
    await p.evaluate(() => { document.querySelectorAll('main form details').forEach((d) => { d.open = true; }); });
    await p.fill('input[name="expense_date"]', '2026-12-18');
    await p.evaluate(() => document.querySelector('main form').requestSubmit());
    await p.waitForURL((u) => u.pathname === group, { timeout: 15000 }).catch(() => {}); await p.waitForTimeout(1500);
    const id = await p.evaluate(() => { for (const v of Object.values(localStorage)) { try { const q = JSON.parse(v); if (Array.isArray(q) && q[0]?.entries) return q[0].id; } catch {} } return ''; });
    await p.goto(`${B}${group}/expenses/new#queued=${id}`, { waitUntil: 'commit' }).catch(() => {}); await p.waitForTimeout(2500);
    ok('an expense kept offline opens with its own date', Boolean(id) && (await p.inputValue('#description')) === 'Kept taxi' && (await p.inputValue('input[name="expense_date"]')) === '2026-12-18', `${id} ${await p.inputValue('input[name="expense_date"]').catch(() => '')}`);
    await ctx.close();
  },
};
for (const k of only ? [only] : parts) await run[k]().catch((e) => ok(k, false, e.message.slice(0, 300)));
console.log(fails ? `${fails} FAILED` : 'ALL PASS');
await b.close(); relay.close(); process.exit(fails ? 1 : 0);
