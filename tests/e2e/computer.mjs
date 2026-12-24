import { createRequire } from 'node:module';
// The looks for a computer (P6 to P12, Brian 2026-12-24): which part stands beside which at 1024 to 1920 px, one column in the
// phone's order below that, and nothing past the edge, also with large text and long names. Signs in with the one-click demo.
// Needs a production build running. Run: SITE=http://127.0.0.1:3123 node tests/e2e/computer.mjs [firefox|chromium]
const pw = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const SITE = process.env.SITE ?? 'http://localhost:3123', which = process.argv[2] || 'firefox', b = await pw[which].launch();
let fails = 0;
const check = (n, ok, x = '') => { if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} ${which} ${n}${ok ? '' : ' ' + x}`); };
const ctx = await b.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: 'block', reducedMotion: 'reduce' }), p = await ctx.newPage();
p.setDefaultTimeout(20000);
await p.goto(`${SITE}/login`); await p.getByRole('button', { name: /demo/i }).first().click();
await p.waitForURL((u) => /^\/groups\/[0-9a-f-]{36}$/.test(u.pathname)); const group = new URL(p.url()).pathname;
await p.goto(SITE + group);
const expense = await p.evaluate(() => [...document.querySelectorAll('a[href*="/expenses/"]:not([href$="/new"])')].find((a) => /💬/.test(a.textContent)).getAttribute('href'));
// What stands where: the card or part that holds these words (its own words, not a pop-up's).
const measure = (words) => p.evaluate((words) => Object.fromEntries(Object.entries(words).map(([k, sel]) => {
  const [css, text] = Array.isArray(sel) ? sel : [sel];
  const e = [...document.querySelectorAll(css)].filter((x) => x.getClientRects().length && (!text || x.textContent.trim().startsWith(text)))[0];
  const r = e?.getBoundingClientRect(); return [k, r && { l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top + scrollY), b: Math.round(r.bottom + scrollY) }];
})), words);
// On a busy computer a part can come a moment after the page: measured once all of them are there (at most 6 seconds).
const boxes = async (words) => { let x; for (let i = 0; i < 40; i++) { x = await measure(words); if (Object.entries(x).every(([k, v]) => v || k === 'inside')) break; await p.waitForTimeout(150); } return x; };
const pages = [
  ['home', '/', { left: ['main h2', 'Groups ('], right: ['main p', 'You are owed'], under: ['main h2', 'Friends ('] }],
  ['settle up', `${group}/settle`, { left: ['main h2', 'Suggested payments'], right: '[data-settle-form]', inside: '#from_user' }],
  ['add an expense', `${group}/expenses/new`, { left: ['main label', 'Description'], right: ['main h2', 'Split'], leftUnder: ['main summary', 'More details'], bar: '[data-save-bar]' }],
  ['edit an expense', `${expense}/edit`, { left: ['main label', 'Description'], right: ['main h2', 'Split'], bar: '[data-save-bar]' }],
  ['one expense', expense, { left: 'main h1', right: ['main h2', 'Comments'], leftUnder: ['main h2', 'Split '] }],
  ['settings', `${group}/settings`, { left: ['main label', 'Group name'], right: ['main h2', 'Invite code'], under: ['main h2', 'Members'], leftUnder: ['main h2', 'Danger zone'] }],
  ['charts', `${group}/stats`, { left: ['main h2', 'Spending by category'], right: ['main h2', 'Spending by month'], leftUnder: ['main h2', 'Who paid'] }],
];
for (const [name, path, parts] of pages) {
  await p.setViewportSize({ width: 1440, height: 900 }); await p.goto(SITE + path); await p.waitForTimeout(300);
  for (const width of [1024, 1280, 1440, 1920]) {
    await p.setViewportSize({ width, height: 900 }); await p.waitForTimeout(80);
    const x = await boxes(parts), mid = width / 2;
    const beside = x.left && x.right && x.left.l < mid && x.right.l > x.left.l + 200 && x.right.t < x.left.t + 120;
    const under = (!x.under || (x.under.l === x.right.l || Math.abs(x.under.l - x.right.l) < 60) && x.under.t > x.right.t) && (!x.leftUnder || x.leftUnder.l < mid && x.leftUnder.t > x.left.t);
    check(`${name} at ${width}: two columns`, beside && under, JSON.stringify(x));
    if (x.bar) check(`${name} at ${width}: the bar is as wide as both`, x.bar.l < x.left.l && x.bar.r > x.right.r, JSON.stringify(x));
    if (parts.inside) check(`${name} at ${width}: the form is open`, Boolean(x.inside));
    const over = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth); check(`${name} at ${width}: fits`, over <= 0, `${over} px too wide`);
  }
  // Long names and large text: change the words on the page itself, so no strange data is saved anywhere.
  for (const [width, pct] of [[1024, 150], [1440, 130]]) {
    await p.setViewportSize({ width, height: 900 });
    const out = await p.evaluate((pct) => {
      document.documentElement.style.fontSize = `${pct}%`;
      const w = document.createTreeWalker(document.querySelector('main'), NodeFilter.SHOW_TEXT);
      while (w.nextNode()) if (/^(Sam|Riley|Beach house rental)$/.test(w.currentNode.data.trim())) w.currentNode.data = 'Maximiliana-Alexandra Featherstonehaugh-Cholmondeley Wolfeschlegelsteinhausen';
      const over = document.documentElement.scrollWidth - document.documentElement.clientWidth;
      const card = [...document.querySelectorAll('main .rounded-2xl *')].find((e) => e.getClientRects().length && !e.closest('.sr-only, [role=tooltip], dialog, select') && e.getBoundingClientRect().right > e.closest('.rounded-2xl').getBoundingClientRect().right + 2);
      return over > 0 ? `${over} px too wide` : card ? `sticks out of its card: ${card.tagName} ${card.textContent.slice(0, 50)}` : '';
    }, pct);
    check(`${name} at ${width}, ${pct} % text, long names: fits`, !out, out);
    await p.evaluate(() => { document.documentElement.style.fontSize = ''; });
  }
  for (const width of [412, 1023]) {
    await p.setViewportSize({ width, height: 900 }); await p.goto(SITE + path); await p.waitForTimeout(250);
    if (name === 'home') { const n = await p.locator('main nav').isVisible(), f = await p.getByText('Friends (', { exact: false }).count(); check(`home at ${width}: one list and the two tabs`, n && f > 0 && !(await p.locator('main a[href^="/friends/"]').first().isVisible())); continue; }
    if (name === 'settle up') check(`settle up at ${width}: the form is folded`, !(await p.locator('#from_user').isVisible()));
    const x = await boxes(parts); check(`${name} at ${width}: one column`, x.right.t > x.left.t + 40 && (!x.leftUnder || x.leftUnder.t > x.left.t), JSON.stringify(x));
  }
}
await b.close(); console.log(fails ? `${fails} failed` : 'every page as picked'); process.exit(fails ? 1 : 0);
