import { describe, expect, it } from "vitest";
import {
  adjustForSplits,
  availableBeforeOversell,
  availableQuantity,
  buildTickerLedger,
  type ConsolidationInput,
  consolidatePositions,
  convertMoney,
  convertPositions,
  effectiveQuantity,
  filterTransactionsByAsOf,
  type IdentifiedEntry,
  oversellAfterRemoval,
  oversellAfterReplacement,
  pendingSplitSuggestions,
  portfolioReturnContribution,
  positionConcentration,
  type SplitEvent,
  summarizePositions,
  type TickerLedgerEntry,
  tickerCurrencies,
  tradeCashTotal,
  unitsHeldBefore,
  valuePositions,
  withCashPosition,
} from "./positions";

let sequence = 0;

function tx(
  partial: Partial<ConsolidationInput> & Pick<ConsolidationInput, "side">,
): ConsolidationInput {
  sequence += 1;

  return {
    ticker: "PETR4",
    assetClass: "stock_br",
    currency: "BRL",
    quantity: "1",
    price: "10",
    fees: "0",
    tradedAt: "2026-01-01",
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, sequence)),
    ...partial,
  };
}

describe("consolidatePositions", () => {
  it("averages buy costs including fees", () => {
    const [position] = consolidatePositions([
      tx({ side: "buy", quantity: "100", price: "30", fees: "5" }),
      tx({ side: "buy", quantity: "50", price: "36", fees: "5" }),
    ]);

    expect(position).toMatchObject({
      ticker: "PETR4",
      quantity: "150.00000000",
      investedCost: "4810.00",
      averagePrice: "32.07",
      realizedPnl: "0.00",
      transactionCount: 2,
    });
  });

  it("releases cost at the average price on a partial sell", () => {
    const [position] = consolidatePositions([
      tx({ side: "buy", quantity: "100", price: "10" }),
      tx({ side: "sell", quantity: "40", price: "15", fees: "10" }),
    ]);

    expect(position).toMatchObject({
      quantity: "60.00000000",
      averagePrice: "10.00",
      investedCost: "600.00",
      realizedPnl: "190.00",
    });
  });

  it("zeroes the cost basis when the position is fully closed", () => {
    const [position] = consolidatePositions([
      tx({ side: "buy", quantity: "10", price: "100" }),
      tx({ side: "sell", quantity: "10", price: "120", fees: "20" }),
    ]);

    expect(position).toMatchObject({
      quantity: "0.00000000",
      averagePrice: "0.00",
      investedCost: "0.00",
      realizedPnl: "180.00",
    });
  });

  it("processes transactions in trade date order regardless of input order", () => {
    const [position] = consolidatePositions([
      tx({ side: "sell", quantity: "5", price: "20", tradedAt: "2026-02-10" }),
      tx({ side: "buy", quantity: "10", price: "10", tradedAt: "2026-01-05" }),
    ]);

    expect(position).toMatchObject({
      quantity: "5.00000000",
      averagePrice: "10.00",
      realizedPnl: "50.00",
      lastTradedAt: "2026-02-10",
    });
  });

  it("keeps fractional quantities exact", () => {
    const [position] = consolidatePositions([
      tx({
        ticker: "BTC",
        assetClass: "crypto",
        side: "buy",
        quantity: "0.00500000",
        price: "350000",
      }),
    ]);

    expect(position).toMatchObject({
      ticker: "BTC",
      quantity: "0.00500000",
      investedCost: "1750.00",
      averagePrice: "350000.00",
    });
  });

  it("groups by ticker and sorts alphabetically", () => {
    const positions = consolidatePositions([
      tx({ ticker: "VALE3", side: "buy" }),
      tx({ ticker: "ITUB4", side: "buy" }),
    ]);

    expect(positions.map((position) => position.ticker)).toEqual([
      "ITUB4",
      "VALE3",
    ]);
  });
});

function ledgerTx(
  partial: Partial<TickerLedgerEntry> & Pick<TickerLedgerEntry, "side">,
): TickerLedgerEntry {
  const base = tx(partial);

  return {
    ...base,
    id: `trade-${base.createdAt.getTime()}`,
    notes: partial.notes ?? null,
    ...partial,
  };
}

