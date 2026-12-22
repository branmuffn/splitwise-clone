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
  try {
    await caches.delete(PAGES);
  } catch {}
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith("st-near")) sessionStorage.removeItem(k);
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

// Pages one tap away are kept too, so the first tap offline has something to show (Brian, 2026-12-22: only pages opened
// before were kept). From the group list: the groups on it. From a group: its Add page. One at a time, at most every 30 minutes.
export function keepNearby(path: string) {
  const at = "st-near" + path;
  try {
    if (Date.now() - Number(sessionStorage.getItem(at)) < 30 * 60000) return () => {};
    sessionStorage.setItem(at, String(Date.now()));
  } catch {}
  const group = /^\/groups\/[0-9a-f-]{36}$/;
  const links = [...document.querySelectorAll<HTMLAnchorElement>("main a[href]")].map((a) => a.getAttribute("href") ?? "");
  const next = path === "/" ? [...new Set(links.filter((h) => group.test(h)))].slice(0, 8) : group.test(path) ? [`${path}/expenses/new`] : [];
  const timers = next.map((h, i) => setTimeout(() => keepPage(h), 1000 + i * 700));
  return () => timers.forEach(clearTimeout);
}
