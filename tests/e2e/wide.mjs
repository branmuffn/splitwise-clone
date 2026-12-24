import { createRequire } from 'node:module';
// No page is wider than the phone, also with large text (2026-12-24: on a group page "Delete" and the amounts stuck out by
// 18 px at 360 px with 130 % text). Signs in with the one-click demo. Needs a production build running.
// Run: SITE=http://127.0.0.1:3123 node tests/e2e/wide.mjs [firefox|chromium]
const pw = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)('playwright');
const SITE = process.env.SITE ?? 'http://localhost:3123', which = process.argv[2] || 'firefox', b = await pw[which].launch();
let fails = 0, state = null;
for (const [width, text] of [[360, 130], [412, 150], [360, 100], [320, 100]]) {
  const ctx = await b.newContext({ viewport: { width, height: 780 }, serviceWorkers: 'block', reducedMotion: 'reduce', ...(state ? { storageState: state } : {}) }), p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  if (!state) {
    await p.goto(`${SITE}/login`); await p.getByRole('button', { name: /demo/i }).first().click();
    await p.waitForURL((u) => u.pathname.startsWith('/groups/')); state = await ctx.storageState();
  }
  await p.goto(`${SITE}/`);
  const group = await p.evaluate(() => [...document.querySelectorAll('a[href^="/groups/"]')].map((a) => a.getAttribute('href')).find((h) => /^\/groups\/[0-9a-f-]{36}$/.test(h)));
  await p.goto(SITE + group);
  const expense = await p.evaluate(() => document.querySelector('a[href*="/expenses/"]:not([href$="/new"])')?.getAttribute('href'));
  for (const u of ['/', group, `${group}/settle`, `${group}/expenses/new`, expense, `${group}/settings`, `${group}/activity`, `${group}/charts`, '/profile'].filter(Boolean)) {
    await p.goto(SITE + u, { waitUntil: 'domcontentloaded' });
    await p.addStyleTag({ content: `html { font-size: ${text}% !important }` }); await p.waitForTimeout(200);
    const out = await p.evaluate(() => {
      const w = document.documentElement.clientWidth, over = document.documentElement.scrollWidth - w;
      const worst = [...document.querySelectorAll('main *')].filter((e) => e.getBoundingClientRect().right > w + 1).at(-1);
      return over > 0 ? `${over} px too wide: ${(worst?.textContent ?? '').trim().slice(0, 40)}` : '';
    });
    if (out) fails++;
    if (process.env.OUT && u === group) await p.screenshot({ path: `${process.env.OUT}/${which}-${width}-${text}.png`, fullPage: true });
    console.log(`${out ? 'FAIL' : 'PASS'} ${which} ${width} px, ${text} % text: ${u.replace(group, '/group')}`, out);
  }
  await ctx.close();
}
await b.close(); console.log(fails ? `${fails} failed` : 'all pages fit'); process.exit(fails ? 1 : 0);
