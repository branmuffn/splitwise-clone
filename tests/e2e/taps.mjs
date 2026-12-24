import { createRequire } from 'node:module';
// Every tap shows something within 100 ms, also when each request takes 400 ms longer (2026-12-24: Brian in China, the site in the
// US). Signs in with the one-click demo. Run: SITE=http://127.0.0.1:3123 node tests/e2e/taps.mjs [firefox|chromium]
const pw = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const SITE = process.env.SITE ?? 'http://localhost:3123', which = process.argv[2] || 'firefox', b = await pw[which].launch();
let fails = 0, late = 0;
const check = (n, ok, x = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${which} ${n}${x ? ` (${x})` : ''}`); };
const ctx = await b.newContext({ viewport: { width: 412, height: 860 }, hasTouch: true, serviceWorkers: 'block' });
await ctx.route((u) => u.origin === SITE && !u.pathname.startsWith('/_next/static'), async (r) => { await new Promise((ok) => setTimeout(ok, late)); r.continue().catch(() => {}); });
await ctx.addInitScript(() => {
  let at = 0; window.__first = null;
  addEventListener('pointerdown', () => { at = performance.now(); window.__first = null; }, true);
  new MutationObserver((l) => { if (!at || window.__first !== null) return; for (const m of l) { const e = m.target.nodeType === 1 ? m.target : m.target.parentElement; if (!e || e.closest('head, .sr-only, next-route-announcer, time, [title^="Updates appear"]')) continue; window.__first = performance.now() - at; return; } })
    .observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'open', 'hidden', 'disabled', 'style', 'data-going', 'aria-current', 'aria-pressed'] });
});
const p = await ctx.newPage(); p.setDefaultTimeout(20000);
await p.goto(`${SITE}/login`); await p.getByRole('button', { name: /demo/i }).first().tap();
await p.waitForURL((u) => /^\/groups\/[0-9a-f-]{36}$/.test(u.pathname)); const g = new URL(p.url()).pathname; late = 400;
// Firefox gives up on a new page while a tapped one is still on its way: ask again.
const open = async (path) => { for (let i = 0; ; i++) try { return await p.goto(SITE + path); } catch (e) { if (i === 3) throw e; await p.waitForTimeout(500); } };
// wait: how long the page is looked at before the tap. 300 ms = nothing is loaded ahead yet.
const tap = async (name, path, find, { wait = 300, before } = {}) => {
  if (path) await open(path); await p.waitForTimeout(wait); if (before) await before();
  const el = find(p).first(); await el.scrollIntoViewIfNeeded(); await el.tap({ noWaitAfter: true }); await p.waitForTimeout(110);
  const ms = await p.evaluate(() => window.__first).catch(() => 0); check(`${name} answers at once`, ms !== null && ms <= 100, ms === null ? 'nothing yet' : `${Math.round(ms)} ms`);
};
await tap('Settle up', g, (x) => x.locator(`a[href="${g}/settle"]`)); await p.waitForURL('**/settle');
await tap('By currency', `${g}/settle`, (x) => x.locator('nav a:has-text("By currency")')); await p.waitForURL('**pay=currency');
check('the picked tab is not dimmed anymore', (await p.locator('[data-going]').count()) === 0 || (await p.waitForTimeout(200), (await p.locator('[data-going]').count()) === 0));
await tap('Charts', g, (x) => x.locator(`a[href="${g}/stats"]`)); await tap('12 months', `${g}/stats`, (x) => x.locator('nav a:has-text("12 months")'));
await tap('+', g, (x) => x.locator('a[data-add]')); await tap('An expense', g, (x) => x.locator(`a[href^="${g}/expenses/"]:not([href$="new"])`)); await p.waitForURL(/expenses\/[0-9a-f-]{36}$/);
const expense = new URL(p.url()).pathname;
await tap('Mark paid', g, (x) => x.locator('a:has-text("Mark paid")')); await tap('All groups', g, (x) => x.locator('main a:has-text("All groups")')); await tap('The name of the app', `${g}/settings`, (x) => x.locator('header a[href="/"]'));
await tap('Your profile', '/', (x) => x.locator('header a[href="/profile"]')); await tap('A group', '/', (x) => x.locator(`main a[href="${g}"]`)); await tap('Friends', '/', (x) => x.locator('nav a:has-text("Friends")')); await tap('A friend', '/?tab=friends', (x) => x.locator('a[href^="/friends/"]:visible'));
await tap('Apply', g, (x) => x.locator('button:has-text("Apply")'), { before: async () => { await p.locator('summary:has-text("Search")').tap(); await p.fill('#q', 'dinner'); } }); await p.waitForURL('**q=dinner**');
await tap('Taking a filter off', null, (x) => x.locator('a[aria-label^="Remove filter"]'));
// A comment stands in the list at once, exactly once afterwards, and goes back into the box when it can't be saved.
await open(expense); await p.waitForTimeout(500); const words = `Bring towels ${Date.now()}`;
await p.fill('textarea[name=body]', words); await tap('Post comment', null, (x) => x.locator('button:has-text("Post comment")'), { wait: 0 });
check('the comment is there while it is sent', await p.locator(`p:has-text("${words}")`).isVisible() && await p.getByText('Sending…').isVisible());
await p.getByText('Sending…').waitFor({ state: 'detached' }); await p.waitForTimeout(300); check('and once after that', (await p.locator(`p:text-is("${words}")`).count()) === 1 && (await p.inputValue('textarea[name=body]')) === '');
await p.route('**/expenses/**', (r) => (r.request().method() === 'POST' ? r.abort() : r.fallback())); await p.fill('textarea[name=body]', 'Lost words'); await p.locator('button:has-text("Post comment")').tap();
await p.locator('main p:has-text("connection")').first().waitFor(); check('not saved: the words are back in the box, and nothing in the list says otherwise', (await p.inputValue('textarea[name=body]')) === 'Lost words' && (await p.locator('p:text-is("Lost words")').count()) === 0);
await p.unroute('**/expenses/**');
await tap('Sign out', '/', (x) => x.locator('header button:has-text("Sign out")'));
await b.close(); console.log(fails ? `${fails} failed` : 'every tap answers at once'); process.exit(fails ? 1 : 0);