describe("buildTickerLedger", () => {
  it("returns an empty ledger when the ticker has no trades", () => {
    expect(buildTickerLedger("PETR4", [])).toMatchObject({
      ticker: "PETR4",
      currency: null,
      trades: [],
      buyCount: 0,
      sellCount: 0,
      realizedPnl: "0.00",
      investedCost: "0.00",
    });
  });

  it("books realized P&L on a sell at the moving average", () => {
    const ledger = buildTickerLedger("PETR4", [
      ledgerTx({ side: "buy", quantity: "100", price: "10" }),
      ledgerTx({
        side: "sell",
        quantity: "40",
        price: "15",
        fees: "10",
        tradedAt: "2026-01-02",
      }),
    ]);

    expect(ledger).toMatchObject({
      currency: "BRL",
      buyCount: 1,
      sellCount: 1,
      buyTotal: "1000.00",
      sellTotal: "590.00",
      realizedPnl: "190.00",
      investedCost: "600.00",
      quantity: "60.00000000",
      averagePrice: "10.00",
    });
    expect(ledger.trades).toHaveLength(2);
    expect(ledger.trades[0]).toMatchObject({
      side: "sell",
      realizedPnl: "190.00",
      quantityAfter: "60.00000000",
      averagePriceAfter: "10.00",
    });
    expect(ledger.trades[1]).toMatchObject({
      side: "buy",
      realizedPnl: null,
      quantityAfter: "100.00000000",
      averagePriceAfter: "10.00",
    });
  });

  it("matches consolidatePositions realized P&L across several sells", () => {
    const rows = [
      ledgerTx({ side: "buy", quantity: "10", price: "100" }),
      ledgerTx({
        side: "sell",
        quantity: "4",
        price: "120",
        tradedAt: "2026-01-02",
      }),
      ledgerTx({
        side: "buy",
        quantity: "6",
        price: "80",
        tradedAt: "2026-01-03",
      }),
      ledgerTx({
        side: "sell",
        quantity: "5",
        price: "90",
        tradedAt: "2026-01-04",
      }),
    ];
    const [position] = consolidatePositions(rows);
    const ledger = buildTickerLedger("PETR4", rows);

    expect(ledger.realizedPnl).toBe(position?.realizedPnl);
    expect(ledger.investedCost).toBe(position?.investedCost);
    expect(ledger.quantity).toBe(position?.quantity);
    expect(
      ledger.trades
        .filter((trade) => trade.realizedPnl !== null)
        .reduce((sum, trade) => sum + Number(trade.realizedPnl), 0)
        .toFixed(2),
    ).toBe(ledger.realizedPnl);
  });
});

describe("summarizePositions", () => {
  it("totals invested cost and realized P&L in the display currency", () => {
    const native = consolidatePositions([
      tx({ ticker: "ITUB4", side: "buy", quantity: "100", price: "20" }),
      tx({ ticker: "VALE3", side: "buy", quantity: "10", price: "60" }),
      tx({ ticker: "VALE3", side: "sell", quantity: "10", price: "70" }),
    ]);
    const positions = convertPositions(native, "BRL", null);

    expect(summarizePositions(positions, "BRL", null)).toEqual({
      openPositions: 1,
      closedPositions: 1,
      displayCurrency: "BRL",
      usdBrlRate: null,
      totalInvested: "2000.00",
      totalRealizedPnl: "100.00",
      totalsByCurrency: [
        { currency: "BRL", investedCost: "2000.00", realizedPnl: "100.00" },
      ],
      asOf: null,
      totalMarketValue: "0.00",
      quotedInvestedCost: "0.00",
      totalUnrealizedPnl: "0.00",
      totalUnrealizedPnlPercent: null,
      quotedPositions: 0,
      unquotedPositions: 1,
    });
  });

  it("converts foreign positions at the consolidation rate", () => {
    const native = consolidatePositions([
      tx({ ticker: "ITUB4", side: "buy", quantity: "100", price: "20" }),
      tx({
        ticker: "AAPL",
        assetClass: "stock_us",
        currency: "USD",
        side: "buy",
        quantity: "10",
        price: "200",
      }),
    ]);
    const positions = convertPositions(native, "BRL", "5");

    expect(summarizePositions(positions, "BRL", "5")).toMatchObject({
      displayCurrency: "BRL",
      usdBrlRate: "5",
      // 2000 BRL + 2000 USD * 5.
      totalInvested: "12000.00",
      totalsByCurrency: [
        { currency: "BRL", investedCost: "2000.00", realizedPnl: "0.00" },
        { currency: "USD", investedCost: "2000.00", realizedPnl: "0.00" },
      ],
    });
    expect(
      positions.find((position) => position.ticker === "AAPL"),
    ).toMatchObject({
      currency: "USD",
      displayCurrency: "BRL",
      investedCost: "2000.00",
      convertedInvestedCost: "10000.00",
    });
  });
});

