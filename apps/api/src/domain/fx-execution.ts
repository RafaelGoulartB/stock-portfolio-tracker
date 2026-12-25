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
 * Spot USD/BRL inflated by the contribution spread and IOF. Valuation of
 * existing positions keeps using the raw spot; only the planner reads this.
 */
export function usdBrlExecutionRate(spot: string): string {
  const factor = mul(
    add(ONE, toDecimal(FX_EXECUTION_SPREAD)),
    add(ONE, toDecimal(FX_EXECUTION_IOF)),
  );

  return formatDecimal(mul(toDecimal(spot), factor), PRICE_PLACES);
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
          mul(native, toDecimal(usdBrlExecutionRate(usdBrlSpot))),
          PRICE_PLACES,
        ),
        fxApplied: true,
      }
    : {
        price: formatDecimal(div(native, toDecimal(usdBrlSpot)), PRICE_PLACES),
        fxApplied: false,
      };
}
