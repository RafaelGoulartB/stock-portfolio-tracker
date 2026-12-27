import { randomUUID } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sql as client, db } from "../../db";
import {
  allocationAssets,
  assetCategories,
  categories,
  transactions,
  users,
} from "../../db/schema";
import type { Context } from "../context";
import { allocationRouter } from "./allocation";
import { goalsRouter } from "./goals";

/**
 * Opt-in Postgres integration coverage for the allocation metadata write.
 * The category assignment must be account-scoped and saved with the asset;
 * clearing it must remove the assignment without removing the asset.
 */
const runIntegration = process.env.RUN_DB_INTEGRATION_TESTS === "true";
const describeIntegration = runIntegration ? describe : describe.skip;

function callerFor(userId: string) {
  const ctx = {
    user: { id: userId, email: `${userId}@integration.test` },
  } as unknown as Context;

  return allocationRouter.createCaller(ctx);
}

async function withUser(
  body: (userId: string) => Promise<void>,
): Promise<void> {
  const [created] = await db
    .insert(users)
    .values({
      email: `integration-${randomUUID()}@integration.test`,
      passwordHash: "integration-test-not-a-real-hash",
    })
    .returning({ id: users.id });

  if (!created) {
    throw new Error("failed to provision integration test user");
  }

  try {
    await body(created.id);
  } finally {
    await db.delete(users).where(eq(users.id, created.id));
  }
}