describe("multi-currency consolidation", () => {
  it("never averages BRL and USD costs of the same ticker together", () => {
    const positions = consolidatePositions([
      tx({ side: "buy", quantity: "10", price: "30" }),
      tx({
        side: "buy",
        currency: "USD",
        quantity: "10",
        price: "30",
        tradedAt: "2026-01-02",
      }),
    ]);

    expect(positions).toHaveLength(2);
    expect(positions.map((position) => position.currency).sort()).toEqual([
      "BRL",
      "USD",
    ]);
  });

  it("requires a rate only when holdings span both currencies", () => {
    const single = consolidatePositions([tx({ side: "buy" })]);

    expect(() => convertPositions(single, "BRL", null)).not.toThrow();

    const mixed = consolidatePositions([
      tx({ side: "buy" }),
      tx({ side: "buy", currency: "USD", tradedAt: "2026-01-02" }),
    ]);

    expect(() => convertPositions(mixed, "BRL", null)).toThrow();
  });

  it("converts amounts through the USD/BRL rate", () => {
    expect(convertMoney("2000.00", "USD", "BRL", "5")).toBe("10000.00");
    expect(convertMoney("10000.00", "BRL", "USD", "5")).toBe("2000.00");
    expect(convertMoney("100.00", "BRL", "BRL", "5")).toBe("100.00");
  });
});

describe("availableQuantity", () => {
  it("reports what is left to sell", () => {
    const log = [
      tx({ side: "buy", quantity: "30", price: "10" }),
      tx({ side: "sell", quantity: "12", price: "11" }),
    ];

    expect(availableQuantity(log, "PETR4")).toBe("18.00000000");
    expect(availableQuantity(log, "MGLU3")).toBe("0.00000000");
  });
});

describe("availableBeforeOversell", () => {
  it("rejects a backdated sale that a later buy would otherwise hide", () => {
    const log = [
      tx({ side: "sell", quantity: "5", tradedAt: "2026-01-01" }),
      tx({ side: "buy", quantity: "10", tradedAt: "2026-01-02" }),
    ];

    expect(availableBeforeOversell(log, "PETR4")).toBe("0.00000000");
    expect(availableQuantity(log, "PETR4")).toBe("10.00000000");
  });

  it("accepts sales that are covered at their point in the ledger", () => {
    const log = [
      tx({ side: "buy", quantity: "10", tradedAt: "2026-01-01" }),
      tx({ side: "sell", quantity: "5", tradedAt: "2026-01-02" }),
    ];

    expect(availableBeforeOversell(log, "PETR4")).toBeNull();
  });
});

describe("oversellAfterRemoval", () => {
  let idSequence = 0;

  function identified(
    partial: Partial<IdentifiedEntry> & Pick<IdentifiedEntry, "side">,
  ): IdentifiedEntry {
    idSequence += 1;

    return { ...tx(partial), id: `id-${idSequence}` };
  }

  it("rejects removing a buy that a later sale still depends on", () => {
    const buy = identified({
      side: "buy",
      quantity: "10",
      tradedAt: "2026-01-01",
    });
    const sell = identified({
      side: "sell",
      quantity: "8",
      tradedAt: "2026-02-01",
    });

    // Deleting the buy leaves the 8-share sale uncovered from a 0 balance.
    expect(oversellAfterRemoval([buy, sell], "PETR4", buy.id)).toBe(
      "0.00000000",
    );
  });

  it("allows removing a buy that leaves later sales covered", () => {
    const firstBuy = identified({
      side: "buy",
      quantity: "10",
      tradedAt: "2026-01-01",
    });
    const secondBuy = identified({
      side: "buy",
      quantity: "10",
      tradedAt: "2026-01-15",
    });
    const sell = identified({
      side: "sell",
      quantity: "8",
      tradedAt: "2026-02-01",
    });

    expect(
      oversellAfterRemoval([firstBuy, secondBuy, sell], "PETR4", secondBuy.id),
    ).toBeNull();
  });

  it("allows removing a sell", () => {
    const buy = identified({
      side: "buy",
      quantity: "10",
      tradedAt: "2026-01-01",
    });
    const sell = identified({
      side: "sell",
      quantity: "5",
      tradedAt: "2026-02-01",
    });

    expect(oversellAfterRemoval([buy, sell], "PETR4", sell.id)).toBeNull();
  });

  it("ignores entries for other tickers when replaying the ledger", () => {
    const target = identified({
      ticker: "PETR4",
      side: "buy",
      quantity: "10",
      tradedAt: "2026-01-01",
    });
    const otherTickerSell = identified({
      ticker: "VALE3",
      side: "sell",
      quantity: "50",
      tradedAt: "2026-03-01",
    });

    // A large sale of an unrelated ticker never blocks this removal.
    expect(
      oversellAfterRemoval([target, otherTickerSell], "PETR4", target.id),
    ).toBeNull();
  });
});

