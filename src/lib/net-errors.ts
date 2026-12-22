// "Nothing got through" when saving, as the browsers word it (Chrome, Firefox, Safari). Anything else (a bug, a page from
// before an update, an odd answer from the site) is not "no connection": treating it as one made the offline strip flip
// back and forth without ever sending (review 2026-12-21, M7).
export function isNetworkError(e: unknown): boolean {
  if (typeof DOMException !== "undefined" && e instanceof DOMException) return e.name === "AbortError" || e.name === "NetworkError";
  return e instanceof TypeError && /fetch|network|load failed|connection|input stream|terminated/i.test(e.message);
}
