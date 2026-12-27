import { describe, expect, it } from "vitest";
import type { ConsolidationInput } from "./positions";
import { exemptSalesInMonth, planTrims, type TrimRow } from "./sell-plan";

function trade(overrides: Partial<ConsolidationInput>): ConsolidationInput {
  return {
    ticker: "ITUB3",
    assetClass: "stock_br",
    currency: "BRL",
    side: "sell",
    quantity: "100",
    price: "30",
    fees: "0",
    tradedAt: "2026-09-10",
    createdAt: new Date("2026-09-10T12:00:00Z"),
    ...overrides,
  };
}

/** 6% of a 200,000 book with a 2.5% target: 2.4 times its size, at 40 each. */
function row(overrides: Partial<TrimRow> = {}): TrimRow {
  return {
    ticker: "ITUB3",
    assetClass: "stock_br",
    currency: "BRL",
    quantity: "300",
    marketValue: "12000",
    marketPrice: "40",
    unrealizedPnl: "3000",
    target: "0.025",
    fill: "2.4",
    unitPlaces: 0,
    ...overrides,
  };
}

const plan = (
  rows: TrimRow[],
  overrides: Partial<Parameters<typeof planTrims>[0]> = {},
) =>
  planTrims({
    rows,
    portfolioValue: "200000",
    displayCurrency: "BRL",
    usdBrlRate: null,
    soldThisMonthBrl: "0",
    ...overrides,
  });

describe("exemptSalesInMonth", () => {
  it("adds gross Brazilian share sales of the current month only", () => {
    expect(
      exemptSalesInMonth(
        [
          trade({}),
          trade({ tradedAt: "2026-08-31" }),
          trade({ side: "buy" }),
          trade({ assetClass: "reit", ticker: "HGLG11" }),
          trade({ ticker: "BPAC11" }),
          trade({ assetClass: "stock_us", currency: "USD", ticker: "AAPL" }),
        ],
        "2026-09-27",
      ),
    ).toBe("3000.00");
  });
});

describe("planTrims", () => {
  it("brings an oversized share back to 1.5 times its target", () => {
    // Keeps 2.5% × 1.5 × 200,000 = 7,500; 4,500 over at 40 is 112 shares.
    expect(plan([row()]).trims).toEqual([
      {
        ticker: "ITUB3",
        currency: "BRL",
        units: "112.0000",
        amount: "4480.00",
        fillBefore: "2.4",
        fillAfter: "1.50400000",
        tax: "exempt",
        partial: false,
      },
    ]);
  });

  it("leaves anything up to twice its target alone, however dear", () => {
    expect(plan([row({ fill: "2" }), row({ fill: null })]).trims).toEqual([]);
  });

  it("stops short of the monthly exemption, most oversized first", () => {
    const result = plan(
      [row(), row({ ticker: "WEGE3", fill: "4", target: "0.015" })],
      { soldThisMonthBrl: "10000" },
    );

    // 20,000 − 1,000 margin − 10,000 sold leaves 9,000; WEGE3 takes 7,480.
    expect(result.room).toBe("9000.00");
    expect(result.trims).toMatchObject([
      { ticker: "WEGE3", amount: "7480.00", partial: false },
      { ticker: "ITUB3", amount: "1520.00", partial: true },
    ]);
  });

  it("suggests nothing exempt once the month is used up", () => {
    expect(plan([row()], { soldThisMonthBrl: "19500" }).trims).toEqual([]);
  });

  it("never calls the sale of a unit exempt", () => {
    expect(plan([row({ ticker: "BPAC11" })]).trims).toMatchObject([
      { tax: "taxed" },
    ]);
  });

  it("tells a sale without a gain from a taxed one", () => {
    const foreign = {
      ticker: "MU",
      assetClass: "stock_us",
      currency: "USD",
      unitPlaces: 4,
    } as const;

    expect(
      plan([
        row({ ...foreign, unrealizedPnl: "-10" }),
        row({ ...foreign, ticker: "AMZN", unrealizedPnl: "10" }),
      ]).trims.map((trim) => [trim.ticker, trim.tax]),
    ).toEqual([
      ["AMZN", "taxed"],
      ["MU", "no-gain"],
    ]);
  });

  it("needs a rate to fit the BRL exemption into dollars", () => {
    const usd = { displayCurrency: "USD" as const };

    expect(plan([row()], usd).room).toBeNull();
    // Units of a BRL share follow from BRL prices alone.
    expect(plan([row()], usd).trims).toHaveLength(1);
    expect(plan([row()], { ...usd, usdBrlRate: "5" }).room).toBe("3800.00");
  });

  it("does not pass the limit by a cent when seen in dollars", () => {
    // 600 shares at R$ 30.02 on top of R$ 988.01 would make R$ 19,000.01.
    const [trim] = plan(
      [
        row({
          quantity: "1000",
          marketValue: "5003.33",
          marketPrice: "30.02",
          target: "0.05",
          fill: "10",
        }),
      ],
      {
        portfolioValue: "10000",
        displayCurrency: "USD",
        usdBrlRate: "6",
        soldThisMonthBrl: "988.01",
      },
    ).trims;

    expect(trim?.units).toBe("599.0000");
    expect(trim?.partial).toBe(true);
  });

  it("ignores an excess smaller than what can be traded", () => {
    expect(
      plan(
        [
          row({
            ticker: "BRK-A",
            assetClass: "stock_us",
            currency: "USD",
            quantity: "0.0002",
            marketValue: "120",
            marketPrice: "600000",
            target: "0.00025",
            fill: "2.4",
            unitPlaces: 4,
          }),
        ],
        { portfolioValue: "300000" },
      ).trims,
    ).toEqual([]);
  });
});