describe("tickerCurrencies", () => {
  it("lists the currencies already used by a ticker", () => {
    const log = [tx({ side: "buy" })];

    expect(tickerCurrencies(log, "PETR4")).toEqual(["BRL"]);
    expect(tickerCurrencies(log, "AAPL")).toEqual([]);
  });
});

describe("filterTransactionsByAsOf", () => {
  it("keeps only trades on or before the snapshot day", () => {
    const log = [
      tx({ side: "buy", quantity: "10", tradedAt: "2024-03-04" }),
      tx({ side: "buy", quantity: "5", tradedAt: "2024-11-18" }),
    ];

    expect(filterTransactionsByAsOf(log, null)).toHaveLength(2);
    expect(filterTransactionsByAsOf(log, "2024-06-30")).toHaveLength(1);
    expect(filterTransactionsByAsOf(log, "2024-03-04")).toHaveLength(1);
  });
});

describe("valuePositions", () => {
  it("values open positions and weights them by quoted equity", () => {
    const native = consolidatePositions([
      tx({ ticker: "ITUB4", side: "buy", quantity: "100", price: "20" }),
      tx({ ticker: "VALE3", side: "buy", quantity: "10", price: "60" }),
    ]);
    const positions = convertPositions(native, "BRL", null);
    const valued = valuePositions(
      positions,
      new Map(
        [
          { ticker: "ITUB4", price: "30", asOf: "2024-06-28" },
          { ticker: "VALE3", price: "70", asOf: "2024-06-28" },
        ].map((quote) => [quote.ticker, quote]),
      ),
      "BRL",
      null,
    );

    expect(valued.find((p) => p.ticker === "ITUB4")).toMatchObject({
      marketPrice: "30.00000000",
      marketValue: "3000.00",
      convertedMarketValue: "3000.00",
      // 3000 market value against a 2000 cost basis.
      unrealizedPnl: "1000.00",
      convertedUnrealizedPnl: "1000.00",
      unrealizedPnlPercent: "0.500000",
      quoteMissing: false,
    });

    const weights = valued.reduce((sum, p) => sum + Number(p.weight ?? 0), 0);
    expect(weights).toBeCloseTo(1, 6);
    const summary = summarizePositions(valued, "BRL", null, "2024-06-30");
    expect(summary).toMatchObject({
      asOf: "2024-06-30",
      totalMarketValue: "3700.00",
      quotedInvestedCost: "2600.00",
      totalUnrealizedPnl: "1100.00",
      totalUnrealizedPnlPercent: "0.423077",
      quotedPositions: 2,
      unquotedPositions: 0,
    });
    expect(
      valued.map((position) =>
        portfolioReturnContribution(
          position.convertedUnrealizedPnl,
          summary.quotedInvestedCost,
        ),
      ),
    ).toEqual(["0.384615", "0.038462"]);
  });

  it("keeps the open result negative when the quote is below the average cost", () => {
    const native = consolidatePositions([
      tx({
        ticker: "AAPL",
        assetClass: "stock_us",
        currency: "USD",
        side: "buy",
        quantity: "10",
        price: "200",
      }),
    ]);
    const [valued] = valuePositions(
      convertPositions(native, "BRL", "5"),
      new Map([["AAPL", { ticker: "AAPL", price: "180", asOf: "2024-06-28" }]]),
      "BRL",
      "5",
    );

    expect(valued).toMatchObject({
      marketValue: "1800.00",
      convertedMarketValue: "9000.00",
      unrealizedPnl: "-200.00",
      convertedUnrealizedPnl: "-1000.00",
      unrealizedPnlPercent: "-0.100000",
    });
  });

  it("keeps a fixed-income balance out of calculated returns", () => {
    const native = consolidatePositions([
      tx({
        ticker: "TESOURO SELIC 2031",
        assetClass: "fixed_income",
        side: "buy",
        quantity: "1",
        price: "10000",
      }),
    ]);
    const [valued] = valuePositions(
      convertPositions(native, "BRL", null),
      new Map([
        [
          "TESOURO SELIC 2031",
          { ticker: "TESOURO SELIC 2031", price: "10500", asOf: "2026-09-07" },
        ],
      ]),
      "BRL",
      null,
    );

    expect(valued).toMatchObject({
      marketValue: "10500.00",
      unrealizedPnl: null,
      convertedUnrealizedPnl: null,
      unrealizedPnlPercent: null,
    });
    expect(summarizePositions([valued], "BRL", null)).toMatchObject({
      totalMarketValue: "10500.00",
      quotedInvestedCost: "0.00",
      totalUnrealizedPnl: "0.00",
      totalUnrealizedPnlPercent: null,
    });
  });

  it("includes cash in net worth and weights without inventing a return", () => {
    const [stock] = valuePositions(
      convertPositions(
        consolidatePositions([
          tx({ side: "buy", quantity: "10", price: "100" }),
        ]),
        "BRL",
        null,
      ),
      new Map([
        ["PETR4", { ticker: "PETR4", price: "100", asOf: "2026-09-07" }],
      ]),
      "BRL",
      null,
    );
    if (!stock) throw new Error("expected stock position");
    const positions = withCashPosition([stock], "500", "BRL", null);
    const cash = positions.find((position) => position.assetClass === "cash");

    expect(cash).toMatchObject({
      ticker: "CASH",
      averagePrice: "500.00",
      investedCost: "500.00",
      convertedAveragePrice: "500.00",
      convertedInvestedCost: "500.00",
      marketPrice: "500.00",
      convertedMarketValue: "500.00",
      weight: "0.33333333",
      quoteMissing: false,
      unrealizedPnl: "0.00",
      convertedUnrealizedPnl: "0.00",
      unrealizedPnlPercent: "0.000000",
    });
    expect(positions[0]?.weight).toBe("0.66666667");
    expect(summarizePositions(positions, "BRL", null)).toMatchObject({
      totalInvested: "1500.00",
      totalMarketValue: "1500.00",
      quotedInvestedCost: "1500.00",
      totalUnrealizedPnl: "0.00",
      totalUnrealizedPnlPercent: "0.000000",
    });
  });

  it("includes zero-return cash in the portfolio return base", () => {
    const [stock] = valuePositions(
      convertPositions(
        consolidatePositions([
          tx({ side: "buy", quantity: "10", price: "100" }),
        ]),
        "BRL",
        null,
      ),
      new Map([
        ["PETR4", { ticker: "PETR4", price: "110", asOf: "2026-09-08" }],
      ]),
      "BRL",
      null,
    );

    if (!stock) throw new Error("expected stock position");

    expect(
      summarizePositions(
        withCashPosition([stock], "500", "BRL", null),
        "BRL",
        null,
      ),
    ).toMatchObject({
      totalInvested: "1500.00",
      totalMarketValue: "1600.00",
      totalUnrealizedPnl: "100.00",
      totalUnrealizedPnlPercent: "0.066667",
    });
  });

  it("converts the BRL cash balance with the explicit rate", () => {
    const [cash] = withCashPosition([], "500", "USD", "5");

    expect(cash).toMatchObject({
      averagePrice: "500.00",
      investedCost: "500.00",
      convertedAveragePrice: "100.00",
      convertedInvestedCost: "100.00",
      marketPrice: "500.00",
      convertedMarketValue: "100.00",
      convertedUnrealizedPnl: "0.00",
    });
    expect(() => withCashPosition([], "500", "USD", null)).toThrow(
      "USD/BRL rate",
    );
  });

  it("flags tickers without a quote instead of guessing", () => {
    const native = consolidatePositions([
      tx({ ticker: "ITUB4", side: "buy", quantity: "100", price: "20" }),
    ]);
    const [valued] = valuePositions(
      convertPositions(native, "BRL", null),
      new Map(),
      "BRL",
      null,
    );

    expect(valued).toMatchObject({
      marketValue: null,
      weight: null,
      unrealizedPnl: null,
      convertedUnrealizedPnl: null,
      unrealizedPnlPercent: null,
      quoteMissing: true,
    });
    expect(
      summarizePositions([valued], "BRL", null, "2024-06-30"),
    ).toMatchObject({
      totalMarketValue: "0.00",
      quotedInvestedCost: "0.00",
      totalUnrealizedPnl: "0.00",
      totalUnrealizedPnlPercent: null,
      quotedPositions: 0,
      unquotedPositions: 1,
    });
  });
});

