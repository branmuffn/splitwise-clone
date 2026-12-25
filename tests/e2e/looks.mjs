import { createRequire } from 'node:module';
import http from 'node:http';
import { Browser, check, failureCount, memberIds, run, SITE } from './helpers.mjs';
// The looks Brian picked on 2026-12-22 (T1-T4, T6; T5 when BOOM=/a-page-that-breaks), with real accounts named "E2E …".
// Needs a production build running. Run: SITE=http://127.0.0.1:3123 node tests/e2e/looks.mjs [firefox|chromium]
// OUT=/folder saves pictures. A relay on SITE's port + 40 stands in for a slow connection.
const pw = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const which = process.argv[2] || 'firefox', PORT = Number(new URL(SITE).port), RELAY = PORT + 40 + (which === 'firefox' ? 1 : 0);
let late = 0;
const relay = http.createServer((q, r) => { const f = http.request({ host: '127.0.0.1', port: PORT, path: q.url, method: q.method, headers: q.headers }, (x) => setTimeout(() => { r.writeHead(x.statusCode, x.headers); x.pipe(r); }, late)); f.on('error', () => r.destroy()); q.pipe(f); });
await new Promise((ok) => relay.listen(RELAY, '127.0.0.1', ok));
const L = `http://127.0.0.1:${RELAY}`;
const O = new Browser('Alex'), D = new Browser('Dana'), S = new Browser('Sam');
const alex = `E2E Alex ${run}`, dana = `E2E Dana ${run}`, sam = `E2E Sam ${run}`;
await O.submit('/start', 'name', { name: alex });
let r = await O.submit('/', 'name', { name: `Lake weekend ${run}`, currency: 'USD' });
const g = r.url.pathname, code = /tracking-\[0\.3em\][^>]*>([A-Z0-9]{6,12})/.exec(r.html)?.[1];
await D.submit(`/join/${code}`, 'name', { name: dana }); await S.submit(`/join/${code}`, 'name', { name: sam });
const form = async (who, path, marker) => { const p = await who.get(path); return { html: p.html, form: who.forms(p.html).find((f) => f.includes(`name="${marker}"`)) }; };
const f0 = await form(O, `${g}/expenses/new`, 'description'), id = memberIds(f0.html);
const add = (description, amount, who) => O.post(`${g}/expenses/new`, f0.form, { description, amount, currency: 'USD', paid_by: id[alex], category: 'general', expense_date: '2026-12-17', notes: '', split_type: 'equal', ...Object.fromEntries(who.map((n) => [`include_${id[n]}`, 'on'])) });
await add('Boat rental', '120', [alex, dana, sam]); await add('Groceries', '84', [alex, dana]);
await S.submit(`${g}/settle`, 'note', { from_user: id[sam], to_user: id[alex], amount: '40', currency: 'USD', paid_on: '2026-12-18', note: '' }, true);
r = await S.click(`${g}/settings`, 'Leave group'); check('Sam settled and left', r.url.pathname === '/', r.url.href);
r = await O.get(g);
const link = (t) => new RegExp(`href="(${g}/expenses/[0-9a-f-]{36})"(?:(?!</a>)[\\s\\S])*?${t}`).exec(r.html)?.[1];
const boat = link('Boat rental'), food = link('Groceries');
const b = await pw[which].launch(), size = { width: 412, height: 860 };
const shot = async (p, n) => { if (process.env.OUT) await p.screenshot({ path: `${process.env.OUT}/${which}-${n}.png` }); };
const as = async (who, colorScheme = 'light') => { const c = await b.newContext({ viewport: size, colorScheme, hasTouch: true }); await c.addCookies([...who.jar].map(([name, value]) => ({ name, value, domain: '127.0.0.1', path: '/' }))); await c.addInitScript(() => { try { localStorage.setItem('st-sw', '1'); } catch {} }); return c; };
const step = async (n, fn) => { try { await fn(); } catch (e) { check(`${which}: ${n}`, false, String(e.message).split('\n').slice(0, 3).join(' ')); } };
const dark = await as(O, 'dark'), light = await as(O);
await step('T1', async () => {
  const p = await dark.newPage(); await p.goto(`${L}${food}/edit`); await p.waitForTimeout(800);
  const e = await form(D, `${food}/edit`, 'description');
  await D.post(`${food}/edit`, e.form, { description: 'Groceries', amount: '84.00', currency: 'USD', paid_by: id[dana], category: 'general', expense_date: '2026-12-17', notes: '', split_type: 'equal', [`include_${id[alex]}`]: 'on', [`include_${id[dana]}`]: 'on' });
  await p.locator('form button[type=submit]:has-text("Save changes")').tap(); await p.locator('[data-clash]').waitFor({ timeout: 15000 });
  const t = await p.locator('[data-clash]').innerText(); check(`${which}: T1 the sheet says who paid in each version`, t.includes(`Different: paid by ${alex} (you)`) && t.includes(`Different: paid by ${dana}`), t);
  const c = await p.locator('[data-clash] [role=dialog]').evaluate((x) => [getComputedStyle(x).backgroundColor, getComputedStyle(x.querySelector('h2')).color]); check(`${which}: T1 dark sheet`, !/255, 255, 255/.test(c[0]), c.join(' '));
  await shot(p, 'T1'); await p.locator('text=Keep the saved one').tap(); await p.waitForURL(`**${food}`); await p.close();
});
await step('T2', async () => {
  const p = await light.newPage(); await p.goto(`${L}${boat}/edit`); await p.waitForTimeout(800); await shot(p, 'T2');
  const t = await p.locator('main').innerText(); check(`${which}: T2 says who left, and shows their share`, t.includes(`${sam} left the group.`) && new RegExp(`${sam} \\(left\\)\\s*\\$40\\.00`).test(t), t.slice(0, 400));
  check(`${which}: T2 amount can't be focused`, await p.evaluate(() => { const a = document.getElementById('amount'); a.focus(); return document.activeElement !== a; }));
  await p.fill('#description', 'Boat rental, 2 days'); await p.locator('button:has-text("Save changes")').tap(); await p.waitForURL(`**${boat}`, { timeout: 15000 }); await p.locator('text=Boat rental, 2 days').first().waitFor({ timeout: 9000 }).catch(() => {}); check(`${which}: T2 the title can still be changed`, (await p.locator('main').innerText()).includes('Boat rental, 2 days')); await p.close();
});
await step('T3', async () => {
  const p = await light.newPage(); await p.goto(L + g); await p.waitForTimeout(800);
  await p.evaluate(([gid, gone, a, d]) => { const id = crypto.randomUUID(); localStorage.setItem('st-off-queue', JSON.stringify([{ id, groupId: gid, expenseId: null, base: null, at: Date.now(), error: 'The payer must be a group member.', summary: { description: 'Firewood', amount: '24.00', currency: 'USD' }, entries: Object.entries({ description: 'Firewood', amount: '24.00', currency: 'USD', paid_by: gone, category: 'general', expense_date: '2026-12-19', notes: 'dry', split_type: 'equal', repeat_interval: 'none', [`include_${a}`]: 'on', [`include_${d}`]: 'on' }) }])); window.dispatchEvent(new Event('st-offline-queue')); }, [g.split('/')[2], id[sam], id[alex], id[dana]]);
  const box = p.locator('[data-pending-expenses]'); await box.scrollIntoViewIfNeeded(); await shot(p, 'T3');
  await box.locator('text=Try again').tap(); await p.waitForTimeout(400); await box.locator('text=Not sent: The payer must be a group member.').waitFor({ timeout: 15000 }); check(`${which}: T3 Try again sends it, and says why when it is refused again`, true);
  await box.locator('a:has-text("Edit")').tap(); await p.waitForURL('**/expenses/new#queued=*'); await p.waitForTimeout(1200);
  check(`${which}: T3 Edit fills in what was typed`, (await p.inputValue('#description')) === 'Firewood' && (await p.inputValue('#amount')) === '24.00' && (await p.inputValue('#notes')) === 'dry'); await shot(p, 'T3-edit');
  await p.locator('button:has-text("Add expense")').tap(); await p.waitForURL((u) => u.pathname === g, { timeout: 15000 }); await p.waitForTimeout(1500);
  const t = await p.locator('main').innerText(); check(`${which}: T3 saved once, nothing left waiting`, t.split('Firewood').length === 2 && (await p.locator('[data-pending-expenses]').count()) === 0, String(t.split('Firewood').length)); await p.close();
});
await step('T4', async () => {
  const p = await light.newPage(); await p.goto(L + g); await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500); await p.reload(); await p.waitForTimeout(1500);
  late = 6500; await p.goto(L + g, { waitUntil: 'commit' }); const s = p.locator('[data-offline-strip]'); await s.waitFor({ timeout: 9000 }); await p.waitForTimeout(300);
  const t = `${await s.innerText()} | ${await p.locator('main').innerText()}`; check(`${which}: T4 a slow page says slow, not offline`, /Slow connection\. Showing your copy from/.test(t) && /Updating…/.test(t) && !/Offline/.test(t), t.slice(0, 200)); await shot(p, 'T4'); late = 0; await p.close();
});
await step('T6', async () => {
  const c = await b.newContext({ viewport: size, hasTouch: true }), p = await c.newPage(); await p.goto(L + '/login'); await p.getByText('Try the demo first').click(); await p.waitForURL(/\/groups\//, { timeout: 60000 });
  await p.goto(`${L}/join/${code}`); await p.waitForTimeout(600); await shot(p, 'T6'); await p.fill('#name', `E2E Joe ${run}`); await p.locator('button:has-text("Join with your own name")').tap(); await p.waitForURL((u) => u.pathname === g, { timeout: 20000 }); await p.locator('text=You joined the group').first().waitFor({ timeout: 20000 }).catch(() => {}); await p.locator('summary:has-text("Everyone")').first().tap().catch(() => {}); await p.waitForTimeout(300);
  const t = await p.locator('body').innerText(); check(`${which}: T6 one tap leaves the demo and joins with the typed name`, t.includes(`E2E Joe ${run}`) && !/Demo account|demo account/.test(t), t.slice(0, 1200).replaceAll("\n", " | ")); await c.close();
});
await step('left', async () => { // Brian 2026-12-24: no deleting what someone who left was part of, until they are back
  const p = await light.newPage(); const del = async () => { await p.goto(L + boat); await p.waitForTimeout(800); await p.locator('main button:text-is("Delete")').first().tap(); await p.waitForTimeout(400); const yes = p.locator('[role=dialog] button:has-text("Delete"), [role=alertdialog] button:has-text("Delete"), dialog button:has-text("Delete")'); if (await yes.count()) await yes.last().tap(); };
  p.on('dialog', (d) => d.accept());
  await del(); await p.locator(`text=${sam} left the group, so this expense can't be deleted`).waitFor({ timeout: 15000 }); check(`${which}: an old expense with someone who left stays, and says why`, true); await shot(p, 'left');
  r = await S.click(`/join/${code}`, 'Join[^<]*'); check('Sam is back with the same link', r.url.pathname === g, r.url.href);
  await del(); await p.waitForURL((u) => u.pathname === g, { timeout: 15000 }); check(`${which}: once they are back, it can be deleted`, true); await p.close();
});
await step('queue', async () => { // 2026-12-24: one the site stumbles over must not hold back the ones behind it
  const p = await light.newPage(); let hit = 0; await p.route('**/groups/**', async (q) => { if (q.request().method() === 'POST' && (q.request().postData() || '').includes('Stumbles')) { hit++; await q.fulfill({ status: 500, body: 'no' }); } else await q.continue(); });
  await p.goto(L + g); await p.waitForTimeout(800);
  await p.evaluate(([gid, a, d]) => { const one = (description) => ({ id: crypto.randomUUID(), groupId: gid, expenseId: null, base: null, at: Date.now(), summary: { description, amount: '10.00', currency: 'USD' }, entries: Object.entries({ description, amount: '10.00', currency: 'USD', paid_by: a, category: 'general', expense_date: '2026-12-20', notes: '', split_type: 'equal', repeat_interval: 'none', [`include_${a}`]: 'on', [`include_${d}`]: 'on' }) }); localStorage.setItem('st-off-queue', JSON.stringify([one('Stumbles'), one('Goes through')])); window.dispatchEvent(new Event('st-offline-queue')); window.dispatchEvent(new Event('st-send-now')); }, [g.split('/').pop(), id[alex], id[dana]]);
  const names = () => p.evaluate(() => JSON.parse(localStorage.getItem('st-off-queue') || '[]').map((x) => x.summary.description).join()); for (let i = 0; i < 40 && (await names()) !== 'Stumbles'; i++) await p.waitForTimeout(400);
  check(`${which}: a stuck expense stays, the one behind it is sent`, hit > 0 && (await names()) === 'Stumbles', `${hit} ${await names()}`); await p.evaluate(() => localStorage.removeItem('st-off-queue')); await p.close();
});
if (process.env.BOOM) await step('T5', async () => {
  const p = await light.newPage(); await p.goto(L + process.env.BOOM); await p.locator('text=Something went wrong on this page').waitFor({ timeout: 10000 }); await p.waitForTimeout(1500); const t = await p.locator('body').innerText(); check(`${which}: T5 a broken page keeps the green bar and has two ways on`, /Sign out/.test(t) && /Try again/.test(t) && /Go to your groups/.test(t), t.slice(0, 200)); await shot(p, 'T5'); await p.locator('text=Go to your groups').tap(); await p.waitForURL((u) => u.pathname === '/'); await p.locator('text=Your groups').first().waitFor({ state: 'attached', timeout: 9000 }); await p.close();
});
await b.close(); relay.closeAllConnections?.(); relay.close(); console.log(failureCount() ? `${failureCount()} FAILURES` : 'ALL PASS'); process.exit(failureCount() ? 1 : 0);
