// The frame every page shares: the header, its strips, the loading and error screens (2026-12-24). The bar keeps one width
// on all pages, so nothing in it moves when you go from a wide page (a group) to a narrow one.
export const BAR = "mx-auto w-full max-w-[72.5rem] px-4";
// "computer": wide from 1024 px only, where its two columns start (a tablet keeps the narrow page); true: as wide as there is room.
export type Wide = boolean | "computer";
export const pageClass = (wide: Wide = false) =>
  `mx-auto w-full flex-1 space-y-4 px-4 pt-3.5 pb-6 sm:space-y-6 sm:pt-6 ${wide === true ? "max-w-[72.5rem]" : wide ? "max-w-3xl lg:max-w-[72.5rem]" : "max-w-3xl"}`;

// Two columns on a computer (from 1024 px), the same as before on phones and tablets (P6 to P12, 2026-12-24). The parts keep the
// phone's order in the page; on a computer the second row takes what is left, so the columns don't push each other down.
const cols = "lg:grid lg:items-start lg:gap-x-7 lg:space-y-0";
export const TWO = {
  side: `${cols} lg:grid-cols-[minmax(0,1fr)_23.25rem]`, // a list and what belongs beside it (group, home)
  form: `${cols} lg:grid-cols-[minmax(0,1fr)_27rem]`, // room for a form at the right (settle up, one expense)
  half: `${cols} lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]`, // two equal halves (add an expense, settings, charts)
};
