import { randomUUID } from "node:crypto";
import {
  adjustContributionInput,
  contributionAdjustmentSchema,
  type GoalSettings,
  type GoalTargetKind,
  goalOverviewInput,
  removeContributionAdjustmentInput,
  removeGoalInput,
  saveGoalInput,
} from "@portifolio-tracker/shared";
import { TRPCError } from "@trpc/server";
import { and, asc, eq, gte, isNull, lt } from "drizzle-orm";
import { db } from "../../db";
import {
  cashMovements,
  contributionAdjustments,
  type FinancialGoalRow,
  financialGoals,
  transactions as trades,
} from "../../db/schema";
import {
  addMonths,
  contributionDifference,
  contributionEstimate,
  contributionHistory,
  goalTargetValue,
  monthlyBudget,
  monthOf,
  projectGoal,
} from "../../domain/goals";
import { apiToday } from "../../domain/performance";
import { convertMoney, summarizePositions } from "../../domain/positions";
import { toDecimal } from "../../lib/decimal";
import { resolveUsdBrlRate } from "../fx-rate";
import { protectedProcedure, router } from "../trpc";
import { loadValuedPortfolio } from "../valuation";
import { loadTransactions } from "./transactions";

/** A stored `numeric` without the column's trailing zeros. */
function plain(value: string): string {
  return value.includes(".") ? value.replace(/\.?0+$/, "") : value;
}

async function readGoal(userId: string): Promise<GoalSettings | null> {
  const [row] = await db
    .select()
    .from(financialGoals)
    .where(eq(financialGoals.userId, userId))
    .limit(1);

  return row ? goalSettings(row) : null;
}

function goalSettings(row: FinancialGoalRow): GoalSettings {
  return {
    currency: row.currency,
    monthlyContribution: plain(row.monthlyContribution),
    targetKind: row.targetKind as GoalTargetKind,
    targetAmount: plain(row.targetAmount),
    withdrawalRate: plain(row.withdrawalRate),
    conservativeReturn: plain(row.conservativeReturn),
    baseReturn: plain(row.baseReturn),
    optimisticReturn: plain(row.optimisticReturn),
    targetMonth: row.targetMonth,
    updatedAt: row.updatedAt.toISOString(),
  };
}

// PostgreSQL can retain microseconds for imported rows. JavaScript sends
// only milliseconds, so match that exact interval and advance past it.
function goalRevision(userId: string, expected: string) {
  const timestamp = new Date(expected);
  return and(
    eq(financialGoals.userId, userId),
    gte(financialGoals.updatedAt, timestamp),
    lt(financialGoals.updatedAt, new Date(timestamp.getTime() + 1)),
  );
}

function staleGoal(): never {
  throw new TRPCError({ code: "CONFLICT", message: "GOAL_CHANGED" });
}

function staleAdjustment(): never {
  throw new TRPCError({ code: "CONFLICT", message: "CONTRIBUTION_CHANGED" });
}

const movementColumns = {
  appliedOn: cashMovements.appliedOn,
  amountBrl: cashMovements.amountBrl,
  usdBrlRate: cashMovements.usdBrlRate,
};