describe("positionConcentration", () => {
  function book(values: Record<string, string>, cash = "0") {
    const native = consolidatePositions(
      Object.keys(values).map((ticker) =>
        tx({ ticker, side: "buy", quantity: "1", price: "1" }),
      ),
    );
    const valued = valuePositions(
      convertPositions(native, "BRL", null),
      new Map(
        Object.entries(values).map(([ticker, price]) => [
          ticker,
          { ticker, price, asOf: "2024-06-28" },
        ]),
      ),
      "BRL",
      null,
    );

    return withCashPosition(valued, cash, "BRL", null);
  }

  it("counts equal weights as that many effective positions", () => {
    const result = positionConcentration(
      book({ AAAA3: "25", BBBB3: "25", CCCC3: "25", DDDD3: "25" }),
    );

    expect(result).toMatchObject({
      positions: 4,
      top5Weight: "1.00000000",
      effectivePositions: "4.00",
      halfOfValueIn: 2,
    });
  });

  it("shrinks the effective count when one position dominates", () => {
    const result = positionConcentration(
      book({ AAAA3: "70", BBBB3: "10", CCCC3: "10", DDDD3: "10" }),
    );

    // 1 / (0.49 + 3 × 0.01) = 1.923…
    expect(result).toMatchObject({
      largest: { ticker: "AAAA3", weight: "0.70000000" },
      effectivePositions: "1.92",
      halfOfValueIn: 1,
    });
  });

  it("leaves cash out of the invested weights", () => {
    const result = positionConcentration(
      book({ AAAA3: "50", BBBB3: "50" }, "900"),
    );

    expect(result).toMatchObject({
      positions: 2,
      largest: { weight: "0.50000000" },
      effectivePositions: "2.00",
    });
  });

  it("has nothing to measure without an invested position", () => {
    expect(positionConcentration(book({}, "100"))).toBeNull();
  });
});

