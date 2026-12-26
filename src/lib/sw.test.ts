// The service worker (public/sw.js) run in a sandbox: a fake cache, a fake site and a fake clock. Review 2026-12-21, H7 + M5.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import vm from "node:vm";

const code = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const SITE = "https://split-tea.test";
type Timer = { at: number; fn: () => void };
const tick = () => new Promise((r) => setImmediate(r));

function phone() {
  const stores = new Map<string, Map<string, Response>>();
  const timers: Timer[] = [];
  const listeners: Record<string, (e: unknown) => void> = {};
  const p = {
    now: Date.parse("2026-12-21T09:00:00Z"),
    // What the site answers: text now, or a promise (slow), or an error (no connection).
    site: (async () => { throw new TypeError("Failed to fetch"); }) as (url: string) => Promise<Response>,
    asked: [] as string[],
  };
  const pathOf = (x: unknown) => { const u = new URL(typeof x === "string" ? x : (x as { url: string }).url, SITE); return u.pathname + u.search; };
  const cache = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map());
    const m = stores.get(name)!;
    const find = (x: unknown, o?: { ignoreSearch?: boolean }) => [...m].filter(([k]) => (o?.ignoreSearch ? k.split("?")[0] === pathOf(x).split("?")[0] : k === pathOf(x))).map(([, r]) => r.clone());
    return { put: async (x: unknown, r: Response) => { m.set(pathOf(x), r); }, match: async (x: unknown, o?: { ignoreSearch?: boolean }) => find(x, o)[0], matchAll: async (x: unknown, o?: { ignoreSearch?: boolean }) => find(x, o), delete: async (x: unknown) => m.delete(pathOf(x)) };
  };
  class FakeDate extends Date { static now() { return p.now; } }
  const self = {
    addEventListener: (k: string, fn: (e: unknown) => void) => { listeners[k] = fn; },
    skipWaiting: () => {}, clients: { claim: async () => {} }, registration: {},
  };
  vm.runInNewContext(code, {
    self, location: { origin: SITE }, URL, Response, Headers, Request, Promise, AbortController, Date: FakeDate,
    caches: {
      open: async (n: string) => cache(n), keys: async () => [...stores.keys()], delete: async (n: string) => stores.delete(n),
      match: async (x: unknown, o?: { cacheName?: string; ignoreSearch?: boolean }) => (o?.cacheName ? cache(o.cacheName).match(x, o) : undefined),
    },
    fetch: (x: unknown) => { p.asked.push(pathOf(x)); return p.site(pathOf(x)); },
    setTimeout: (fn: () => void, ms: number) => { const t = { at: p.now + ms, fn }; timers.push(t); return t; },
    clearTimeout: (t: Timer) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
  });
  const later: Promise<unknown>[] = [];
  return Object.assign(p, {
    stores,
    async wait(ms: number) {
      const end = p.now + ms;
      for (;;) {
        await tick(); await tick();
        const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!next) break;
        timers.splice(timers.indexOf(next), 1);
        p.now = next.at; next.fn();
      }
      p.now = end; await tick(); await tick();
    },
    open(path: string, cache = "default") {
      const out: { answer?: Promise<Response> } = {};
      listeners.fetch({ request: { url: SITE + path, method: "GET", mode: "navigate", cache, headers: new Headers() }, respondWith: (r: Promise<Response>) => { out.answer = Promise.resolve(r); }, waitUntil: (x: Promise<unknown>) => { later.push(x); } });
      return out.answer;
    },
    // A tap on a link inside the app: Next asks for the page's data. ahead: Next loading it before anyone taps.
    // from: the address of the page that asks (the same one: a refresh in the background).
    tap(path: string, ahead = false, from = "") {
      const out: { answer?: Promise<Response> } = {}, headers = new Headers({ rsc: "1", ...(ahead ? { "next-router-prefetch": "1" } : {}) });
      listeners.fetch({ request: { url: SITE + path, method: "GET", mode: "cors", headers, referrer: from && SITE + from }, respondWith: (r: Promise<Response>) => { out.answer = Promise.resolve(r); }, waitUntil: () => {} });
      return out.answer!;
    },
    async tell(data: unknown) { listeners.message?.({ data, waitUntil: (x: Promise<unknown>) => { later.push(x); } }); for (let i = 0; i < 8; i++) await tick(); },
    settle: () => Promise.allSettled(later),
  });
}
const page = (text: string) => new Response(`<!DOCTYPE html><html lang="en" class="x"><body>${text}</body></html>`, { headers: { "content-type": "text/html; charset=utf-8", "content-encoding": "br" } });
const html = (text: string) => async () => page(text);
const down = async () => { throw new TypeError("Failed to fetch"); };

test("a page opened with a connection is kept, and shown with its own time when there is none", async () => {
  const p = phone();
  p.site = html("owe $50");
  assert.match(await (await p.open("/groups/1"))!.text(), /owe \$50/);
  await p.settle();
  const saved = p.now;
  p.now += 3 * 864e5;
  p.site = down;
  const kept = await (await p.open("/groups/1"))!.text();
  assert.match(kept, /owe \$50/);
  assert.match(kept, new RegExp(`<html data-st-kept="${saved}" lang="en"`));
});

