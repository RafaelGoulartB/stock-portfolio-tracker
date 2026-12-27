import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { sql as client, db } from "../../db";
import { transactions, users } from "../../db/schema";
import { apiToday, performanceSnapshots } from "../../domain/performance";
import { clearSgsCache } from "../../lib/benchmarks";
import { clearFxCache } from "../../lib/fx";
import { clearQuoteCache } from "../../lib/quotes";
import type { Context } from "../context";
import { performanceRouter } from "./performance";

/**
 * Opt-in Postgres integration tests (`RUN_DB_INTEGRATION_TESTS=true`). Each
 * test provisions its own users and deletes only them; the cascade removes
 * their rows. Every provider is a local stub.
 */
const runIntegration = process.env.RUN_DB_INTEGRATION_TESTS === "true";
const describeIntegration = runIntegration ? describe : describe.skip;

function callerFor(userId: string) {
  const ctx = {
    user: { id: userId, email: `${userId}@integration.test` },
  } as unknown as Context;

  return performanceRouter.createCaller(ctx);
}

/** Every day of the last year up to today, UTC. */
const DAYS = Array.from({ length: 400 }, (_, index) =>
  new Date(Date.now() - (399 - index) * 86_400_000).toISOString().slice(0, 10),
);
const thisMonth = () => `${apiToday().slice(0, 7)}-01`;
/** Hosts and symbols that answer 503 in the current test. */
let down: string[] = [];

function chart(close: number, dividend?: { day: string; amount: number }) {
  const seconds = (day: string) => Date.parse(`${day}T15:00:00Z`) / 1_000;

  return {
    chart: {
      result: [
        {
          meta: { currency: "BRL" },
          timestamp: DAYS.map(seconds),
          indicators: { quote: [{ close: DAYS.map(() => close) }] },
          events: dividend
            ? {
                dividends: {
                  one: { date: seconds(dividend.day), amount: dividend.amount },
                },
              }
            : undefined,
        },
      ],
    },
  };
}

function answer(url: string): unknown {
  const br = (day: string) => day.split("-").reverse().join("/");

  if (url.includes("bcdata.sgs.12/")) {
    return DAYS.map((day) => ({ data: br(day), valor: "0.050000" }));
  }

  if (url.includes("bcdata.sgs.433/")) {
    // The running month is never published yet.
    return DAYS.filter((day) => day.endsWith("-01") && day < thisMonth()).map(
      (day) => ({ data: br(day), valor: "0.50" }),
    );
  }

  if (url.includes("frankfurter")) {
    return { rates: Object.fromEntries(DAYS.map((day) => [day, { BRL: 5 }])) };
  }

  if (url.includes("ACME3.SA")) {
    return chart(10, { day: DAYS[380] as string, amount: 1 });
  }

  return chart(100);
}

async function withUsers(
  count: number,
  body: (userIds: string[]) => Promise<void>,
): Promise<void> {
  const ids: string[] = [];

  try {
    for (let index = 0; index < count; index += 1) {
      const [created] = await db
        .insert(users)
        .values({
          email: `integration-${randomUUID()}@integration.test`,
          passwordHash: "integration-test-not-a-real-hash",
        })
        .returning({ id: users.id });
      if (!created) throw new Error("failed to provision a test user");
      ids.push(created.id);
    }

    await body(ids);
  } finally {
    for (const id of ids) await db.delete(users).where(eq(users.id, id));
  }
}

async function buy(userId: string) {
  await db.insert(transactions).values({
    userId,
    ticker: "ACME3",
    assetClass: "stock_br",
    currency: "BRL",
    side: "buy",
    quantity: "100",
    price: "10",
    fees: "0",
    tradedAt: DAYS[10] as string,
  });
}