describe("portfolio return contribution", () => {
  it("expresses one asset's open result over the portfolio cost basis", () => {
    expect(portfolioReturnContribution("500.00", "10000.00")).toBe("0.050000");
    expect(portfolioReturnContribution("-250.00", "10000.00")).toBe(
      "-0.025000",
    );
  });

  it("keeps unavailable results and zero invested cost explicit", () => {
    expect(portfolioReturnContribution(null, "100.00")).toBeNull();
    expect(portfolioReturnContribution("10.00", "0.00")).toBeNull();
  });
});

describe("oversellAfterReplacement", () => {
  let idSequence = 0;

  function identified(
    partial: Partial<IdentifiedEntry> & Pick<IdentifiedEntry, "side">,
  ): IdentifiedEntry {
    idSequence += 1;

    return { ...tx(partial), id: `edit-${idSequence}` };
  }

  const buy = identified({
    side: "buy",
    quantity: "10",
    tradedAt: "2026-01-01",
  });
  const sell = identified({
    side: "sell",
    quantity: "8",
    tradedAt: "2026-02-01",
  });

  it("rejects shrinking a buy below what a later sale needs", () => {
    expect(
      oversellAfterReplacement([buy, sell], buy.id, { ...buy, quantity: "5" }),
    ).toEqual({ ticker: "PETR4", available: "5.00000000" });
  });

  it("rejects moving a buy after the sale it covered", () => {
    expect(
      oversellAfterReplacement([buy, sell], buy.id, {
        ...buy,
        tradedAt: "2026-03-01",
      }),
    ).toEqual({ ticker: "PETR4", available: "0.00000000" });
  });

  it("replays the old ticker when a buy is renamed away", () => {
    expect(
      oversellAfterReplacement([buy, sell], buy.id, {
        ...buy,
        ticker: "VALE3",
      }),
    ).toEqual({ ticker: "PETR4", available: "0.00000000" });
  });

  it("rejects growing a sale beyond the holding", () => {
    expect(
      oversellAfterReplacement([buy, sell], sell.id, {
        ...sell,
        quantity: "11",
      }),
    ).toEqual({ ticker: "PETR4", available: "10.00000000" });
  });

  it("accepts an edit that keeps every sale covered", () => {
    expect(
      oversellAfterReplacement([buy, sell], buy.id, {
        ...buy,
        quantity: "8",
        price: "12",
      }),
    ).toBeNull();
  });
});

