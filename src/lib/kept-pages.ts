// The pages this phone keeps for offline use (public/sw.js), seen from the page. Review 2026-12-21, H7 + M5.
const PAGES = "st-pages-v1";

async function tell(data: unknown) {
  try {
    (await navigator.serviceWorker?.getRegistration())?.active?.postMessage(data);
  } catch {}
}

// An in-app move never reaches the service worker as a page load, so the page asks it to fetch and keep the address.
export function keepPage(path: string) {
  return tell({ type: "keep", url: path });
}

// Signing out, or someone else signed in: the next person on this phone must not see these pages.
export async function forgetPages() {
  saving++;
  try {
    await caches.delete(PAGES);
  } catch {}
  await tell({ type: "forget" });
}

// Was this page load answered with a kept copy (<html data-st-kept="time">)? Then when was it kept (0 = not known).
// A tap to another page inside the app shows fresh data, so this is only about the address that was loaded.
let loaded: string | undefined;
const here = () => location.pathname + location.search;
export function keptSince(): number | null {
  const t = document.documentElement.dataset.stKept;
  if (t === undefined) return null;
  loaded ??= here();
  return loaded === here() ? Number(t) || 0 : null;
}
export const hasKeptCopy = () => document.documentElement.dataset.stKept !== undefined;
export function nowFresh() {
  delete document.documentElement.dataset.stKept;
}

// Saving pages ahead, so offline isn't only the pages opened before (Brian, 2026-12-22: Activity, Settings and Charts said
// "not saved on this phone yet"). Installed on the home screen: every page that can be reached, up to 160. In a browser tab:
// the pages one tap away. Two at a time, in the background, and light: a page kept in the last 30 minutes (an expense: the last
// day) isn't fetched again, unless something was saved since that changes it.
const ID = "[0-9a-f-]{36}";
export const SAVE = new RegExp(`^/(?:profile|friends/${ID}|groups/${ID}(?:\\?view=converted|/activity|/settings|/stats|/settle(?:\\?pay=currency)?|/expenses/new|/expenses/${ID}(?:/edit)?)?)$`);
export function linksIn(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*?\shref="([^"#]+)/g)) {
    const h = m[1].replaceAll("&amp;", "&");
    if (SAVE.test(h)) out.add(h);
  }
  return [...out];
}
// Newest expenses first on the page, so the cap leaves out the oldest. Each one's Edit page goes with it.
const EXPENSES = 25, LIMIT = 160, FRESH = 30 * 60000, DAY = 24 * 3600000;
export function nextPages(html: string, all: boolean): string[] {
  const links = linksIn(html), one = new RegExp(`/expenses/${ID}$`);
  const expenses = links.filter((h) => one.test(h)).slice(0, all ? EXPENSES : 5);
  const rest = links.filter((h) => !/\/expenses\/(?!new$)/.test(h));
  return [...rest, ...expenses, ...(all ? expenses.map((h) => `${h}/edit`) : [])];
}

const installed = () => window.matchMedia("(display-mode: standalone)").matches;
let saving = 0; // which run is allowed to go on: signing out, or a newer run, ends the one before
const CHANGED = "st-changed";
// Something was saved in this group (or anywhere, for a page outside a group): its kept pages are out of date.
export function markChanged(path = location.pathname) {
  try { localStorage.setItem(CHANGED, JSON.stringify({ at: Date.now(), group: /^\/groups\/[^/]+/.exec(path)?.[0] ?? "/" })); } catch {}
}
export function stillGood(path: string, saved: number, changed: { at: number; group: string } | null, now = Date.now()): boolean {
  if (/\/expenses\/(?!new$)/.test(path)) return now - saved < DAY; // opened after a change: kept again by that visit
  if (now - saved >= FRESH) return false;
  return !changed || changed.at < saved || !(path === "/" || path.startsWith("/friends/") || path.startsWith(changed.group));
}
const changedAt = () => { try { return JSON.parse(localStorage.getItem(CHANGED) || "null"); } catch { return null; } };
async function savedCopy(path: string) {
  const r = await (await caches.open(PAGES)).match(path);
  return r && stillGood(path, Number(r.headers.get("x-st-saved")), changedAt()) ? r.text() : null;
}
async function saveOne(path: string) {
  const had = await savedCopy(path);
  if (had !== null) return had;
  const sw = (await navigator.serviceWorker.getRegistration())?.active;
  if (!sw) return null;
  const c = new MessageChannel();
  await new Promise<void>((ok) => {
    c.port1.onmessage = () => ok();
    setTimeout(ok, 15000);
    sw.postMessage({ type: "keep", url: path }, [c.port2]);
  });
  return savedCopy(path);
}
export async function saveAhead(offline: () => boolean, all = installed()) {
  const me = ++saving, path = here(), seen = new Set<string>(), todo: { path: string; deep: number }[] = [];
  const add = (p: string, deep: number) => { if (!seen.has(p) && seen.size < LIMIT) { seen.add(p); todo.push({ path: p, deep }); } };
  if (all) { add("/", 0); add("/profile", 0); }
  else if (path === "/" || SAVE.test(path)) add(path, 0);
  let busy = 0;
  const work = async () => {
    while (me === saving && !offline()) {
      if (document.querySelector("[data-going]")) { await new Promise((ok) => setTimeout(ok, 200)); continue; } // a tapped page goes first
      const t = todo.shift();
      if (!t) { if (!busy) return; await new Promise((ok) => setTimeout(ok, 200)); continue; }
      busy++;
      try {
        const html = await saveOne(t.path);
        if (html && (all || t.deep === 0)) for (const p of nextPages(html, all)) add(p, t.deep + 1);
      } catch {}
      busy--;
    }
  };
  await Promise.all([work(), work()]);
  return seen.size;
}