describeIntegration("performance.benchmarks", () => {
  beforeEach(() => {
    down = [];
    clearSgsCache();
    clearFxCache();
    clearQuoteCache();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (request: string | URL) => {
        const url = decodeURIComponent(String(request));

        return down.some((entry) => url.includes(entry))
          ? new Response("down", { status: 503 })
          : new Response(JSON.stringify(answer(url)), { status: 200 });
      }),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await client.end();
  });

  it("measures history and benchmarks from exactly the same selected close", async () => {
    await withUsers(2, async ([owner, other]) => {
      const caller = callerFor(owner as string);
      await buy(owner as string);
      const close = performanceSnapshots(2)[0];
      const input = { months: 6, afterMonth: close.key };
      const history = await caller.history(input);
      const compared = await caller.benchmarks(input);
      expect(history.measurement.baselineAsOf).toBe(close.asOf);
      expect(history.months).toHaveLength(2);
      expect(compared.baselineAsOf).toBe(close.asOf);
      expect(compared.price.months.map((row) => row.key)).toEqual(
        history.months.map((row) => row.key),
      );
      expect(compared.price.return).toBe(history.summary.cumulativeReturn);
      expect(history.quotes.manual).toEqual([]);
      expect(history.summary.openingValue).toBe("1000.00");
      expect(history.quotes).toMatchObject(compared.quotes);
      await expect(callerFor(other as string).history(input)).rejects.toThrow(
        "INVALID_OPENING_MONTH",
      );
      await expect(
        caller.benchmarks({ ...input, afterMonth: apiToday().slice(0, 7) }),
      ).rejects.toThrow("INVALID_OPENING_MONTH");
    });
  });

  it("distinguishes flat manual history, a cost fallback and an older month-end close", async () => {
    await withUsers(1, async ([owner]) => {
      const caller = callerFor(owner as string);
      await buy(owner as string);
      const manual = await caller.history({
        months: 6,
        quoteSource: "manual",
        manualPrices: { ACME3: "12" },
      });
      expect(manual.quotes).toMatchObject({
        manual: ["ACME3"],
        missing: [],
        carried: [],
      });
      const comparison = await caller.benchmarks({
        months: 6,
        quoteSource: "manual",
        manualPrices: { ACME3: "12" },
      });
      expect(comparison.quotes.manual).toEqual(["ACME3"]);
      const missing = await caller.history({
        months: 6,
        quoteSource: "manual",
      });
      expect(missing.quotes).toMatchObject({
        manual: [],
        missing: ["ACME3"],
        carried: [],
      });
      // The dividend query may have populated the same Yahoo chart cache.
      clearQuoteCache();
      const stale = chart(10);
      stale.chart.result[0].timestamp = [
        Date.parse(`${performanceSnapshots(6)[0].asOf}T15:00:00Z`) / 1000,
      ];
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json(stale)),
      );
      const history = await caller.history({
        months: 6,
        fxSource: "manual",
        manualRate: "5",
      });
      expect(history.quotes).toMatchObject({
        manual: [],
        missing: [],
        carried: ["ACME3"],
      });
    });
  });

  it("measures dividends apart from the price return, per account", async () => {
    await withUsers(2, async ([owner, other]) => {
      await buy(owner as string);
      const result = await callerFor(owner as string).benchmarks({ months: 6 });
      const history = await callerFor(owner as string).history({ months: 6 });

      expect(result.basis).toBe("total");
      expect(result.price.return).toBe("0.000000");
      expect(result.price.return).toBe(history.summary.cumulativeReturn);
      expect(Number(result.total?.return)).toBeGreaterThan(0.09);
      expect(result.dividends).toMatchObject({
        status: "ok",
        received: "100.00",
        maxUsWithholding: "0.00",
      });
      expect(result.benchmarks.map(({ id, status }) => [id, status])).toEqual([
        ["cdi", "ok"],
        ["ibovespa", "ok"],
        ["sp500", "ok"],
        ["ipca", "ok"],
      ]);
      // The running month's IPCA is not published.
      expect(result.benchmarks[3]).toMatchObject({ complete: false });

      const empty = await callerFor(other as string).benchmarks({ months: 6 });
      expect(empty.dividends.received).toBe("0.00");
      expect(empty.price.return).toBeNull();
      expect(empty.benchmarks.every((entry) => entry.status !== "ok")).toBe(
        true,
      );
    });
  });

  it("keeps the other benchmarks when one source or the FX is down", async () => {
    await withUsers(1, async ([owner]) => {
      await buy(owner as string);
      down = ["bcdata.sgs.12/", "frankfurter"];
      const { benchmarks } = await callerFor(owner as string).benchmarks({
        months: 6,
      });

      expect(benchmarks[0]).toEqual({
        id: "cdi",
        status: "unavailable",
        reason: "provider",
      });
      expect(benchmarks[1]?.status).toBe("ok");
      expect(benchmarks[2]).toMatchObject({ id: "sp500", reason: "fx" });
      expect(benchmarks[3]?.status).toBe("ok");
    });
  });

  it("falls back to the price return when no dividend can be read", async () => {
    await withUsers(1, async ([owner]) => {
      await buy(owner as string);
      down = ["ACME3.SA"];
      // The price comes from the stored fallback, the dividends from nowhere.
      const result = await callerFor(owner as string).benchmarks({
        months: 6,
        quoteSource: "manual",
        manualPrices: { ACME3: "10" },
      });

      expect(result.basis).toBe("price");
      expect(result.total).toBeNull();
      expect(result.dividends).toMatchObject({
        status: "unavailable",
        missing: ["ACME3"],
      });
      expect(result.benchmarks[0]?.status).toBe("ok");
    });
  });
});