describe("trade-date FX", () => {
  const usdBuy = (partial: Partial<ConsolidationInput> = {}) =>
    tx({
      ticker: "COST",
      assetClass: "stock_us",
      currency: "USD",
      side: "buy",
      quantity: "2",
      price: "100",
      ...partial,
    });

  it("keeps a USD asset's BRL cost at each purchase's own rate", () => {
    const native = consolidatePositions([
      usdBuy({ tradedAt: "2025-01-10", usdBrlRate: "5" }),
      usdBuy({ tradedAt: "2025-06-10", usdBrlRate: "6", fees: "2" }),
    ]);
    const [position] = convertPositions(native, "BRL", "5.5");

    // 200 × 5 + 202 × 6, independent of today's 5.5.
    expect(position).toMatchObject({
      investedCost: "402.00",
      convertedInvestedCost: "2212.00",
      convertedAveragePrice: "553.00",
      tradesMissingFx: 0,
    });
  });

  it("splits the BRL open result into asset move and FX move", () => {
    const native = consolidatePositions([
      usdBuy({ quantity: "10", price: "100", usdBrlRate: "5" }),
    ]);
    const [valued] = valuePositions(
      convertPositions(native, "BRL", "5.5"),
      new Map([["COST", { ticker: "COST", price: "110", asOf: "2026-09-25" }]]),
      "BRL",
      "5.5",
    );

    // Value 1100 × 5.5 = 6050 against cost 1000 × 5 = 5000.
    expect(valued).toMatchObject({
      convertedMarketValue: "6050.00",
      convertedInvestedCost: "5000.00",
      convertedUnrealizedPnl: "1050.00",
      // Cost 1000 × (5.5 − 5) of the result is the dollar's move.
      convertedFxPnl: "500.00",
      unrealizedPnlPercent: "0.100000",
      convertedUnrealizedPnlPercent: "0.210000",
    });
  });

  it("releases trade-date cost on a sale and realizes at the sale's rate", () => {
    const native = consolidatePositions([
      usdBuy({ quantity: "10", price: "100", usdBrlRate: "5" }),
      usdBuy({
        side: "sell",
        quantity: "4",
        price: "120",
        tradedAt: "2026-02-01",
        usdBrlRate: "6",
      }),
    ]);
    const [position] = convertPositions(native, "BRL", "5.5");

    // Released 4 of 10 → 2000 BRL of 5000; proceeds 480 × 6 = 2880.
    expect(position).toMatchObject({
      realizedPnl: "80.00",
      convertedInvestedCost: "3000.00",
      convertedRealizedPnl: "880.00",
    });
  });

  it("falls back to the consolidation rate only for unrated trades", () => {
    const native = consolidatePositions([
      usdBuy({ usdBrlRate: "5" }),
      usdBuy({ tradedAt: "2026-02-01" }),
    ]);
    const [position] = convertPositions(native, "BRL", "5.5");

    // 200 × 5 + 200 × 5.5 at the fallback.
    expect(position).toMatchObject({
      convertedInvestedCost: "2100.00",
      tradesMissingFx: 1,
    });
  });

  it("converts a BRL asset into USD at the purchase rate", () => {
    const native = consolidatePositions([
      tx({ side: "buy", quantity: "100", price: "10", usdBrlRate: "5" }),
    ]);
    const [inUsd] = convertPositions(native, "USD", "4");
    const [inBrl] = convertPositions(native, "BRL", null);

    expect(inUsd).toMatchObject({
      convertedInvestedCost: "200.00",
      tradesMissingFx: 0,
    });
    // The native display never needs, or reports, a trade rate.
    expect(inBrl).toMatchObject({
      convertedInvestedCost: "1000.00",
      tradesMissingFx: 0,
    });
  });

  it("clears the trade-date cost when the position closes", () => {
    const native = consolidatePositions([
      usdBuy({ quantity: "2", usdBrlRate: "5" }),
      usdBuy({ side: "sell", quantity: "2", price: "150", usdBrlRate: "6" }),
    ]);
    const [position] = convertPositions(native, "BRL", "5.5");

    // Cost 1000 released; proceeds 300 × 6 = 1800.
    expect(position).toMatchObject({
      convertedInvestedCost: "0.00",
      convertedRealizedPnl: "800.00",
    });
  });
});

