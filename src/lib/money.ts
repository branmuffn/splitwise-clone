// Money is always an integer in the currency's minor unit (cents for USD, yen for JPY).

export const CURRENCIES = [
  { code: "USD", name: "US Dollar" },
  { code: "EUR", name: "Euro" },
  { code: "GBP", name: "British Pound" },
  { code: "CAD", name: "Canadian Dollar" },
  { code: "AUD", name: "Australian Dollar" },
  { code: "NZD", name: "New Zealand Dollar" },
  { code: "JPY", name: "Japanese Yen" },
  { code: "CNY", name: "Chinese Yuan", alias: "RMB" }, // Renminbi; CNY is the ISO code (Brian, 2026-12-11: show "RMB")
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

// What a currency picker shows. "long": "CNY · Chinese Yuan (RMB)" (group, settings, profile); "short": "CNY (RMB)" in
// the narrow boxes beside an amount. Only CNY has an alias: people know it as RMB, the code stays CNY everywhere else.
export function currencyLabel(code: string, style: "long" | "short" = "long"): string {
  const c = CURRENCIES.find((x) => x.code === code);
  if (!c) return code;
  const alias = "alias" in c ? ` (${c.alias})` : "";
  return style === "short" ? `${c.code}${alias}` : `${c.code} · ${c.name}${alias}`;
}

// The "(no decimals for JPY)" hint for currencies without a minor unit (JPY, KRW, VND).
export function decimalsHint(currency: string): string {
  return minorDigits(currency) === 0 ? ` (no decimals for ${currency})` : "";
}

// A currency mark typed after the number: "88元", "88 块", "1500円", "88 RMB", "88 cny", "88€". Codes come from the list above.
const TRAILING_MARK = new RegExp(
  `\\s*(?:\\p{Sc}|元|块|円|圓|${CURRENCIES.flatMap((c) => ("alias" in c ? [c.code, c.alias] : [c.code])).join("|")})\\s*$`,
  "iu",
);

// Number of decimal places for a currency: 2 for USD, 0 for JPY.
export function minorDigits(currency: string): number {
  return new Intl.NumberFormat("en-US", { style: "currency", currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;
}

// Parse a decimal string ("12", "12.5", "1,234.56") into minor units.
// Returns null if invalid or out of range. Set allowZero for optional split fields.
export function parseAmount(input: string, currency = "USD", allowZero = false): number | null {
  const digits = minorDigits(currency);
  const cleaned = input.trim().replace(TRAILING_MARK, "").replace(/^[^\d.-]+/, "").replace(/,/g, "");
  const pattern = digits === 0 ? /^(\d{1,9})\.?$/ : new RegExp(`^(\\d{1,9})(?:\\.(\\d{0,${digits}}))?$`);
  const match = pattern.exec(cleaned);
  if (!match) return null;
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
