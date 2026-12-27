import type { Currency } from "@portifolio-tracker/shared";
import { DEFAULT_CURRENCY as SHARED_DEFAULT } from "@portifolio-tracker/shared";
import { i18n } from "@/i18n";

/**
 * Fixed ISO currency stored per asset. The UI locale only changes how an
 * amount is displayed (separators, symbol placement) and never converts it:
 * 100 BRL stays 100 BRL when the UI switches to English. Conversion only
 * happens explicitly through the portfolio display currency and an USD/BRL
 * rate.
 */
export type CurrencyCode = Currency;

/** Rows that predate the per-asset currency column are BRL. */
export const DEFAULT_CURRENCY: CurrencyCode = SHARED_DEFAULT;

/** API timezone used when rendering calendar dates. */
export const API_TIME_ZONE = "America/Sao_Paulo";

const moneyFormatters = new Map<string, Intl.NumberFormat>();
const integerFormatters = new Map<string, Intl.NumberFormat>();
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const decimalSeparators = new Map<string, string>();
const numberFormatters = new Map<string, Intl.NumberFormat>();

/**
 * Constructing an `Intl.NumberFormat` costs roughly fifty times more than
 * formatting with an existing one, and a portfolio table formats hundreds of
 * percentages per render. `variant` must identify the options uniquely.
 */
function numberFormatter(
  locale: string,
  variant: string,
  options: Intl.NumberFormatOptions,
): Intl.NumberFormat {
  const key = `${locale}|${variant}`;
  const cached = numberFormatters.get(key);

  if (cached) {
    return cached;
  }

  const formatter = new Intl.NumberFormat(locale, options);

  numberFormatters.set(key, formatter);

  return formatter;
}

function activeLocale(fallback = "en"): string {
  return i18n.locale ?? fallback;
}

function moneyFormatter(
  locale: string,
  currency: CurrencyCode,
): Intl.NumberFormat {
  const key = `${locale}|${currency}`;
  const cached = moneyFormatters.get(key);

  if (cached) {
    return cached;
  }

  const formatter = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  moneyFormatters.set(key, formatter);

  return formatter;
}

function integerFormatter(locale: string): Intl.NumberFormat {
  const cached = integerFormatters.get(locale);

  if (cached) {
    return cached;
  }

  const formatter = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  });

  integerFormatters.set(locale, formatter);

  return formatter;
}

function dateFormatter(locale: string): Intl.DateTimeFormat {
  const cached = dateFormatters.get(locale);

  if (cached) {
    return cached;
  }

  const formatter = new Intl.DateTimeFormat(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: API_TIME_ZONE,
  });

  dateFormatters.set(locale, formatter);

  return formatter;
}

function decimalSeparator(locale: string): string {
  const cached = decimalSeparators.get(locale);

  if (cached) {
    return cached;
  }

  const separator =
    new Intl.NumberFormat(locale)
      .formatToParts(1.1)
      .find((part) => part.type === "decimal")?.value ?? ".";

  decimalSeparators.set(locale, separator);

  return separator;
}

/**
 * Decimal strings come from the API already rounded, so formatting is the
 * only place a value is turned into a JavaScript number.
 */
export function formatMoney(
  value: string,
  currency: CurrencyCode = DEFAULT_CURRENCY,
  locale: string = activeLocale(),
): string {
  return moneyFormatter(locale, currency).format(Number(value));
}

/**
 * A unit price or per-trade cost with every digit the document printed
 * (up to the ledger's 8 places), e.g. a US execution price of 205.8585.
 */
export function formatPreciseMoney(
  value: string,
  currency: CurrencyCode = DEFAULT_CURRENCY,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, `precise-money-${currency}`, {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 8,
  }).format(Number(value));
}

export function formatSignedMoney(
  value: string,
  currency: CurrencyCode = DEFAULT_CURRENCY,
  locale: string = activeLocale(),
): string {
  const formatted = formatMoney(value, currency, locale);

  return value.startsWith("-") ? formatted : `+${formatted}`;
}

export function formatQuantity(
  value: string,
  locale: string = activeLocale(),
): string {
  const [whole = "0", fraction = ""] = value.split(".");
  const trimmed = fraction.replace(/0+$/, "");
  const wholeText = integerFormatter(locale).format(Number(whole));

  return trimmed
    ? `${wholeText}${decimalSeparator(locale)}${trimmed}`
    : wholeText;
}

/** Share of equity (`0`–`1` decimal string) rendered as a percent. */
export function formatWeight(
  value: string,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, "weight", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Number(value));
}

/**
 * Portfolio weight rendered with two decimals (`0.0146` -> `1.46%`). Targets,
 * current weights and scores live in tenths of a percentage point, so the
 * single decimal of {@link formatWeight} is too coarse for them.
 */
export function formatWeightPrecise(
  value: string,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, "weightPrecise", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value));
}

/**
 * Size of a difference between two weights in percentage points, unsigned
 * and without a unit (`-0.0457` -> `4.6`), so copy can name the direction.
 */
export function formatWeightPoints(
  value: string,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, "weightPoints", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(Math.abs(Number(value)) * 100);
}

/** Same as {@link formatWeightPrecise}, with an explicit sign. */
export function formatSignedWeightPrecise(
  value: string,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, "signedWeightPrecise", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
  }).format(Number(value));
}

/** Dimensionless factor (`1.13` decimal string) rendered as `×1.13`. */
export function formatMultiplier(
  value: string,
  locale: string = activeLocale(),
): string {
  return `×${numberFormatter(locale, "multiplier", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(value))}`;
}

/** Return ratio (`0.1` decimal string) rendered as a signed percent. */
export function formatSignedPercent(
  value: string,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, "signedPercent", {
    style: "percent",
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    signDisplay: "exceptZero",
  }).format(Number(value));
}

/** Return ratio (`0.1`) rendered as a signed percent with two decimals. */
export function formatSignedPercentPrecise(
  value: string,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, "signedPercentPrecise", {
    style: "percent",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    signDisplay: "exceptZero",
  }).format(Number(value));
}

/** Short money for chart axes and labels, e.g. `R$23.6K`. */
export function formatCompactMoney(
  value: number,
  currency: CurrencyCode = DEFAULT_CURRENCY,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, `compactMoney|${currency}`, {
    style: "currency",
    currency,
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
}

/** Ratio (`0.1`) as a plain percent for chart axes, e.g. `10%`. */
export function formatPercentAxis(
  value: number,
  locale: string = activeLocale(),
): string {
  return numberFormatter(locale, "percentAxis", {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(value);
}

export function formatTradeDate(
  value: string,
  locale: string = activeLocale(),
): string {
  const [year, month, day] = value.split("-").map(Number);

  if (!year || !month || !day) {
    return value;
  }

  // Midday UTC keeps the calendar day stable across the API timezone.
  const date = new Date(Date.UTC(year, month - 1, day, 12));

  return dateFormatter(locale).format(date);
}

export function signOf(value: string): "positive" | "negative" | "zero" {
  if (value.startsWith("-")) {
    return "negative";
  }

  return Number(value) === 0 ? "zero" : "positive";
}

export function pnlClassName(value: string): string {
  const sign = signOf(value);

  if (sign === "positive") {
    return "text-gain";
  }

  return sign === "negative" ? "text-loss" : "text-muted-foreground";
}
