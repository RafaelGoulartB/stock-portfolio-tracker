import type { Currency } from "@portifolio-tracker/shared";
import { i18n } from "@/i18n";

/**
 * Text-first numeric parsing for the editable cells.
 *
 * The API only accepts decimal strings, and a percent typed as `1,5` must
 * become exactly `0.015` — never `0.015000000000000001`. So every step here
 * is string arithmetic: the decimal point is *moved*, not multiplied.
 */

const MAX_PLACES = 8;

function decimalSeparator(locale: string): string {
  return (
    new Intl.NumberFormat(locale)
      .formatToParts(1.1)
      .find((part) => part.type === "decimal")?.value ?? "."
  );
}

/** Drops leading zeros, trailing fraction zeros and a dangling point. */
function tidy(value: string): string {
  const negative = value.startsWith("-");
  const raw = negative ? value.slice(1) : value;
  const [whole = "0", fraction = ""] = raw.split(".");
  const trimmedWhole = whole.replace(/^0+(?=\d)/, "") || "0";
  const trimmedFraction = fraction.replace(/0+$/, "");
  const text = trimmedFraction
    ? `${trimmedWhole}.${trimmedFraction}`
    : trimmedWhole;

  return negative && text !== "0" ? `-${text}` : text;
}

/** Moves the decimal point of a plain decimal string; negative moves left. */
export function shiftDecimalPoint(value: string, places: number): string {
  const negative = value.startsWith("-");
  const raw = negative ? value.slice(1) : value;
  const [whole = "", fraction = ""] = raw.split(".");
  const digits = `${whole}${fraction}`;
  const point = whole.length + places;
  let text: string;

  if (point <= 0) {
    text = `0.${"0".repeat(-point)}${digits}`;
  } else if (point >= digits.length) {
    text = `${digits}${"0".repeat(point - digits.length)}`;
  } else {
    text = `${digits.slice(0, point)}.${digits.slice(point)}`;
  }

  return tidy(negative ? `-${text}` : text);
}

/**
 * Normalizes typed input into a plain decimal string. Accepts both decimal
 * separators, a trailing `%`, thin spaces and group separators, so pasting
 * `1.234,56%` or typing `-23,55` both work.
 */
export function parseDecimalInput(text: string): string | null {
  let cleaned = text.trim().replace(/%/g, "").replace(/\s/g, "");
  const lastComma = cleaned.lastIndexOf(",");
  const lastDot = cleaned.lastIndexOf(".");

  // With both separators present the rightmost one is the decimal point and
  // the other only groups digits. With one, it is the decimal point.
  if (lastComma >= 0 && lastDot >= 0) {
    cleaned = cleaned.split(lastComma > lastDot ? "." : ",").join("");
  }

  cleaned = cleaned.replace(",", ".");

  if (cleaned.length === 0) {
    return null;
  }

  if (!/^-?\d*(\.\d*)?$/.test(cleaned) || !/\d/.test(cleaned)) {
    return null;
  }

  const [whole = "0", fraction = ""] = cleaned
    .replace(/^-\./, "-0.")
    .replace(/^\./, "0.")
    .split(".");

  return tidy(
    `${whole || "0"}${fraction ? `.${fraction.slice(0, MAX_PLACES)}` : ""}`,
  );
}

/**
 * Financial amounts must not silently lose digits, drop a percent sign or
 * turn "1 2" into 12. Validate grouping before accepting a pasted figure.
 */
export function parseLedgerInput(text: string): string | null {
  const raw = text.trim();
  if (/\s/.test(raw) && !/^-?\d{1,3}(?:\s\d{3})+(?:[.,]\d{0,8})?$/.test(raw))
    return null;
  const amount = raw.replace(/\s/g, "");
  if (
    !/^-?\d*(?:[.,]\d{0,8})?$/.test(amount) &&
    !/^-?\d{1,3}(?:\.\d{3})+,\d{0,8}$/.test(amount) &&
    !/^-?\d{1,3}(?:,\d{3})+\.\d{0,8}$/.test(amount)
  )
    return null;
  return parseDecimalInput(amount);
}

/**
 * An amount of money as people type it. Money has two decimals at most, so a
 * lone separator followed by exactly three digits can only group thousands:
 * `5.000` is five thousand reais, not five. Quantities and unit prices keep
 * {@link parseDecimalInput}, where `0.125` is a real value.
 */
export function parseMoneyInput(
  text: string,
  currency: Currency,
): string | null {
  const value = text.trim();
  const symbol = value.match(/^(R\$|US\$|\$)/)?.[0];
  if (symbol && (symbol === "R$" ? "BRL" : "USD") !== currency) return null;
  const cleaned = value.slice(symbol?.length ?? 0).trim();

  return parseLedgerInput(
    /^-?[1-9]\d{0,2}([.,])\d{3}(\1\d{3})*$/.test(cleaned)
      ? cleaned.replace(/[.,]/g, "")
      : cleaned,
  );
}

/** Plain `"12500.5"` becomes `"12.500,50"`, which {@link parseMoneyInput} reads back. */
export function formatMoneyInput(
  value: string,
  locale: string = i18n.locale ?? "en",
): string {
  const point = decimalSeparator(locale);
  const [whole = "0", fraction = ""] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+$)/g, point === "," ? "." : ",");
  const cents = fraction.slice(0, 2).padEnd(2, "0");

  return cents === "00" ? grouped : `${grouped}${point}${cents}`;
}

/** `"1,5"` typed as a percent becomes the ratio `"0.015"`. */
export function parsePercentInput(text: string): string | null {
  const value = parseLedgerInput(
    text.trim().replace(/^−/, "-").replace(/%$/, ""),
  );

  return value === null ? null : shiftDecimalPoint(value, -2);
}

/** Ratio `"0.015"` becomes `"1,5"` for editing, in the active locale. */
export function formatPercentInput(
  ratio: string | null,
  locale: string = i18n.locale ?? "en",
): string {
  if (ratio === null) {
    return "";
  }

  return shiftDecimalPoint(ratio, 2).replace(".", decimalSeparator(locale));
}

/** Plain decimal `"8.5"` becomes `"8,5"` for editing, in the active locale. */
export function formatDecimalInput(
  value: string | null,
  locale: string = i18n.locale ?? "en",
): string {
  if (value === null) {
    return "";
  }

  return tidy(value).replace(".", decimalSeparator(locale));
}

const EIGHT_PLACES = 100_000_000n;

/** A non-negative decimal string as an integer of 1e-8 units. */
function scaled(value: string): bigint {
  const [whole = "0", fraction = ""] = value.split(".");

  return (
    BigInt(whole) * EIGHT_PLACES + BigInt(fraction.padEnd(8, "0").slice(0, 8))
  );
}

/**
 * `a × b` rounded half up to cents, exactly: the value in reais is stored,
 * so it never passes through a floating-point number.
 */
export function multiplyToCents(a: string, b: string): string {
  const product = scaled(a) * scaled(b);
  const unit = (EIGHT_PLACES * EIGHT_PLACES) / 100n;
  const cents = (product + unit / 2n) / unit;

  return `${cents / 100n}.${String(cents % 100n).padStart(2, "0")}`;
}
