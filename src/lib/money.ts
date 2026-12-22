// Money is always an integer in the currency's minor unit (cents for USD, yen for JPY).

export const CURRENCIES = [
  { code: "USD", name: "US Dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British Pound" },
  { code: "CAD", name: "Canadian Dollar" },
  { code: "AUD", name: "Australian Dollar" },
  { code: "NZD", name: "New Zealand Dollar" },
  { code: "JPY", name: "Japanese Yen" },
  { code: "CNY", name: "Chinese Yuan", shown: "RMB" }, // Brian, 2026-12-11: show "RMB" (renminbi); CNY is its ISO code
  { code: "HKD", name: "Hong Kong Dollar" },
  { code: "SGD", name: "Singapore Dollar" },
  { code: "KRW", name: "South Korean Won" },
  { code: "INR", name: "Indian Rupee" },
  { code: "PHP", name: "Philippine Peso" },
  { code: "THB", name: "Thai Baht" },
  { code: "VND", name: "Vietnamese Dong" },
  { code: "MXN", name: "Mexican Peso" },
  { code: "BRL", name: "Brazilian Real" },
  { code: "CHF", name: "Swiss Franc" },
  { code: "SEK", name: "Swedish Krona" },
  { code: "NOK", name: "Norwegian Krone" },
  { code: "DKK", name: "Danish Krone" },
  { code: "PLN", name: "Polish Zloty" },
  { code: "ZAR", name: "South African Rand" },
  { code: "AED", name: "UAE Dirham" },
  { code: "ILS", name: "Israeli New Shekel" },
  { code: "TRY", name: "Turkish Lira" },
] as const;

export function isCurrency(code: string): boolean {
  return CURRENCIES.some((c) => c.code === code);
}

// The code people see. The yuan is stored as its ISO code CNY (exchange rates and Intl need it), but everything on
// screen and in the CSV says RMB, the name people use (Brian, 2026-12-11). Every other currency shows its own code.
export function shownCode(code: string): string {
  const c = CURRENCIES.find((x) => x.code === code);
  return c && "shown" in c ? c.shown : code;
}

// What a currency picker shows. "long": "RMB · Chinese Yuan" (group, settings, profile); "short": "RMB" in the narrow
// boxes beside an amount and in the search filter.
export function currencyLabel(code: string, style: "long" | "short" = "long"): string {
  const c = CURRENCIES.find((x) => x.code === code);
  if (!c) return code;
  return style === "short" ? shownCode(code) : `${shownCode(code)} · ${c.name}`;
}

// The "(no decimals for JPY)" hint for currencies without a minor unit (JPY, KRW, VND).
export function decimalsHint(currency: string): string {
  return minorDigits(currency) === 0 ? ` (no decimals for ${shownCode(currency)})` : "";
}

// A currency mark typed after the number: "88元", "88 块", "1500円", "88 RMB", "88 cny", "88€". Codes come from the list above.
const TRAILING_MARK = new RegExp(
  `\\s*(?:\\p{Sc}|元|块|円|圓|${CURRENCIES.flatMap((c) => ("shown" in c ? [c.code, c.shown] : [c.code])).join("|")})\\s*$`,
  "iu",
);

// Number of decimal places for a currency: 2 for USD, 0 for JPY.
export function minorDigits(currency: string): number {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;
}

// One way to write a number, whatever the phone's keyboard offers: "1234.56". Commas are only read when they can mean one
// thing (review 2026-12-21, H10: "12,50" used to become 1250). Anything else is null, never a guess.
//   "1,250" "12,345.67"   groups of three: thousands        "12,50" "1,5" ",50"   last one or two digits: a decimal comma
//   "1.234,56"            both, the European way            "1,23,456" (INR)      Indian grouping
function plainNumber(s: string, currency: string): string | null {
  if (!s.includes(",")) return s;
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d*)?$/.test(s)) return s.replace(/,/g, "");
  if (currency === "INR" && /^[1-9]\d?(,\d{2})*,\d{3}(\.\d*)?$/.test(s)) return s.replace(/,/g, "");
  if (/^\d*,\d{1,2}$/.test(s)) return s.replace(",", ".");
  if (/^[1-9]\d{0,2}(\.\d{3})+,\d{1,2}$/.test(s)) return s.replace(/\./g, "").replace(",", ".");
  return null;
}

// Parse a typed amount ("12", "12.5", "1,234.56", "12,50", "$ 5", "88元") into minor units.
// Returns null if invalid or out of range. Set allowZero for optional split fields.
export function parseAmount(input: string, currency = "USD", allowZero = false): number | null {
  const digits = minorDigits(currency);
  const typed = input.trim().replace(TRAILING_MARK, "");
  const mark = /^[^\d.,]*/.exec(typed)![0]; // "$", "CN¥", "RMB "
  if (/[-\u2010-\u2015\u2212]/.test(mark)) return null; // a minus sign, also the ones that only look like "-"
  const rest = typed.slice(mark.length);
  if (/\p{L}/u.test(mark) && /^[.,]/.test(rest)) return null; // "Rs.50": is it 50 or 0.50?
  const plain = plainNumber(rest, currency);
  if (plain === null) return null;
  const pattern = digits === 0 ? /^(\d{1,9})\.?$/ : new RegExp(`^(\\d{0,9})(?:\\.(\\d{0,${digits}}))?$`);
  const match = pattern.exec(plain);
  if (!match || !/\d/.test(plain)) return null;
  const minor = Number(match[1]) * 10 ** digits + Number((match[2] ?? "").padEnd(digits, "0") || 0);
  if (minor > 2_000_000_000) return null; // fits a Postgres integer
  if (minor === 0 && !allowZero) return null;
  return minor;
}

export function formatMoney(minor: number, currency = "USD"): string {
  const digits = minorDigits(currency);
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(minor / 10 ** digits);
}

// "+$5.00" / "−€28.80" for balances. A word joiner (U+2060) sits between the sign and the amount: browsers may break a
// line between "−" and "€" (both are prefix signs), which left the minus at a line end and the amount on the next line.
export function formatSignedMoney(minor: number, currency = "USD"): string {
  return `${minor < 0 ? "−" : "+"}\u2060${formatMoney(Math.abs(minor), currency)}`;
}

// Minor units back into a plain decimal string for form inputs ("12.50", "1500").
export function toDecimalString(minor: number, currency = "USD"): string {
  const digits = minorDigits(currency);
  if (digits === 0) return String(minor);
  return `${Math.floor(minor / 10 ** digits)}.${String(minor % 10 ** digits).padStart(digits, "0")}`;
}
