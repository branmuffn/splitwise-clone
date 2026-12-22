import assert from "node:assert/strict";
import { test } from "node:test";
import { linksIn, nextPages, SAVE, stillGood } from "./kept-pages.ts";

const g = "/groups/11111111-1111-4111-8111-111111111111", x = (n: number) => `${g}/expenses/22222222-2222-4222-8222-${String(n).padStart(12, "0")}`;
const a = (h: string) => `<a class="b" href="${h}">t</a>`;

test("only pages of the app that open without changing anything are saved ahead", () => {
  const html = ["/", "/profile", `${g}`, `${g}/activity`, `${g}/settings#invite`, `${g}/stats`, `${g}/settle`, `${g}?view=converted`, `${g}/expenses/new`, `${g}/export?x=1`, "/login", "/auth/signout", "/profile?signout=1", "https://example.com/profile", `${g}?q=taxi&amp;page=2`].map(a).join("");
  assert.deepEqual(linksIn(html), ["/profile", g, `${g}/activity`, `${g}/settings`, `${g}/stats`, `${g}/settle`, `${g}?view=converted`, `${g}/expenses/new`]);
});

test("installed: 25 newest expenses with their Edit pages, after the group's own pages; in a tab: 5, no Edit", () => {
  const html = [...Array(40).keys()].map((n) => a(x(n))).join("") + a(`${g}/activity`) + a(`${g}/expenses/new`);
  const all = nextPages(html, true);
  assert.deepEqual(all.slice(0, 3), [`${g}/activity`, `${g}/expenses/new`, x(0)]);
  assert.equal(all.length, 2 + 25 + 25);
  assert.ok(all.includes(`${x(24)}/edit`) && !all.includes(x(25)) && all.every((h) => SAVE.test(h)));
  assert.equal(nextPages(html, false).length, 2 + 5);
});

test("saved again only when it could be out of date: 30 minutes, a day for an expense, or something was saved in that group", () => {
  const now = 1e12, min = 60000, h = "/groups/33333333-3333-4333-8333-333333333333";
  const change = { at: now - 5 * min, group: g };
  assert.ok(stillGood(`${g}/stats`, now - 29 * min, null, now) && !stillGood(`${g}/stats`, now - 31 * min, null, now));
  assert.ok(stillGood(x(1), now - 23 * 60 * min, change, now) && !stillGood(x(1), now - 25 * 60 * min, null, now));
  for (const p of ["/", g, `${g}/activity`, "/friends/a"]) assert.ok(!stillGood(p, now - 10 * min, change, now), p);
  assert.ok(stillGood(`${g}/activity`, now - 4 * min, change, now) && stillGood(`${h}/activity`, now - 10 * min, change, now));
  assert.ok(!stillGood(`${h}/activity`, now - 10 * min, { ...change, group: "/" }, now)); // your name changed: everywhere
});
