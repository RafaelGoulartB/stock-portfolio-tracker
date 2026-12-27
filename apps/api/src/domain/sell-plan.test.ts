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

describe("diluting an oversized holding with deposits", () => {
  it("uses the same destination as the sale scenario and includes cash in the book", () => {
    expect(plan([row()], { monthlyContribution: "5000" }).withoutSales).toEqual(
      [
        {
          ticker: "ITUB3",
          amount: "120000.00",
          months: "24",
          fillBefore: "2.4",
          weight: "0.06000000",
          destination: "0.03750000",
        },
      ],
    );
  });
  it("rounds the required amount and the elapsed deposits up, in either currency", () => {
    // 12,000.01 / 9% - 100,000 = 33,333.444… . Three deposits fall short.
    for (const displayCurrency of ["BRL", "USD"] as const) {
      const result = plan(
        [row({ target: "0.06", fill: "2.00000167", marketValue: "12000.01" })],
        {
          portfolioValue: "100000",
          monthlyContribution: "11111.14",
          displayCurrency,
        },
      );
      expect(result.withoutSales[0]).toMatchObject({
        amount: "33333.45",
        months: "4",
      });
    }
  });
  it("works without a budget, a tradable unit or any tax room", () => {
    const result = plan(
      [row({ marketPrice: null }), row({ ticker: "SECOND3" })],
      { soldThisMonthBrl: "20000", monthlyContribution: "0" },
    );
    expect(result.trims).toEqual([]);
    expect(result.withoutSales).toHaveLength(2);
    expect(result.withoutSales[0]).toMatchObject({
      amount: "120000.00",
      months: null,
    });
  });
  it("does not suggest liquidating fixed income by fictitious units", () => {
    const result = plan([row({ assetClass: "fixed_income", ticker: "LCI" })]);
    expect(result.trims).toEqual([]);
    expect(result.withoutSales).toHaveLength(1);
  });
  it("suppresses both alternatives if a holding is unpriced or the target is zero", () => {
    for (const rows of [
      [row(), row({ ticker: "OTHER3", marketValue: null })],
      [row({ target: "0" })],
    ]) {
      expect(plan(rows)).toMatchObject({ trims: [], withoutSales: [] });
    }
  });
});