test("H7: a page opened by a tap inside the app is kept when the page asks for it", async () => {
  const p = phone();
  p.site = html("group");
  await p.tell({ type: "keep", url: "/groups/7" });
  p.site = down;
  assert.match(await (await p.open("/groups/7"))!.text(), /<body>group</);
});

test("H7: the app files of such a page are kept with it (the first visit loads them before the worker is in charge)", async () => {
  const p = phone();
  p.site = async (u) => (u.startsWith("/_next/") ? new Response("js", { headers: { "content-type": "text/javascript" } }) : page('<script src="/_next/static/chunks/a.js"></script><script>x("/_next/static/chunks/a.js")</script>'));
  await p.tell({ type: "keep", url: "/groups/7" });
  await p.settle();
  assert.deepEqual([...p.stores.get("st-files-v1")!.keys()], ["/_next/static/chunks/a.js"]);
  await p.tell({ type: "keep", url: "/groups/7" });
  await p.settle();
  assert.equal(p.asked.filter((u) => u.startsWith("/_next/")).length, 1);
});

test("H7: a notice in the address doesn't leave an older copy under the plain address", async () => {
  const p = phone();
  p.site = html("before");
  await (await p.open("/groups/1"))!.text(); await p.settle();
  p.site = html("after paying");
  await p.tell({ type: "keep", url: "/groups/1?paid=1" });
  assert.equal(p.asked.at(-1), "/groups/1"); // without the notice, so "Payment recorded." doesn't come back offline
  p.site = down;
  assert.match(await (await p.open("/groups/1"))!.text(), /after paying/);
});

test("H7: a slow answer shows the kept copy (marked), and is kept for next time", async () => {
  const p = phone();
  p.site = html("monday");
  await (await p.open("/groups/1"))!.text(); await p.settle();
  let answer!: (r: Response) => void;
  p.site = () => new Promise((ok) => { answer = ok; });
  const shown = p.open("/groups/1")!;
  await p.wait(4100);
  assert.match(await (await shown).text(), /data-st-kept="\d+"[^]*monday/);
  answer(page("thursday"));
  await p.settle();
  p.site = down;
  assert.match(await (await p.open("/groups/1"))!.text(), /thursday/);
});

// Brian, 2026-12-26: "why does split tea load so slowly". From China a page took seconds while its copy lay ready.
test("the kept copy shows after 0.8 s, and one slow page doesn't count as offline", async () => {
  const p = phone();
  p.site = html("monday");
  await (await p.open("/groups/1"))!.text(); await p.settle();
  let answer!: (r: Response) => void;
  p.site = () => new Promise((ok) => { answer = ok; });
  const shown = p.open("/groups/1")!;
  await p.wait(700); assert.equal(await done(shown), undefined);
  await p.wait(200); assert.match(await (await done(shown))!.text(), /monday/);
  const t = p.tap("/groups/1?_rsc=a", false, "/"); await p.wait(2000); assert.equal(await done(t), undefined); // still gets its 4 seconds
  answer(new Response("data")); assert.equal(await (await done(t))!.text(), "data");
});

test("right after saving, or loading the page again by hand, the fresh page gets 4 seconds", async () => {
  for (const [path, cache] of [["/groups/1?paid=1", "default"], ["/groups/1", "no-cache"], ["/groups/1", "reload"]]) {
    const p = phone();
    p.site = html("before");
    await (await p.open("/groups/1"))!.text(); await p.settle();
    p.site = never;
    const shown = p.open(path, cache)!;
    await p.wait(3900); assert.equal(await done(shown), undefined, path + cache);
    await p.wait(200); assert.match(await (await done(shown))!.text(), /before/);
  }
});

