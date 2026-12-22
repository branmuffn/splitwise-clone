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
