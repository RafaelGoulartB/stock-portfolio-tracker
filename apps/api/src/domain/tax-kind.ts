import type { AssetClass, Currency, TaxKind } from "@portifolio-tracker/shared";

const UNIT_PATTERN = /^[A-Z0-9]{4}11$/;
const BDR_PATTERN = /^[A-Z0-9]{4}(3[2-5]|39)$/;

/** How the law treats the sales of a ticker. */
export function taxKindOf(
  ticker: string,
  assetClass: AssetClass,
  currency: Currency,
): TaxKind {
  if (currency === "USD") {
    return assetClass === "stock_us" ||
      assetClass === "reit" ||
      assetClass === "etf"
      ? "foreign"
      : "uncovered";
  }

  switch (assetClass) {
    case "stock_br":
      if (UNIT_PATTERN.test(ticker)) return "unit";
      if (BDR_PATTERN.test(ticker)) return "bdr";
      return "stock";
    case "etf":
      return "etf";
    case "bdr":
      return "bdr";
    case "reit":
      return "fii";
    default:
      return "uncovered";
  }
}
