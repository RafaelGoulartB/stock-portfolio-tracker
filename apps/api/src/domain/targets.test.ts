import { describe, expect, it } from "vitest";
import { formatDecimal } from "../lib/decimal";
import {
  lossScenario,
  resizeTargets,
  scaleTargets,
  sumWeights,
  type TargetRow,
  targetClasses,
} from "./targets";

const targets = (...weights: string[]) =>
  weights.map((targetWeight, index) => ({ ticker: `T${index}`, targetWeight }));
const total = (list: { targetWeight: string }[]) =>
  formatDecimal(sumWeights(list.map((item) => item.targetWeight)), 8);

describe("scaleTargets", () => {
  it("keeps proportions when the plan grows", () => {
    expect(scaleTargets(targets("0.4", "0.2", "0.2"), "0.9")).toEqual([
      { ticker: "T0", targetWeight: "0.45000000" },
      { ticker: "T1", targetWeight: "0.22500000" },
      { ticker: "T2", targetWeight: "0.22500000" },
    ]);
  });

  it("adds up exactly even when thirds cannot", () => {
    const scaled = scaleTargets(targets("0.2", "0.2", "0.2"), "1");

    expect(total(scaled)).toBe("1.00000000");
    expect(scaled.map((item) => item.targetWeight)).toEqual([
      "0.33340000",
      "0.33330000",
      "0.33330000",
    ]);
  });

  it("stays exact for a realistic plan of 33 uneven targets", () => {
    const plan = targets(
      ...Array.from({ length: 33 }, (_, index) => `0.0${100 + index * 7}`),
    );

    for (const wanted of ["0.95", "0.9", "0.8333"]) {
      expect(total(scaleTargets(plan, wanted))).toBe(
        `${wanted.padEnd(10, "0")}`,
      );
    }
  });

  it("never revives a zero target", () => {
    expect(scaleTargets(targets("0", "0.3", "0.3"), "0.9999")[0]).toEqual({
      ticker: "T0",
      targetWeight: "0.00000000",
    });
  });

  it("leaves an empty plan alone", () => {
    expect(scaleTargets(targets("0", "0"), "0.9")).toEqual(targets("0", "0"));
  });
});