test("H7: a slow page that was never kept gets more time before 'not saved on this phone'", async () => {
  const p = phone();
  let answer!: (r: Response) => void;
  p.site = () => new Promise((ok) => { answer = ok; });
  const shown = p.open("/groups/9")!;
  await p.wait(6000);
  answer(page("slow but here"));
  assert.match(await (await shown).text(), /slow but here/);
  p.site = down;
  assert.match(await (await p.open("/groups/8"))!.text(), /isn't saved on this phone yet/);
  p.site = () => new Promise(() => {});
  const never = p.open("/groups/8")!;
  await p.wait(16000);
  assert.match(await (await never).text(), /isn't saved on this phone yet/);
});

test("M5: 'forget' deletes the kept pages, also one whose answer is still on its way", async () => {
  const p = phone();
  p.site = html("mine");
  await (await p.open("/"))!.text(); await p.settle();
  let answer!: (r: Response) => void;
  p.site = () => new Promise((ok) => { answer = ok; });
  void p.open("/groups/1");
  await p.wait(100);
  await p.tell({ type: "forget" });
  answer(page("mine too"));
  await p.settle(); await p.wait(10);
  p.site = down;
  for (const u of ["/", "/groups/1"]) assert.match(await (await p.open(u))!.text(), /isn't saved on this phone yet/, u);
});

test("sign-in, invite and other sites' pages are never kept, and an error page doesn't replace a good copy", async () => {
  const p = phone();
  p.site = html("x");
  assert.equal(p.open("/join/ABC123"), undefined);
  await p.tell({ type: "keep", url: "/login" });
  await p.tell({ type: "keep", url: "https://elsewhere.test/groups/1" });
  assert.equal([...(p.stores.get("st-pages-v1") ?? [])].length, 0);
  await (await p.open("/groups/1"))!.text(); await p.settle();
  p.site = async () => new Response("<html>broken</html>", { status: 500, headers: { "content-type": "text/html" } });
  assert.equal((await p.open("/groups/1"))!.status, 500);
  p.site = down;
  assert.match(await (await p.open("/groups/1"))!.text(), /x<\/body>/);
});

// Brian, 2026-12-22: offline on his phone the page opened, but no tap did anything. In airplane mode with a VPN on, a request
// doesn't fail: it is never answered, and Next waits for it forever.
const never = () => new Promise<Response>(() => {});
const done = async (x: Promise<Response>) => { let r: Response | undefined; x.then((v) => { r = v; }); await tick(); await tick(); return r; };

test("a tap that is never answered fails after 4 seconds, and the next one almost at once", async () => {
  const p = phone();
  p.site = html("group");
  await p.tell({ type: "keep", url: "/groups/1" });
  p.site = never;
  const first = p.tap("/groups/1?_rsc=a");
  await p.wait(3900); assert.equal(await done(first), undefined);
  await p.wait(200); assert.equal((await done(first))?.type, "error");
  const second = p.tap("/groups/1?_rsc=b");
  await p.wait(700); assert.equal((await done(second))?.type, "error");
  const whole = p.open("/groups/1")!; // what Next does then: open the page itself
  await p.wait(700); assert.match(await (await done(whole))!.text(), /group/);
});

test("told it is offline, the first tap doesn't wait either; back online, a slow answer gets its time again", async () => {
  const p = phone();
  p.site = html("group");
  await p.tell({ type: "keep", url: "/groups/1" });
  p.site = never;
  await p.tell({ type: "down", down: true });
  const t = p.tap("/groups/1"); await p.wait(700); assert.equal((await done(t))?.type, "error");
  await p.tell({ type: "down", down: false });
  let answer!: (r: Response) => void;
  p.site = () => new Promise((ok) => { answer = ok; });
  const slow = p.tap("/groups/1"); await p.wait(3000); assert.equal(await done(slow), undefined);
  answer(new Response("data")); assert.equal(await (await done(slow))!.text(), "data");
});

test("a page that isn't on the phone gets 12 seconds before a tap gives up", async () => {
  const p = phone();
  p.site = never;
  const t = p.tap("/groups/9");
  await p.wait(11000); assert.equal(await done(t), undefined);
  await p.wait(1500); assert.equal((await done(t))?.type, "error");
});

test("loading ahead that gets no answer doesn't count as offline", async () => {
  const p = phone();
  p.site = html("group");
  await p.tell({ type: "keep", url: "/groups/1" });
  p.site = never;
  p.tap("/groups/1", true); await p.wait(5000);
  const t = p.tap("/groups/1"); await p.wait(1000); assert.equal(await done(t), undefined);
});

// Second look, 2026-12-23: a refresh that is cut short makes Next load the whole page anew, and what was being typed is gone.
test("a refresh of the page itself isn't cut short: not on a slow line, and not right after being offline", async () => {
  for (const told of [false, true]) {
    const p = phone();
    p.site = html("new expense");
    await p.tell({ type: "keep", url: "/groups/1/expenses/new?from=a%20b" });
    if (told) await p.tell({ type: "down", down: true });
    let answer!: (r: Response) => void;
    p.site = () => new Promise((ok) => { answer = ok; });
    const r = p.tap("/groups/1/expenses/new?from=a%20b&_rsc=x1", false, "/groups/1/expenses/new?from=a%20b");
    await p.wait(9000); assert.equal(await done(r), undefined);
    answer(new Response("data")); assert.equal(await (await done(r))!.text(), "data");
  }
});
test("a refresh that never gets an answer is let go after 12 seconds; a tap to another page keeps its short limit", async () => {
  const p = phone();
  p.site = html("group");
  await p.tell({ type: "keep", url: "/groups/1" });
  await p.tell({ type: "keep", url: "/groups/2" });
  p.site = never;
  const r = p.tap("/groups/1?_rsc=a", false, "/groups/1"), t = p.tap("/groups/2?_rsc=b", false, "/groups/1");
  await p.wait(4100); assert.equal((await done(t))?.type, "error"); assert.equal(await done(r), undefined);
  await p.wait(8000); assert.equal((await done(r))?.type, "error");
});
