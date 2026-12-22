import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMoney, formatSignedMoney, minorDigits, parseAmount, toDecimalString } from "./money.ts";

test("parseAmount (USD)", () => {
  assert.equal(parseAmount("12"), 1200);
  assert.equal(parseAmount("12.5"), 1250);
  assert.equal(parseAmount("$1,234.56"), 123456);
  assert.equal(parseAmount("0.29"), 29); // float trap: 0.29 * 100 = 28.999…
  assert.equal(parseAmount("19."), 1900);
  for (const bad of ["", "0", "-5", "abc", "1.234", "1e3", "12.3.4", "99999999999"]) {
    assert.equal(parseAmount(bad), null, bad);
  }
  assert.equal(parseAmount("0", "USD", true), 0);
});

test("parseAmount respects currency decimals", () => {
  assert.equal(minorDigits("JPY"), 0);
  assert.equal(minorDigits("EUR"), 2);
  assert.equal(parseAmount("1500", "JPY"), 1500);
  assert.equal(parseAmount("1500.50", "JPY"), null);
  assert.equal(parseAmount("€9.99", "EUR"), 999);
});

test("formatMoney", () => {
  assert.equal(formatMoney(0), "$0.00");
  assert.equal(formatMoney(123456), "$1,234.56");
  assert.equal(formatMoney(-1050), "-$10.50");
  assert.equal(formatMoney(999, "EUR"), "€9.99");
  assert.equal(formatMoney(1500, "JPY"), "¥1,500");
  assert.equal(formatMoney(500, "GBP"), "£5.00");
});

test("toDecimalString round-trips", () => {
  assert.equal(toDecimalString(1250), "12.50");
  assert.equal(toDecimalString(5), "0.05");
  assert.equal(toDecimalString(1500, "JPY"), "1500");
  assert.equal(parseAmount(toDecimalString(123456)), 123456);
});

test("formatSignedMoney keeps the sign on the same line as the amount", () => {
  assert.equal(formatSignedMoney(-2880, "EUR"), "−\u2060€28.80");
  assert.equal(formatSignedMoney(500, "USD"), "+\u2060$5.00");
  assert.equal(formatSignedMoney(0, "USD"), "+\u2060$0.00");
});

// Review 2026-12-21, H10: "12,50" was saved as 1,250.00 (many phones show a comma on the number keyboard).
test("a comma before the last one or two digits is a decimal comma", () => {
  const ok: [string, string, number][] = [
    ["12,50", "EUR", 1250], ["1,5", "USD", 150], ["0,99", "EUR", 99], [",50", "EUR", 50], ["1234,5", "EUR", 123450],
    ["8,8元", "CNY", 880], ["€12,50", "EUR", 1250], ["12,50 EUR", "EUR", 1250], ["1.234,56", "EUR", 123456],
  ];
  for (const [input, cur, want] of ok) assert.equal(parseAmount(input, cur), want, `${input} ${cur}`);
});

test("commas between groups of three are thousands", () => {
  const ok: [string, string, number][] = [
    ["1,250", "USD", 125000], ["1,234", "USD", 123400], ["1,234.56", "USD", 123456], ["12,345,678.9", "USD", 1234567890],
    ["1,500", "JPY", 1500], ["¥1,234,567", "JPY", 1234567], ["1,500", "KRW", 1500], ["1,23,456.50", "INR", 12345650],
  ];
  for (const [input, cur, want] of ok) assert.equal(parseAmount(input, cur), want, `${input} ${cur}`);
});

test("any other comma is an error, never a guess", () => {
  const bad: [string, string][] = [
    ["1,2,3", "USD"], ["1,2345", "USD"], ["12,", "USD"], ["1,,234", "USD"], ["0,123", "USD"], ["1234,567", "USD"], ["1,23,456", "USD"],
    ["12.5,0", "USD"], ["1,23.45", "USD"], ["12,50", "JPY"], ["1,5", "KRW"], ["1.234,56", "JPY"], [",", "USD"], [".", "USD"],
  ];
  for (const [input, cur] of bad) assert.equal(parseAmount(input, cur, true), null, `${input} ${cur}`);
});

// L4
test('".50" is fifty cents, and a minus sign of any kind is refused', () => {
  assert.equal(parseAmount(".50"), 50);
  assert.equal(parseAmount("$.5"), 50);
  assert.equal(parseAmount("Rs.50", "INR"), null); // "Rs." is a word, so this could be 50 or 0.50
  for (const bad of ["−5", "–5", "-5", "$−5", "−$5", "- 5"]) assert.equal(parseAmount(bad), null, bad);
});