describeIntegration("allocation router (Postgres integration)", () => {
  beforeAll(async () => {
    await db.execute(sql`SELECT 1 FROM allocation_assets LIMIT 1`);
  });

  afterAll(async () => {
    await client.end({ timeout: 5 });
  });

  it("assigns and clears a watch asset category within the account", async () => {
    await withUser(async (userId) => {
      const caller = callerFor(userId);
      const [category] = await db
        .insert(categories)
        .values({
          userId,
          name: `Integration ${randomUUID()}`,
        })
        .returning({ id: categories.id });

      if (!category) {
        throw new Error("failed to provision integration category");
      }

      const ticker = `INTG${randomUUID().slice(0, 8).toUpperCase()}`;
      const created = await caller.upsertAsset({
        ticker,
        assetClass: "stock_us",
        currency: "USD",
        categoryId: category.id,
      });

      expect(created?.ticker).toBe(ticker);

      const assigned = await db
        .select({ categoryId: assetCategories.categoryId })
        .from(assetCategories)
        .where(
          and(
            eq(assetCategories.userId, userId),
            eq(assetCategories.ticker, ticker),
          ),
        );
      expect(assigned).toEqual([{ categoryId: category.id }]);

      await caller.upsertAsset({ ticker, categoryId: null });

      const cleared = await db
        .select({ ticker: assetCategories.ticker })
        .from(assetCategories)
        .where(
          and(
            eq(assetCategories.userId, userId),
            eq(assetCategories.ticker, ticker),
          ),
        );
      expect(cleared).toEqual([]);
    });
  });

  it("rejects a category owned by another account", async () => {
    await withUser(async (userId) => {
      const [owner] = await db
        .insert(users)
        .values({
          email: `integration-${randomUUID()}@integration.test`,
          passwordHash: "integration-test-not-a-real-hash",
        })
        .returning({ id: users.id });

      if (!owner) {
        throw new Error("failed to provision category owner");
      }

      try {
        const [category] = await db
          .insert(categories)
          .values({
            userId: owner.id,
            name: `Integration ${randomUUID()}`,
          })
          .returning({ id: categories.id });

        if (!category) {
          throw new Error("failed to provision foreign category");
        }

        const caller = callerFor(userId);
        await expect(
          caller.upsertAsset({
            ticker: `INTG${randomUUID().slice(0, 8).toUpperCase()}`,
            categoryId: category.id,
          }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
      } finally {
        await db.delete(users).where(eq(users.id, owner.id));
      }
    });
  });

  it("replaces several targets at once and checks the final total", async () => {
    await withUser(async (userId) => {
      const caller = callerFor(userId);
      const weights = async () =>
        Object.fromEntries(
          (
            await db
              .select({
                ticker: allocationAssets.ticker,
                targetWeight: allocationAssets.targetWeight,
              })
              .from(allocationAssets)
              .where(eq(allocationAssets.userId, userId))
          ).map((row) => [row.ticker, row.targetWeight]),
        );

      await caller.upsertAsset({ ticker: "AAA3", targetWeight: "0.7" });
      await caller.upsertAsset({ ticker: "BBB3", targetWeight: "0.3" });
      await caller.upsertAsset({ ticker: "IDEA3" });

      // 100% before and after: one cell at a time would need a detour.
      await caller.setTargets({
        targets: [
          { ticker: "BBB3", targetWeight: "0.6" },
          { ticker: "AAA3", targetWeight: "0.4" },
        ],
      });
      expect(await weights()).toEqual({
        AAA3: "0.40000000",
        BBB3: "0.60000000",
        IDEA3: null,
      });

      // The untouched BBB3 still counts toward the limit.
      await expect(
        caller.setTargets({
          targets: [
            { ticker: "AAA3", targetWeight: "0.1" },
            { ticker: "IDEA3", targetWeight: "0.31" },
          ],
        }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      expect((await weights()).AAA3).toBe("0.40000000");

      await expect(
        caller.setTargets({
          targets: [{ ticker: "NOPE3", targetWeight: "0" }],
        }),
      ).rejects.toMatchObject({ code: "NOT_FOUND" });
    });
  });

  it("refuses a stale class or cash preview even when a different asset changed", async () => {
    await withUser(async (userId) => {
      const caller = callerFor(userId);
      const expected = [{ ticker: "AAA3", targetWeight: "0.2" }];
      await caller.upsertAsset({ ticker: "AAA3", targetWeight: "0.2" });
      await caller.upsertAsset({ ticker: "BBB3" });
      const targets = [{ ticker: "AAA3", targetWeight: "0.3" }];
      await caller.upsertAsset({ ticker: "BBB3", targetWeight: "0.1" });
      await expect(
        caller.setTargets({ expected, targets }),
      ).rejects.toMatchObject({ code: "CONFLICT", message: "STALE_TARGETS" });
      const fresh = [
        ...expected,
        { ticker: "BBB3", targetWeight: "0.10000000" },
      ];
      await expect(
        caller.setTargets({ expected: fresh, targets }),
      ).resolves.toEqual({ updated: 1 });
      await expect(
        caller.setTargets({ expected: fresh, targets }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
    });
  });

  it("gives a held asset without metadata its row and its target", async () => {
    await withUser(async (userId) => {
      await db.insert(transactions).values({
        userId,
        ticker: "HELD3",
        assetClass: "stock_br",
        currency: "BRL",
        side: "buy",
        quantity: "10",
        price: "5",
        fees: "0",
        tradedAt: "2026-01-05",
      });
      await callerFor(userId).setTargets({
        targets: [{ ticker: "HELD3", targetWeight: "0.05" }],
      });

      expect(
        await db
          .select({
            assetClass: allocationAssets.assetClass,
            currency: allocationAssets.currency,
            targetWeight: allocationAssets.targetWeight,
          })
          .from(allocationAssets)
          .where(eq(allocationAssets.userId, userId)),
      ).toEqual([
        { assetClass: "stock_br", currency: "BRL", targetWeight: "0.05000000" },
      ]);
    });
  });

  it("never touches another account's targets", async () => {
    await withUser(async (owner) => {
      await callerFor(owner).upsertAsset({
        ticker: "AAA3",
        targetWeight: "0.5",
      });
      await withUser(async (stranger) => {
        await expect(
          callerFor(stranger).setTargets({
            targets: [{ ticker: "AAA3", targetWeight: "0" }],
          }),
        ).rejects.toMatchObject({ code: "NOT_FOUND" });
      });

      const [row] = await db
        .select({ targetWeight: allocationAssets.targetWeight })
        .from(allocationAssets)
        .where(eq(allocationAssets.userId, owner));
      expect(row?.targetWeight).toBe("0.50000000");
    });
  });

  it("adds to the cash balance that is there, in reais", async () => {
    await withUser(async (userId) => {
      const caller = callerFor(userId);

      await caller.addCash({
        id: randomUUID(),
        amount: "1000",
        displayCurrency: "BRL",
      });
      const addition = {
        id: randomUUID(),
        amount: "20",
        displayCurrency: "USD" as const,
        usdBrlRate: "5",
      };
      // Two tabs, or a retry after a lost answer: the money comes in once.
      const results = await Promise.all([
        caller.addCash(addition),
        caller.addCash(addition),
      ]);

      expect(results.map((result) => result.amount)).toEqual([
        "1100.00000000",
        "1100.00000000",
      ]);
      expect(
        (await caller.addCash({ ...addition, usdBrlRate: "5.0000" })).amount,
      ).toBe("1100.00000000");
      await expect(
        caller.addCash({ ...addition, amount: "25", usdBrlRate: "4" }),
      ).rejects.toThrow("CASH_CONFLICT");
      await expect(
        caller.addCash({
          id: addition.id,
          displayCurrency: "BRL",
          amount: "100",
        }),
      ).rejects.toThrow("CASH_CONFLICT");
      await expect(
        caller.addCash({
          id: randomUUID(),
          amount: "20",
          displayCurrency: "USD",
        }),
      ).rejects.toThrow("USD/BRL rate");
    });
  });

  it("counts only new cash and rejects stale withdrawals, changed retries and cross-account reversals", async () => {
    await withUser(async (userId) => {
      const caller = callerFor(userId);
      const goals = goalsRouter.createCaller({
        user: { id: userId },
      } as Context);
      const progress = async () =>
        (
          await goals.overview({
            displayCurrency: "BRL",
            quoteSource: "manual",
          })
        ).contributions.currentMonth;
      await caller.setCashBalance({
        marketValue: "1000",
        displayCurrency: "BRL",
      });
      expect(await progress()).toBe("0.00");
      const input = {
        id: randomUUID(),
        amount: "50",
        displayCurrency: "BRL" as const,
      };
      await caller.addCash(input);
      await caller.addCash({ ...input, id: randomUUID(), amount: "10" });
      expect((await caller.addCash(input)).amount).toBe("1060.00000000");
      await expect(
        caller.addCash({ ...input, usdBrlRate: "5" }),
      ).rejects.toThrow("CASH_CONFLICT");
      await expect(caller.addCash({ ...input, amount: "55" })).rejects.toThrow(
        "CASH_CONFLICT",
      );
      await expect(
        caller.addCash({ ...input, id: randomUUID(), appliedOn: "2999-01-01" }),
      ).rejects.toThrow("CASH_INVALID");
      await withUser(async (stranger) => {
        const other = callerFor(stranger);
        expect((await other.cashHistory({ page: 0 })).items).toEqual([]);
        await expect(other.reverseCash({ id: input.id })).rejects.toMatchObject(
          { code: "NOT_FOUND" },
        );
        expect((await other.addCash(input)).amount).toBe("50.00000000");
      });
      expect(await progress()).toBe("60.00");
      const use = {
        ...input,
        id: randomUUID(),
        expectedBalanceBrl: "1060",
        amount: "8",
        displayCurrency: "USD" as const,
        usdBrlRate: "5",
      };
      await expect(
        caller.reuseCash({ ...use, expectedBalanceBrl: "1000" }),
      ).rejects.toThrow("CASH_STALE");
      await expect(caller.reuseCash({ ...use, amount: "300" })).rejects.toThrow(
        "CASH_INSUFFICIENT",
      );
      const concurrent = await Promise.all([
        caller.reuseCash(use),
        caller.reuseCash(use),
      ]);
      expect(concurrent.map((res) => res.amount)).toEqual([
        "1020.00000000",
        "1020.00000000",
      ]);
      await expect(
        caller.reuseCash({ ...use, id: randomUUID() }),
      ).rejects.toThrow("CASH_STALE");
      expect((await caller.cashHistory({ page: 0 })).items).toHaveLength(3);
      expect(await progress()).toBe("20.00");
      const reversals = await Promise.all([
        caller.reverseCash({ id: use.id }),
        caller.reverseCash({ id: use.id }),
      ]);
      expect(reversals.map((res) => res.amount)).toEqual([
        "1060.00000000",
        "1060.00000000",
      ]);
      await expect(caller.reuseCash(use)).rejects.toThrow("CASH_CONFLICT");
      expect(await progress()).toBe("60.00");
      await caller.setCashBalance({ displayCurrency: "BRL", marketValue: "1" });
      await expect(caller.reverseCash({ id: input.id })).rejects.toThrow(
        "CASH_INSUFFICIENT",
      );
      expect(await progress()).toBe("60.00");
    });
  });
  it("prices a first purchase abroad while everything held is in reais", async () => {
    await withUser(async (userId) => {
      const caller = callerFor(userId);
      await caller.upsertAsset({
        ticker: "INTGVOO",
        assetClass: "stock_us",
        currency: "USD",
        targetWeight: "1",
      });
      const input = {
        displayCurrency: "BRL",
        quoteSource: "manual",
        fxSource: "manual",
        manualPrices: { INTGVOO: "100" },
      } as const;

      const priced = await caller.list({ ...input, manualRate: "5" });
      expect(
        priced.rows.find((row) => row.ticker === "INTGVOO")?.executionPrice,
      ).toBe("513.08250000");

      // Without any rate the table still loads; only that price is missing.
      const unpriced = await caller.list(input);
      expect(
        unpriced.rows.find((row) => row.ticker === "INTGVOO")?.executionPrice,
      ).toBeNull();
    });
  });
});