const book: TargetRow[] = [
  {
    ticker: "A",
    assetClass: "stock_br",
    targetWeight: "0.15",
    marketValue: "20000",
  },
  {
    ticker: "B",
    assetClass: "stock_br",
    targetWeight: "0.30",
    marketValue: "10000",
  },
  {
    ticker: "C",
    assetClass: "stock_br",
    targetWeight: "0",
    marketValue: "10000",
  },
  {
    ticker: "D",
    assetClass: "stock_us",
    targetWeight: "0.25",
    marketValue: "25000",
  },
  { ticker: "E", assetClass: "etf", targetWeight: null, marketValue: "0" },
  {
    ticker: "CASH",
    assetClass: "cash",
    targetWeight: "0.30",
    marketValue: "35000",
  },
];
const br = { kind: "class", assetClass: "stock_br" } as const;
const all = { kind: "non-cash" } as const;
describe("class targets", () => {
  it("distributes tiny weights and exact sub-basis-point totals without intermediate rounding", () => {
    expect(
      scaleTargets(targets("0.00000001", "0.00000001"), "0.0004").map(
        (t) => t.targetWeight,
      ),
    ).toEqual(["0.00020000", "0.00020000"]);
    expect(total(scaleTargets(targets("0.3", "0.2"), "0.12345678"))).toBe(
      "0.12345678",
    );
  });
  it("keeps excluded and unassigned holdings in current exposure only", () => {
    expect(targetClasses(book)).toMatchObject({
      cash: "0.30000000",
      total: "0.70000000",
      over: false,
      complete: true,
    });
    expect(
      targetClasses(book).groups.find((g) => g.assetClass === "stock_br"),
    ).toMatchObject({
      members: 2,
      current: "0.40000000",
      target: "0.45000000",
    });
    expect(resizeTargets(book, br, "0.25")).toEqual([
      { ticker: "A", targetWeight: "0.08330000" },
      { ticker: "B", targetWeight: "0.16670000" },
    ]);
    expect(
      resizeTargets(book, { kind: "class", assetClass: "etf" }, "0.10"),
    ).toEqual([]);
    expect(resizeTargets(book, br, "0.45")).toEqual([]);
  });
  it("changes cash only via the residual, preserving all relative weights", () => {
    expect(
      resizeTargets(book, { kind: "class", assetClass: "cash" }, "0.65"),
    ).toEqual([
      { ticker: "A", targetWeight: "0.07500000" },
      { ticker: "B", targetWeight: "0.15000000" },
      { ticker: "D", targetWeight: "0.12500000" },
    ]);
    expect(
      resizeTargets(book, all, "0").map((row) => row.targetWeight),
    ).toEqual(["0.00000000", "0.00000000", "0.00000000"]);
    expect(resizeTargets(book, br, "1.1")).toEqual([]);
  });
  it("never hides overcommitment behind an apparent negative cash weight", () => {
    const over = book.map((row) =>
      row.ticker === "A" ? { ...row, targetWeight: "0.8" } : row,
    );
    expect(targetClasses(over)).toMatchObject({
      cash: "0.00000000",
      total: "1.35000000",
      over: true,
    });
    expect(lossScenario(over, br, "0.5", null)).toBeNull();
  });
});
describe("hypothetical losses", () => {
  it("compares the same class in both portfolios using a fixed book", () => {
    expect(lossScenario(book, br, "0.5", "6000")).toEqual({
      current: { weight: "0.40000000", loss: "0.20000000", amount: "20000.00" },
      planned: { weight: "0.45000000", loss: "0.22500000", amount: "22500.00" },
      limit: { weight: "0.12000000", exceeds: true },
    });
  });
  it("keeps cash outside the shock and rounds a tolerated exposure down", () => {
    expect(lossScenario(book, all, "0.3", "10000")).toMatchObject({
      current: { loss: "0.19500000", amount: "19500.00" },
      planned: { loss: "0.21000000", amount: "21000.00" },
      limit: { weight: "0.33330000", exceeds: true },
    });
    expect(
      lossScenario(book, { kind: "asset", ticker: "D" }, "1", "25000")?.limit,
    ).toEqual({ weight: "0.25000000", exceeds: false });
    expect(lossScenario(book, all, "1", "0")?.limit?.weight).toBe("0.00000000");
    expect(lossScenario(book, all, "0.01", "20000")?.limit?.weight).toBe(
      "1.00000000",
    );
    expect(lossScenario(book, all, "0", null)).toBeNull();
  });
  it("withholds current percentages, currency losses and limits for empty or partial books", () => {
    for (const rows of [
      book.map((row) => ({ ...row, marketValue: "0" })),
      book.map((row) =>
        row.ticker === "A" ? { ...row, marketValue: null } : row,
      ),
    ]) {
      expect(targetClasses(rows).groups.every((g) => g.current === null)).toBe(
        true,
      );
      expect(lossScenario(rows, br, "0.5", "5000")).toMatchObject({
        current: null,
        planned: { loss: "0.22500000", amount: null },
        limit: null,
      });
    }
  });
  it("checks the exact budget even if the displayed losses round to the same cent", () => {
    const rows = book.map((row) =>
      row.ticker === "A" ? { ...row, marketValue: "20000.01" } : row,
    );
    expect(lossScenario(rows, br, "0.5", "22500")).toMatchObject({
      planned: { amount: "22500.00" },
      limit: { exceeds: true },
    });
  });
});

describe("concentration in stocks and BDRs", () => {
  it("keeps the entire book in the denominator and ranks current holdings and targets separately", () => {
    const list = [
      ...book,
      {
        ticker: "BDR",
        assetClass: "bdr" as const,
        marketValue: "30000",
        targetWeight: "0.20",
      },
      {
        ticker: "ETF",
        assetClass: "etf" as const,
        marketValue: "70000",
        targetWeight: "0.05",
      },
    ];
    const result = targetClasses(list).stocks;
    expect(result.today).toEqual({
      tickers: ["BDR", "D", "A"],
      largest: "0.15000000",
      combined: "0.37500000",
    });
    expect(result.target).toEqual({
      tickers: ["B", "D", "BDR"],
      largest: "0.30000000",
      combined: "0.75000000",
    });
    expect(targetClasses(list.slice().reverse()).stocks).toEqual(result);
  });
  it("includes holdings without an assigned target and breaks ties by ticker", () => {
    const priced = book.map((row) =>
      row.ticker === "B" ? { ...row, targetWeight: null } : row,
    );
    expect(targetClasses(priced).stocks.today?.tickers).toEqual([
      "D",
      "A",
      "B",
    ]);
    expect(targetClasses(priced).stocks.target?.tickers).toEqual(["D", "A"]);
    const unpriced = priced.map((row) =>
      row.ticker === "C" ? { ...row, marketValue: null } : row,
    );
    expect(targetClasses(unpriced).stocks.today).toBeNull();
    expect(targetClasses(unpriced).stocks.target?.combined).toBe("0.40000000");
  });
  it("distinguishes no holding in the selected classes from an unknown total or an invalid draft", () => {
    const fund = [
      {
        ticker: "ETF",
        assetClass: "etf" as const,
        targetWeight: "0.9",
        marketValue: "500",
      },
    ];
    expect(targetClasses(fund).stocks.today).toEqual({
      tickers: [],
      largest: "0.00000000",
      combined: "0.00000000",
    });
    expect(targetClasses([...book, ...fund]).stocks.target).toBeNull();
    expect(targetClasses([]).stocks.today).toBeNull();
  });
});
