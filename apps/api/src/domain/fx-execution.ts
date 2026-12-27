import {
  type Currency,
  FX_EXECUTION_IOF,
  FX_EXECUTION_SPREAD,
} from "@portifolio-tracker/shared";
import { add, div, formatDecimal, mul, toDecimal } from "../lib/decimal";

const ONE = toDecimal("1");
/** A unit price is multiplied by the units, so cents here would add up. */
const PRICE_PLACES = 8;

/**
 * Simulated cost over spot for a new purchase. An all-in cost supplied
 * by the investor replaces both assumptions, so charges are never stacked.
 */
export function defaultExecutionCost(): string {
  const factor = mul(
    add(ONE, toDecimal(FX_EXECUTION_SPREAD)),
    add(ONE, toDecimal(FX_EXECUTION_IOF)),
  );

  return formatDecimal(factor - ONE);
}

export function usdBrlExecutionRate(
  spot: string,
  totalCost = defaultExecutionCost(),
): string {
  const extra = toDecimal(totalCost);
  if (extra < 0n) throw new RangeError("Negative conversion cost");
  return formatDecimal(mul(toDecimal(spot), add(ONE, extra)), PRICE_PLACES);
}

/**
 * Display-currency price used to turn a contribution slice into units.
 * USD assets shown in BRL pay the VET rate; every other pair uses spot.
 */
export function executionPrice(
  nativePrice: string | null,
  from: Currency,
  display: Currency,
  usdBrlSpot: string | null,
  totalCost?: string,
): { price: string | null; fxApplied: boolean } {
  if (nativePrice === null) {
    return { price: null, fxApplied: false };
  }

  if (from === display) {
    return {
      price: formatDecimal(toDecimal(nativePrice), PRICE_PLACES),
      fxApplied: false,
    };
  }

  if (usdBrlSpot === null) {
    return { price: null, fxApplied: false };
  }

  const native = toDecimal(nativePrice);

  return from === "USD"
    ? {
        price: formatDecimal(
          mul(native, toDecimal(usdBrlExecutionRate(usdBrlSpot, totalCost))),
          PRICE_PLACES,
        ),
        fxApplied: true,
      }
    : {
        price: formatDecimal(div(native, toDecimal(usdBrlSpot)), PRICE_PLACES),
        fxApplied: false,
      };
}