describe("splits", () => {
  const split = (
    effectiveAt: string,
    fromQuantity: string,
    toQuantity: string,
  ): SplitEvent => ({ ticker: "PETR4", effectiveAt, fromQuantity, toQuantity });

  it("counts units held the day before a date, in that date's units", () => {
    const ledger = [
      tx({ side: "buy", quantity: "100", tradedAt: "2026-01-05" }),
      tx({ side: "sell", quantity: "30", tradedAt: "2026-02-05" }),
      tx({ side: "buy", quantity: "10", tradedAt: "2026-04-05" }),
      tx({ side: "buy", quantity: "999", tradedAt: "2026-05-05" }),
    ];
    const splits = [split("2026-03-01", "1", "2")];

    // (100 - 30) × 2 + 10, before the bonus date; same-day trades excluded.
    expect(unitsHeldBefore(ledger, splits, "PETR4", "2026-05-05")).toBe(
      15_000_000_000n,
    );
    expect(unitsHeldBefore(ledger, splits, "PETR4", "2026-01-05")).toBe(0n);
    expect(unitsHeldBefore(ledger, splits, "VALE3", "2026-12-31")).toBe(0n);
  });

  it("scales units for a bonus like a split and leaves cash cost alone", () => {
    const [position] = consolidatePositions(
      adjustForSplits(
        [tx({ side: "buy", quantity: "100", price: "40" })],
        [
          {
            ...split("2026-03-01", "100", "110"),
            kind: "bonus",
            unitCost: "18",
          },
        ],
      ),
    );

    expect(position).toMatchObject({
      quantity: "110.00000000",
      investedCost: "4000.00",
    });
  });

  it("restates earlier units without changing the cost basis", () => {
    const ledger = adjustForSplits(
      [tx({ side: "buy", quantity: "100", price: "40", fees: "2" })],
      [split("2026-03-01", "1", "2")],
    );
    const [position] = consolidatePositions(ledger);

    expect(position).toMatchObject({
      quantity: "200.00000000",
      investedCost: "4002.00",
      averagePrice: "20.01",
    });
    // The cash of the trade is what was actually paid.
    expect(tradeCashTotal(ledger[0] as ConsolidationInput)).toBe("4002.00");
  });

  it("covers a sale typed in the new units after the split", () => {
    const ledger = [
      tx({ side: "buy", quantity: "100", price: "40" }),
      tx({
        side: "sell",
        quantity: "150",
        price: "22",
        tradedAt: "2026-04-01",
      }),
    ];

    expect(availableBeforeOversell(ledger, "PETR4")).toBe("100.00000000");
    expect(
      availableBeforeOversell(
        adjustForSplits(ledger, [split("2026-03-01", "1", "2")]),
        "PETR4",
      ),
    ).toBeNull();

    const [position] = consolidatePositions(
      adjustForSplits(ledger, [split("2026-03-01", "1", "2")]),
    );

    // 150 of 200 units release 3/4 of the 4000 cost; proceeds 3300.
    expect(position).toMatchObject({
      quantity: "50.00000000",
      investedCost: "1000.00",
      realizedPnl: "300.00",
    });
  });

  it("compounds splits and leaves trades on or after the date alone", () => {
    const ledger = adjustForSplits(
      [
        tx({ side: "buy", quantity: "100", tradedAt: "2025-01-10" }),
        tx({ side: "buy", quantity: "10", tradedAt: "2026-03-01" }),
      ],
      [split("2025-06-01", "1", "3"), split("2026-01-02", "10", "1")],
    );

    expect(ledger.map((entry) => effectiveQuantity(entry).toString())).toEqual([
      // 100 × 3 / 10.
      effectiveQuantity({ quantity: "30" }).toString(),
      effectiveQuantity({ quantity: "10" }).toString(),
    ]);
    expect(ledger[1]?.unitScale).toBeUndefined();
  });

  it("offers only unrecorded splits after the first trade", () => {
    const published = [
      { effectiveAt: "2024-05-01", fromQuantity: "1", toQuantity: "2" },
      { effectiveAt: "2025-05-01", fromQuantity: "1", toQuantity: "4" },
      { effectiveAt: "2026-05-01", fromQuantity: "10", toQuantity: "1" },
    ];

    expect(
      pendingSplitSuggestions(
        published,
        [{ effectiveAt: "2025-05-01" }],
        "2025-01-10",
      ),
    ).toEqual([published[2]]);
    expect(pendingSplitSuggestions(published, [], null)).toEqual([]);
  });
});
