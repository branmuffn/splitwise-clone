// V1 contrast picks (Brian, 2026-12-09, all A): computed from the real CSS and class lists, light and dark, so a later
// colour change that drops below the readable line fails here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const ui = readFileSync(new URL("../components/ui.tsx", import.meta.url), "utf8");
const header = readFileSync(new URL("../components/app-header.tsx", import.meta.url), "utf8");

function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const [r, g, b] = c.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function ratio(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// The light values live in @theme; the dark ones in the explicit Dark block (the OS media query repeats them).
const block = (start: string) => css.slice(css.indexOf(start), css.indexOf("}", css.indexOf(start)));
const light = block("@theme {");
const dark = block(':root[data-theme="dark"] {');
const v = (b: string, name: string) => {
  const m = b.match(new RegExp(`--color-${name}: (#[0-9a-f]{6});`));
  assert.ok(m, `--color-${name} missing`);
  return m[1];
};

test("V1-1 grey text reads (4.5:1) on cards and the page, light and dark", () => {
  for (const name of ["gray-400", "gray-500"]) {
    assert.ok(ratio(v(light, name), "#ffffff") >= 4.5, `light ${name} on white`);
    assert.ok(ratio(v(light, name), "#f5f7f6") >= 4.5, `light ${name} on the page`);
    assert.ok(ratio(v(dark, name), v(dark, "surface")) >= 4.5, `dark ${name} on cards`);
    assert.ok(ratio(v(dark, name), "#111416") >= 4.5, `dark ${name} on the page`);
  }
  assert.match(css, /::placeholder \{ color: var\(--color-gray-400\) \}/);
});

test("V1-2 text box lines and the picked tab outline are 3:1", () => {
  assert.ok(ratio(v(light, "field"), "#ffffff") >= 3);
  assert.ok(ratio(v(dark, "field"), v(dark, "surface")) >= 3);
  assert.match(ui, /const fieldClass =\s*"[^"]*\bborder-field\b[^"]*"/);
});

test("V1-3 the focus line and ring are bright in dark mode", () => {
  assert.ok(ratio(v(dark, "field-focus"), v(dark, "surface")) >= 3);
  assert.ok(ratio(v(dark, "field-halo"), v(dark, "surface")) >= 3);
  assert.match(ui, /focus:border-field-focus focus:ring-2 focus:ring-field-halo/);
  // Both blocks (explicit Dark and Auto on a dark device) carry the same values.
  assert.equal(css.match(/--color-field-focus: #34d3b1;/g)?.length, 2);
});

test("V1-5 white initials on every avatar colour reach 4.5:1; the profile badge is white with a dark letter", () => {
  // Tailwind v4's 700 shades as hex, plus the brand teal.
  const hex: Record<string, string> = {
    "brand-500": v(light, "brand-500"), "sky-700": "#0069a8", "violet-700": "#7008e7", "amber-700": "#bb4d00",
    "rose-700": "#c70036", "teal-700": "#00786f", "indigo-700": "#432dd7",
  };
  const list = ui.match(/const avatarColors = \[(.*?)\];/)![1].match(/bg-([a-z]+-\d+)/g)!.map((c) => c.slice(3));
  assert.equal(list.length, 7);
  for (const c of list) {
    assert.ok(hex[c], `unknown avatar colour ${c}`);
    assert.ok(ratio(hex[c], "#ffffff") >= 4.5, `${c}: ${ratio(hex[c], "#ffffff").toFixed(2)}`);
  }
  assert.match(header, /rounded-full bg-white font-semibold text-\[#0b6b59\]/);
  assert.ok(ratio("#0b6b59", "#ffffff") >= 4.5);
});

test("the phone's status bar, the install colour, the offline note and the link card use the header's real colour", () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
  assert.match(header, /<header className="[^"]*\bbg-brand-500\b/);
  const day = v(light, "brand-500"), night = v(dark, "brand-500");
  const layout = read("../app/layout.tsx");
  assert.ok(layout.includes(`{ media: "(prefers-color-scheme: dark)", color: "${night}" }`), "dark status bar");
  assert.ok(layout.includes(`{ color: "${day}" }`), "light status bar");
  assert.ok(read("../app/manifest.ts").includes(`theme_color: "${day}"`), "manifest");
  assert.ok(read("../../public/sw.js").includes(`background:${day};color:#fff`), "offline note");
  assert.ok(read("./og.tsx").includes(`background: "${day}"`), "link card");
});
