import type { RiskMeasurement } from "@portifolio-tracker/shared";
import type { RouterOutputs } from "@/lib/api";
import { type CurrencyCode, formatSignedPercent } from "@/lib/format";

export type RiskData = RouterOutputs["risk"]["overview"];
export type { RiskMeasurement };

/** Money of an estimate, without a sign: three digits say all it knows. */
export function roundMoney(
  value: string,
  currency: CurrencyCode,
  locale: string,
): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumSignificantDigits: 3,
  }).format(Math.abs(Number(value)));
}

/** {@link roundMoney} with the sign of the change. */
export function roundSignedMoney(
  value: string,
  currency: CurrencyCode,
  locale: string,
): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
    maximumSignificantDigits: 3,
    signDisplay: "exceptZero",
  }).format(Number(value));
}

/** Percent of an estimate, signed: whole unless it is under 1%. */
export function roundSignedPercent(value: string, locale: string): string {
  return Math.abs(Number(value)) < 0.01
    ? formatSignedPercent(value, locale)
    : new Intl.NumberFormat(locale, {
        style: "percent",
        maximumFractionDigits: 0,
        signDisplay: "exceptZero",
      }).format(Number(value));
}

/** Percent without a sign, for copy that already says "fell". */
export function plainPercent(value: string, locale: string, digits = 1) {
  return new Intl.NumberFormat(locale, {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(Math.abs(Number(value)));
}

/** `2.3x`: how many times one amount holds another. */
export function times(value: number, locale: string): string {
  return `${new Intl.NumberFormat(locale, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  }).format(value)}x`;
}
