// Is a page that was loaded ahead out of date (src/components/fresh-check.tsx)? The site writes the time on it, this device reads
// its own clock, and that one can be wrong: 31 seconds fast made every page look old, so it refreshed without end (2026-12-23).
// So the difference between the two clocks is measured on pages that just came from the site.
const OLD = 30000;
let skew: number | undefined; // this device's clock minus the site's. The smallest one seen: the rest is loading time
export function cameJustNow(at: number, now = Date.now()) { skew = Math.min(skew ?? Infinity, now - at); }
export const isOld = (at: number, now = Date.now()) => now - at - (skew ?? 0) >= OLD;
