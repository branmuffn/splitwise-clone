// The frame every page shares: the header, its strips, the loading and error screens (2026-12-24). The bar keeps one width
// on all pages, so nothing in it moves when you go from a wide page (a group) to a narrow one.
export const BAR = "mx-auto w-full max-w-[72.5rem] px-4";
export const pageClass = (wide = false) =>
  `mx-auto w-full flex-1 space-y-4 px-4 pt-3.5 pb-6 sm:space-y-6 sm:pt-6 ${wide ? "max-w-[72.5rem]" : "max-w-3xl"}`;
