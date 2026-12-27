import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { sql as client, db } from "../../db";
import {
  cashBalances,
  cashMovements,
  transactions,
  users,
} from "../../db/schema";
import { apiToday } from "../../domain/performance";
import type { Context } from "../context";
import { goalsRouter } from "./goals";

/**
 * Opt-in Postgres integration tests (`RUN_DB_INTEGRATION_TESTS=true`). Each
 * test provisions its own users and deletes only them; the cascade removes
 * their rows.
 */
const runIntegration = process.env.RUN_DB_INTEGRATION_TESTS === "true";
const describeIntegration = runIntegration ? describe : describe.skip;

function callerFor(userId: string) {
  const ctx = {
    user: { id: userId, email: `${userId}@integration.test` },
  } as unknown as Context;

  return goalsRouter.createCaller(ctx);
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

const goal = {
  expectedUpdatedAt: null,
  currency: "BRL" as const,
  monthlyContribution: "2000",
  targetKind: "income" as const,
  targetAmount: "1000",
  withdrawalRate: "0.04",
  conservativeReturn: "0.02",
  baseReturn: "0.04",
  optimisticReturn: "0.06",
  targetMonth: null,
};

describeIntegration("goals router", () => {
  afterAll(async () => {
    await client.end();
  });

  it("creates, edits and removes only the current goal of the signed-in account", async () => {
    await withUsers(2, async ([owner, other]) => {
      const caller = callerFor(owner as string);

      expect(await caller.get()).toBeNull();

      const first = await caller.save(goal);
      const saved = await caller.save({
        ...goal,
        expectedUpdatedAt: first.updatedAt,
        monthlyContribution: "2500.5",
        targetMonth: "2045-12",
      });

      expect(saved).toMatchObject({
        monthlyContribution: "2500.5",
        targetAmount: "1000",
        withdrawalRate: "0.04",
        targetMonth: "2045-12",
      });
      expect(await callerFor(other as string).get()).toBeNull();

      await expect(
        callerFor(other as string).remove({
          expectedUpdatedAt: saved.updatedAt,
        }),
      ).rejects.toThrow("GOAL_CHANGED");
      expect(await caller.get()).not.toBeNull();

      await caller.remove({ expectedUpdatedAt: saved.updatedAt });
      expect(await caller.get()).toBeNull();
    });
  });

  it("keeps negative real returns and distinguishes reaching the goal from funding its date", async () => {
    await withUsers(1, async ([owner]) => {
      if (!owner) throw new Error("Expected an account");
      const caller = callerFor(owner);
      const today = apiToday();
      const targetMonth =
        String(Number(today.slice(0, 4)) + 1) + today.slice(4, 7);
      await db.insert(cashBalances).values({ userId: owner, amount: "100" });
      await caller.save({
        ...goal,
        targetKind: "value",
        targetAmount: "100",
        monthlyContribution: "0",
        targetMonth,
        conservativeReturn: "-1",
        baseReturn: "-0.12",
        optimisticReturn: "0",
      });
      const { goal: saved, projection } = await caller.overview({
        displayCurrency: "BRL",
      });
      if (!saved) throw new Error("Missing goal");
      expect(saved.baseReturn).toBe("-0.12");
      expect(projection?.scenarios).toMatchObject([
        {
          monthsToTarget: 0,
          onTrack: false,
          valueAtTargetMonth: "0.00",
          requiredMonthlyContribution: "100.00",
        },
        {
          monthsToTarget: 0,
          onTrack: false,
          valueAtTargetMonth: "88.00",
          requiredMonthlyContribution: "1.06",
        },
        {
          monthsToTarget: 0,
          onTrack: true,
          valueAtTargetMonth: "100.00",
          requiredMonthlyContribution: "0.00",
        },
      ]);
      await expect(
        caller.save({
          ...goal,
          expectedUpdatedAt: saved.updatedAt,
          conservativeReturn: "-1.00000001",
        }),
      ).rejects.toThrow();
    });
  });

  it("prevents an old tab from replacing or deleting a newer savings plan", async () => {
    await withUsers(1, async ([owner]) => {
      const caller = callerFor(owner as string);
      const first = await caller.save(goal);
      await expect(
        caller.save({ ...goal, monthlyContribution: "0" }),
      ).rejects.toThrow("GOAL_CHANGED");
      const edit = { ...goal, expectedUpdatedAt: first.updatedAt };
      const attempts = await Promise.allSettled(
        ["450", "900"].map((monthlyContribution) =>
          caller.save({ ...edit, monthlyContribution }),
        ),
      );
      expect(
        attempts.filter((attempt) => attempt.status === "fulfilled"),
      ).toHaveLength(1);
      const saved = await caller.get();
      if (!saved) throw new Error("Goal missing");
      expect(["450", "900"]).toContain(saved.monthlyContribution);
      expect(Date.parse(saved.updatedAt)).toBeGreaterThan(
        Date.parse(first.updatedAt),
      );
      await expect(caller.save(edit)).rejects.toThrow("GOAL_CHANGED");
      await expect(
        caller.remove({ expectedUpdatedAt: first.updatedAt }),
      ).rejects.toThrow("GOAL_CHANGED");
      expect(await caller.get()).toEqual(saved);
      await caller.remove({ expectedUpdatedAt: saved.updatedAt });
      await expect(
        caller.save({ ...edit, expectedUpdatedAt: saved.updatedAt }),
      ).rejects.toThrow("GOAL_CHANGED");
      expect(await caller.get()).toBeNull();
    });
  });

  it("only corrects the owner's savings, reports later activity and blocks stale edits", async () => {
    await withUsers(2, async ([owner, other]) => {
      if (!owner || !other) throw new Error("Expected two users");
      const caller = callerFor(owner);
      const outsider = callerFor(other);
      const today = apiToday();
      const month = today.slice(0, 7);
      const overview = () => caller.overview({ displayCurrency: "BRL" });
      await caller.save(goal);
      await db.insert(cashBalances).values({ userId: owner, amount: "50000" });
      await db.insert(cashMovements).values([
        {
          userId: owner,
          operationId: randomUUID(),
          amountBrl: "50000",
          appliedOn: today,
        },
        {
          userId: owner,
          operationId: randomUUID(),
          amountBrl: "500",
          appliedOn: today,
          reversedAt: new Date(),
        },
        {
          userId: other,
          operationId: randomUUID(),
          amountBrl: "900",
          appliedOn: today,
        },
      ]);
      const input = {
        month,
        currency: "BRL" as const,
        usdBrlRate: "5.5",
        expectedEstimate: "50000.00",
        actualNet: "0",
        expectedRevision: null,
        note: "Opening balance",
      };
      const attempts = await Promise.allSettled([
        caller.adjustContribution(input),
        caller.adjustContribution(input),
      ]);
      expect(attempts.filter((row) => row.status === "fulfilled")).toHaveLength(
        1,
      );
      const initial = await overview();
      const adjustment = initial.contributions.adjustments[0];
      if (!adjustment) throw new Error("Missing correction");
      expect(initial).toMatchObject({
        currentValue: "50000.00",
        remainingMonthlyContribution: "2000.00",
        contributions: { currentMonth: "0.00" },
      });
      expect(
        (await outsider.overview({ displayCurrency: "BRL" })).contributions
          .adjustments,
      ).toEqual([]);
      const undo = { month, revision: adjustment.revision };
      await expect(outsider.removeAdjustment(undo)).rejects.toMatchObject({
        code: "CONFLICT",
      });
      const update = {
        ...input,
        expectedRevision: adjustment.revision,
        actualNet: "27.10",
      };
      await expect(
        outsider.adjustContribution({ ...update, expectedEstimate: "900" }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      const changed = await caller.adjustContribution(update);
      await expect(caller.removeAdjustment(undo)).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await expect(caller.adjustContribution(update)).rejects.toMatchObject({
        code: "CONFLICT",
      });
      await db.insert(cashMovements).values({
        userId: owner,
        operationId: randomUUID(),
        amountBrl: "100",
        appliedOn: today,
      });
      await expect(
        caller.adjustContribution({
          ...update,
          expectedRevision: changed.revision,
        }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      expect(await overview()).toMatchObject({
        currentValue: "50000.00",
        remainingMonthlyContribution: "1872.90",
        contributions: { currentMonth: "127.10" },
      });
      await caller.removeAdjustment({ month, revision: changed.revision });
      expect((await overview()).contributions.currentMonth).toBe("50100.00");
    });
  });

  it("uses only the chosen month's transactions and rejects missing rates and invalid differences", async () => {
    await withUsers(1, async ([owner]) => {
      if (!owner) throw new Error("Expected user");
      const caller = callerFor(owner);
      const buy = {
        userId: owner,
        ticker: "DEMO",
        currency: "USD" as const,
        assetClass: "stock_us" as const,
        side: "buy" as const,
        quantity: "1",
        price: "5",
        fees: "1",
      };
      await db.insert(transactions).values([
        { ...buy, tradedAt: "2025-11-20" },
        { ...buy, tradedAt: "2025-12-31" },
      ]);
      const input = {
        month: "2025-12",
        currency: "BRL" as const,
        usdBrlRate: "5",
        actualNet: "20",
        expectedEstimate: "30",
        expectedRevision: null,
        note: null,
      };
      await expect(
        caller.adjustContribution({ ...input, usdBrlRate: null }),
      ).rejects.toMatchObject({ code: "CONFLICT" });
      for (const patch of [
        { month: "9999-12" },
        { actualNet: "0.001" },
        { actualNet: "30" },
        { note: "x".repeat(161) },
      ]) {
        await expect(
          caller.adjustContribution({ ...input, ...patch }),
        ).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
      await expect(caller.adjustContribution(input)).resolves.toHaveProperty(
        "revision",
      );
    });
  });

  it("keeps the monthly budget usable and withholds projections while a price is missing", async () => {
    await withUsers(1, async ([owner]) => {
      const userId = owner as string;
      const caller = callerFor(userId);
      await caller.save(goal);
      await db.insert(transactions).values({
        userId,
        ticker: "GOAL3",
        assetClass: "stock_br",
        currency: "BRL",
        side: "buy",
        quantity: "10",
        price: "100",
        fees: "0",
        tradedAt: "2026-01-10",
      });
      const options = {
        displayCurrency: "BRL",
        quoteSource: "manual",
      } as const;
      expect(
        await caller.overview({ ...options, manualPrices: {} }),
      ).toMatchObject({
        unquotedPositions: 1,
        projection: null,
        plannedMonthlyContribution: "2000.00",
      });
      expect(
        await caller.overview({ ...options, manualPrices: { GOAL3: "123" } }),
      ).toMatchObject({
        unquotedPositions: 0,
        projection: { targetValue: "300000.00" },
        currentValue: "1230.00",
      });
    });
  });

  it("converts the full retirement target before rounding and handles sub-cent goals", async () => {
    await withUsers(1, async ([owner]) => {
      const caller = callerFor(owner as string);
      const options = {
        displayCurrency: "USD",
        fxSource: "manual",
        manualRate: "5",
      } as const;
      const first = await caller.save({ ...goal, targetAmount: "1000.01" });
      expect((await caller.overview(options)).projection?.targetValue).toBe(
        "60000.60",
      );
      await caller.save({
        ...goal,
        expectedUpdatedAt: first.updatedAt,
        targetAmount: "0.01",
        targetKind: "value",
      });
      expect((await caller.overview(options)).projection).toBeNull();
    });
  });

  it("projects from today's value and derives contributions", async () => {
    await withUsers(1, async ([owner]) => {
      const userId = owner as string;
      const caller = callerFor(userId);

      // A closed position needs no quote; cash is the whole value today.
      await db.insert(transactions).values([
        {
          userId,
          ticker: "GOAL3",
          assetClass: "stock_br",
          currency: "BRL",
          side: "buy",
          quantity: "10",
          price: "100",
          fees: "0",
          tradedAt: "2026-01-10",
        },
        {
          userId,
          ticker: "GOAL3",
          assetClass: "stock_br",
          currency: "BRL",
          side: "sell",
          quantity: "10",
          price: "120",
          fees: "0",
          tradedAt: "2026-02-10",
        },
      ]);
      await db.insert(cashBalances).values({ userId, amount: "150000" });

      const empty = await caller.overview({ displayCurrency: "BRL" });

      expect(empty.projection).toBeNull();
      expect(empty.currentValue).toBe("150000.00");
      expect(empty.contributions.months.slice(0, 2)).toEqual([
        { key: "2026-01", amount: "1000.00" },
        { key: "2026-02", amount: "-1200.00" },
      ]);

      await caller.save(goal);
      const overview = await caller.overview({ displayCurrency: "BRL" });

      // R$ 1,000 a month at 4% a year needs R$ 300,000.
      expect(overview.projection).toMatchObject({
        targetValue: "300000.00",
        currentMonthlyWithdrawal: "500.00",
        progress: "0.500000",
      });
      expect(overview.plannedMonthlyContribution).toBe("2000.00");
    });
  });
});