export const goalsRouter = router({
  get: protectedProcedure.query(({ ctx }) => readGoal(ctx.user.id)),

  save: protectedProcedure
    .input(saveGoalInput)
    .mutation(async ({ ctx, input }) => {
      const userId = ctx.user.id;
      const { expectedUpdatedAt, ...goal } = input;
      const [saved] =
        expectedUpdatedAt === null
          ? await db
              .insert(financialGoals)
              .values({ ...goal, userId })
              .onConflictDoNothing()
              .returning()
          : await db
              .update(financialGoals)
              .set({
                ...goal,
                updatedAt: new Date(
                  Math.max(Date.now(), Date.parse(expectedUpdatedAt) + 1),
                ),
              })
              .where(goalRevision(userId, expectedUpdatedAt))
              .returning();

      return saved ? goalSettings(saved) : staleGoal();
    }),

  remove: protectedProcedure
    .input(removeGoalInput)
    .mutation(async ({ ctx, input }) => {
      const [removed] = await db
        .delete(financialGoals)
        .where(goalRevision(ctx.user.id, input.expectedUpdatedAt))
        .returning({ userId: financialGoals.userId });
      if (!removed) staleGoal();
      return { ok: true as const };
    }),

  adjustContribution: protectedProcedure
    .input(adjustContributionInput)
    .mutation(async ({ ctx, input }) => {
      const today = apiToday();
      const {
        month,
        currency,
        usdBrlRate,
        expectedEstimate,
        expectedRevision,
        actualNet,
        note,
      } = input;
      if (month > monthOf(today))
        throw new TRPCError({
          code: "BAD_REQUEST",
          message: "CONTRIBUTION_MONTH",
        });
      const userId = ctx.user.id;
      const start = `${month}-01`;
      const end = `${addMonths(month, 1)}-01`;
      return db.transaction(async (tx) => {
        // Splits only change units, so no other months or corporate actions are needed.
        const transactions = await tx
          .select({
            currency: trades.currency,
            side: trades.side,
            quantity: trades.quantity,
            price: trades.price,
            fees: trades.fees,
            tradedAt: trades.tradedAt,
            usdBrlRate: trades.usdBrlRate,
          })
          .from(trades)
          .where(
            and(
              eq(trades.userId, userId),
              gte(trades.tradedAt, start),
              lt(trades.tradedAt, end),
            ),
          );
        const flows = await tx
          .select(movementColumns)
          .from(cashMovements)
          .where(
            and(
              eq(cashMovements.userId, userId),
              isNull(cashMovements.reversedAt),
              gte(cashMovements.appliedOn, start),
              lt(cashMovements.appliedOn, end),
            ),
          );
        const estimate = contributionEstimate(
          {
            transactions,
            cashMovements: flows,
            today,
            displayCurrency: currency,
            usdBrlRate,
          },
          month,
        );
        if (
          estimate === null ||
          toDecimal(estimate) !== toDecimal(expectedEstimate)
        )
          staleAdjustment();

        const correction = contributionAdjustmentSchema.safeParse({
          month,
          currency,
          amount: contributionDifference(actualNet, estimate),
          usdBrlRate,
          note: note || null,
          revision: randomUUID(),
        });
        if (!correction.success)
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "CONTRIBUTION_DIFFERENCE",
          });
        const values = { ...correction.data, updatedAt: new Date() };
        const returning = { revision: contributionAdjustments.revision };
        const [saved] = expectedRevision
          ? await tx
              .update(contributionAdjustments)
              .set(values)
              .where(
                and(
                  eq(contributionAdjustments.userId, userId),
                  eq(contributionAdjustments.month, month),
                  eq(contributionAdjustments.revision, expectedRevision),
                ),
              )
              .returning(returning)
          : await tx
              .insert(contributionAdjustments)
              .values({ ...values, userId })
              .onConflictDoNothing()
              .returning(returning);
        if (!saved) staleAdjustment();
        return saved;
      });
    }),

  removeAdjustment: protectedProcedure
    .input(removeContributionAdjustmentInput)
    .mutation(async ({ ctx, input }) => {
      const [deleted] = await db
        .delete(contributionAdjustments)
        .where(
          and(
            eq(contributionAdjustments.userId, ctx.user.id),
            eq(contributionAdjustments.month, input.month),
            eq(contributionAdjustments.revision, input.revision),
          ),
        )
        .returning({ month: contributionAdjustments.month });
      if (!deleted) staleAdjustment();
      return deleted;
    }),

  /**
   * Today's portfolio value against the goal, the projection under each
   * real-return scenario and the monthly contribution history, all in the
   * display currency. Contributions are shown even without a goal.
   */
  overview: protectedProcedure
    .input(goalOverviewInput)
    .query(async ({ ctx, input }) => {
      const [goal, transactions, flows, adjustments] = await Promise.all([
        readGoal(ctx.user.id),
        loadTransactions(ctx.user.id),
        db
          .select(movementColumns)
          .from(cashMovements)
          .where(
            and(
              eq(cashMovements.userId, ctx.user.id),
              isNull(cashMovements.reversedAt),
            ),
          ),
        db
          .select({
            month: contributionAdjustments.month,
            revision: contributionAdjustments.revision,
            amount: contributionAdjustments.amount,
            currency: contributionAdjustments.currency,
            note: contributionAdjustments.note,
            usdBrlRate: contributionAdjustments.usdBrlRate,
          })
          .from(contributionAdjustments)
          .where(eq(contributionAdjustments.userId, ctx.user.id))
          .orderBy(asc(contributionAdjustments.month)),
      ]);
      const valued = await loadValuedPortfolio({
        userId: ctx.user.id,
        displayCurrency: input.displayCurrency,
        usdBrlRate: input.usdBrlRate,
        fxSource: input.fxSource,
        manualRate: input.manualRate,
        quoteSource: input.quoteSource,
        manualPrices: input.manualPrices,
        transactions,
        forceRefresh: input.forceRefresh,
      });
      const summary = summarizePositions(
        valued.positions,
        input.displayCurrency,
        valued.usdBrlRate,
        null,
      );
      const goalIsForeign =
        goal !== null && goal.currency !== input.displayCurrency;
      // Closed foreign positions never asked valuation for a rate, yet their
      // trades without a stored rate still need one to count as contributions.
      const needsRate =
        goalIsForeign ||
        adjustments.some(
          (item) => item.currency !== input.displayCurrency && !item.usdBrlRate,
        ) ||
        (input.displayCurrency === "USD" &&
          flows.some((flow) => flow.usdBrlRate === null)) ||
        transactions.some((entry) => entry.currency !== input.displayCurrency);
      const usdBrlRate =
        valued.usdBrlRate ??
        (needsRate ? ((await resolveUsdBrlRate(input)) ?? null) : null);
      const today = apiToday();
      const historyInput = {
        cashMovements: flows,
        transactions,
        adjustments,
        displayCurrency: input.displayCurrency,
        usdBrlRate,
        today,
      };
      const contributions = contributionHistory(historyInput);

      if (goal === null) {
        return {
          goal,
          displayCurrency: input.displayCurrency,
          usdBrlRate,
          currentValue: summary.totalMarketValue,
          unquotedPositions: summary.unquotedPositions,
          plannedMonthlyContribution: null,
          remainingMonthlyContribution: null,
          budget: null,
          projection: null,
          contributions,
        };
      }

      if (goalIsForeign && usdBrlRate === null) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            "An USD/BRL rate is required to consolidate mixed currencies",
        });
      }

      // The goal is in today's money, so today's rate converts it.
      const convert = (amount: string) =>
        convertMoney(
          amount,
          goal.currency,
          input.displayCurrency,
          usdBrlRate ?? "1",
        );
      const plannedMonthlyContribution = convert(goal.monthlyContribution);
      const budget = monthlyBudget(historyInput, contributions, goal);
      // Convert the full target once. Rounding monthly income in a second
      // currency first would multiply that rounding error across years.
      const targetValue = convert(
        goalTargetValue(
          goal.targetKind,
          goal.targetAmount,
          goal.withdrawalRate,
        ),
      );
      const projection =
        summary.unquotedPositions > 0 || toDecimal(targetValue) <= 0n
          ? null
          : projectGoal({
              currentValue: summary.totalMarketValue,
              monthlyContribution: plannedMonthlyContribution,
              targetValue,
              withdrawalRate: goal.withdrawalRate,
              scenarios: [
                {
                  scenario: "conservative",
                  annualReturn: goal.conservativeReturn,
                },
                { scenario: "base", annualReturn: goal.baseReturn },
                { scenario: "optimistic", annualReturn: goal.optimisticReturn },
              ],
              targetMonth: goal.targetMonth,
              currentMonth: monthOf(today),
            });

      return {
        goal,
        displayCurrency: input.displayCurrency,
        usdBrlRate,
        currentValue: summary.totalMarketValue,
        unquotedPositions: summary.unquotedPositions,
        plannedMonthlyContribution,
        budget,
        remainingMonthlyContribution: budget.remaining,
        projection,
        contributions,
      };
    }),
});
