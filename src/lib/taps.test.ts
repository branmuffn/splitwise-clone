// Taps answer at once (2026-12-24): on a slow connection a tapped link showed nothing until the next page answered.
// tests/e2e/taps.mjs measures the same in both browsers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const script = /const tapScript = `([^`]+)`/.exec(read("../app/layout.tsx"))![1];

type El = { attrs: Set<string>; setAttribute(n: string): void; removeAttribute(n: string): void; hasAttribute(n: string): boolean; closest(s: string): El | null; href: string; origin: string; target: string };
function page(href = "https://x.test/groups/1") {
  const on: Record<string, (e: unknown) => void> = {}, ticks: (() => void)[] = [];
  const location = { href, origin: "https://x.test" };
  vm.runInNewContext(script, { location, addEventListener: (n: string, f: (e: unknown) => void) => { on[n] = f; }, setInterval: (f: () => void) => ticks.push(f), clearInterval: (i: number) => { if (i) ticks[i - 1] = () => {}; } });
  const link = (to: string, o: Partial<El> & { download?: boolean } = {}): El => {
    const attrs = new Set<string>(o.download ? ["download"] : []);
    const el: El = { attrs, href: new URL(to, href).href, origin: new URL(to, href).origin, target: "", setAttribute: (n) => void attrs.add(n), removeAttribute: (n) => void attrs.delete(n), hasAttribute: (n) => attrs.has(n), closest: () => el, ...o };
    return el;
  };
  return { location, on, link, tick: () => ticks.forEach((f) => f()), click: (el: El, o = {}) => on.click({ target: el, button: 0, ...o }) };
}
const going = (el: El) => el.attrs.has("data-going");

test("a tapped link is marked at once and until the address changes", () => {
  const p = page(), a = p.link("/groups/1/settle");
  p.click(a); assert.ok(going(a));
  p.tick(); assert.ok(going(a));
  p.location.href = a.href; p.tick(); assert.ok(!going(a));
});
test("the last tap counts, and a page that never comes doesn't stay marked", () => {
  const p = page(), a = p.link("/a"), b = p.link("/b");
  p.click(a); p.click(b); assert.deepEqual([going(a), going(b)], [false, true]);
  for (let i = 0; i < 201; i++) p.tick();
  assert.ok(!going(b));
});
test("no mark for what doesn't leave this page: a tab, a jump, a new window, a download, another site, a mail", () => {
  const p = page();
  for (const el of [p.link("/groups/1"), p.link("/groups/1#members"), p.link("/x", { target: "_blank" }), p.link("/x", { download: true }), p.link("https://other.test/"), p.link("mailto:a@example.com")]) { p.click(el); assert.ok(!going(el), el.href); }
  const a = p.link("/x"); p.click(a, { metaKey: true }); assert.ok(!going(a));
});
test("a form that loads a page marks its button; one the app sends itself doesn't (it says Saving…)", () => {
  const p = page(), b = p.link("/"), c = p.link("/");
  p.on.submit({ defaultPrevented: false, submitter: b }); assert.ok(going(b));
  p.on.submit({ defaultPrevented: true, submitter: c }); assert.ok(!going(c));
});
test("everything that can be tapped has a pressed look", () => {
  const css = read("../app/globals.css");
  assert.match(css, /:is\(a\[href\], button, summary, label:has\([^{]+\)\):active, \[data-going\], fieldset:disabled > \* \{ opacity: 0\.6; transition-duration: 0s \}/);
});
test("one look-up of the signed-in person per page, and one trip for a group", () => {
  assert.match(read("./supabase/server.ts"), /export const getCurrentUser = cache\(/);
  for (const f of ["./group-data.ts", "./friend-data.ts", "../app/page.tsx"]) {
    const s = read(f), start = s.indexOf("const first = read();"), user = s.indexOf("getCurrentUser()", start);
    assert.ok(start > 0 && user > start, f); // the reading starts before anything is waited for
    assert.match(s, /\? await read\(\) : await first/, f); // and is done again only when repeating expenses were added
  }
});
test("live again after a break fetches what was missed; a hidden page waits until it is looked at", () => {
  const s = read("../components/live-refresh.tsx");
  assert.match(s, /if \(joined\) refresh\(\);\s*joined = true;/);
  assert.match(s, /if \(document\.hidden\) \{ missed = true; return; \}/);
});
test("the amount above the highest month takes no room from its bar", () => {
  assert.match(read("../app/groups/[id]/stats/page.tsx"), /c\.key === maxKey && c\.value > 0 && <span className="absolute bottom-full /);
});
