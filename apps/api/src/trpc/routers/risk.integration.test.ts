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
import { clearFxCache } from "../../lib/fx";
import { clearQuoteCache } from "../../lib/quotes";
import type { Context } from "../context";
import { riskRouter } from "./risk";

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

  return riskRouter.createCaller(ctx);
}

/** Every day of the last three years up to today, UTC. */
const DAYS = Array.from({ length: 1_100 }, (_, index) =>
  new Date(Date.now() - (1_099 - index) * 86_400_000)
    .toISOString()
    .slice(0, 10),
);
/** Symbols and hosts that answer 503 in the current test. */
let down: string[] = [];

/** A deterministic wave, so every symbol moves on its own rhythm. */
function chart(period: number, currency: "BRL" | "USD", days = DAYS) {
  return {
    chart: {
      result: [
        {
          meta: { currency },
          timestamp: days.map((day) => Date.parse(`${day}T15:00:00Z`) / 1_000),
          indicators: {
            quote: [
              { close: days.map((_, i) => 100 + 10 * Math.sin(i / period)) },
            ],
          },
        },
      ],
    },
  };
}

function answer(url: string): unknown {
  if (url.includes("/latest")) {
    return { date: DAYS.at(-1), rates: { BRL: 5 } };
  }

  if (url.includes("frankfurter")) {
    return {
      rates: Object.fromEntries(
        DAYS.map((day, i) => [
          day,
          { BRL: Number((5 + Math.sin(i / 23) / 5).toFixed(4)) },
        ]),
      ),
    };
  }

  if (url.includes("NEWCO3.SA")) return chart(13, "BRL", DAYS.slice(-60));
  if (url.includes("^BVSP")) return chart(11, "BRL");
  if (url.includes("^SP500TR")) return chart(17, "USD");

  // BAD3.SA deliberately returns a quote in the wrong currency.
  return url.includes("ACME3.SA") ? chart(9, "BRL") : chart(31, "USD");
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

async function buy(userId: string, ticker: string, currency: "BRL" | "USD") {
  await db.insert(transactions).values({
    userId,
    ticker,
    assetClass: currency === "BRL" ? "stock_br" : "stock_us",
    currency,
    side: "buy",
    quantity: "100",
    price: "100",
    fees: "0",
    tradedAt: DAYS[1_000] as string,
  });
}

describeIntegration("risk.overview", () => {
  beforeEach(() => {
    down = [];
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

  it("measures today's mix of one account and names what it left out", async () => {
    await withUsers(2, async ([owner, other]) => {
      await buy(owner as string, "ACME3", "BRL");
      await buy(owner as string, "USCO", "USD");
      await buy(owner as string, "NEWCO3", "BRL");
      const result = await callerFor(owner as string).overview({});

      expect(result.status).toBe("ok");
      expect(result.excluded).toMatchObject([
        { ticker: "NEWCO3", reason: "short_history", since: DAYS.at(-60) },
      ]);
      expect(result.measurement?.weeks).toBe(104);
      expect(result.measurement?.assets.map(({ ticker }) => ticker)).toEqual(
        expect.arrayContaining(["ACME3", "USCO"]),
      );
      expect(
        result.measurement?.stress.shocks.every(({ result }) => result),
      ).toBe(true);

      expect(await callerFor(other as string).overview({})).toMatchObject({
        status: "empty",
        measurement: null,
      });
    });
  });

  it("excludes an incorrectly denominated quote without hiding the rest of the account", async () => {
    await withUsers(1, async ([owner]) => {
      await buy(owner as string, "BAD3", "BRL");
      await buy(owner as string, "ACME3", "BRL");
      const result = await callerFor(owner as string).overview({});
      expect(result.status).toBe("ok");
      expect(result.measurement?.coverage).toBeNull();
      expect(result.excluded).toMatchObject([
        { ticker: "BAD3", reason: "no_price", weight: null },
      ]);
      expect(result.measurement?.assets.map((asset) => asset.ticker)).toEqual([
        "ACME3",
      ]);
    });
  });

  it("survives the failure of an index", async () => {
    await withUsers(1, async ([owner]) => {
      await buy(owner as string, "ACME3", "BRL");
      down = ["^BVSP"];
      const { status, measurement } = await callerFor(owner as string).overview(
        {},
      );

      expect(status).toBe("ok");
      expect(measurement?.ibovespa).toBeNull();
      expect(
        measurement?.stress.shocks.map(({ id, result }) => [id, !!result]),
      ).toEqual([
        ["ibovespa", false],
        ["sp500", true],
        ["bothMarkets", false],
        ["usdBrl", true],
      ]);
    });
  });

  it("does not measure typed prices, which have no past", async () => {
    await withUsers(1, async ([owner]) => {
      await buy(owner as string, "ACME3", "BRL");

      expect(
        await callerFor(owner as string).overview({
          quoteSource: "manual",
          manualPrices: { ACME3: "10" },
        }),
      ).toMatchObject({ status: "manual_quotes", measurement: null });
    });
  });
});
