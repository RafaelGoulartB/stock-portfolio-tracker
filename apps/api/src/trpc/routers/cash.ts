import {
  type AddCashInput,
  addCashInput,
  cashHistoryInput,
  reuseCashInput,
  reverseCashInput,
} from "@portifolio-tracker/shared";
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { db } from "../../db";
import { cashBalances, cashMovements } from "../../db/schema";
import {
  add,
  type Decimal,
  formatDecimal,
  mul,
  toDecimal,
  ZERO,
} from "../../lib/decimal";
import { protectedProcedure } from "../trpc";
import { today } from "./allocation-helpers";

const PAGE_SIZE = 12;
type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

function movement(userId: string, id: string) {
  return and(
    eq(cashMovements.userId, userId),
    eq(cashMovements.operationId, id),
  );
}

/** All cash writers serialize on the same balance before checking a retry. */
async function lockBalance(tx: Transaction, userId: string) {
  await tx.insert(cashBalances).values({ userId }).onConflictDoNothing();
  const [row] = await tx
    .select()
    .from(cashBalances)
    .where(eq(cashBalances.userId, userId))
    .for("update");
  if (!row) throw new TRPCError({ code: "NOT_FOUND" });
  return row;
}

function adjusted(balance: string, delta: Decimal) {
  const amount = add(toDecimal(balance), delta);
  if (amount < ZERO)
    throw new TRPCError({ code: "CONFLICT", message: "CASH_INSUFFICIENT" });
  return formatDecimal(amount);
}

async function recordCash(
  userId: string,
  input: AddCashInput,
  expectedBalanceBrl?: string,
) {
  if (input.displayCurrency === "USD" && !input.usdBrlRate)
    throw new TRPCError({
      code: "BAD_REQUEST",
      message: "An USD/BRL rate is required to convert the cash balance",
    });
  const day = today();
  const appliedOn = input.appliedOn ?? day;
  const value = toDecimal(input.amount);
  const brl =
    input.displayCurrency === "USD"
      ? mul(value, toDecimal(input.usdBrlRate ?? "1"))
      : value;
  if (appliedOn > day || brl <= ZERO)
    throw new TRPCError({ code: "BAD_REQUEST", message: "CASH_INVALID" });
  const reuse = expectedBalanceBrl !== undefined;
  const delta = reuse ? -brl : brl;
  return db.transaction(async (tx) => {
    const balance = await lockBalance(tx, userId);
    const [previous] = await tx
      .select()
      .from(cashMovements)
      .where(movement(userId, input.id));
    if (previous) {
      if (
        previous.reversedAt !== null ||
        toDecimal(previous.amountBrl) !== delta ||
        // Equal BRL deposits at different rates represent different USD totals.
        toDecimal(previous.usdBrlRate ?? "0") !==
          toDecimal(input.usdBrlRate ?? "0") ||
        (input.appliedOn && previous.appliedOn !== appliedOn)
      ) {
        throw new TRPCError({ code: "CONFLICT", message: "CASH_CONFLICT" });
      }
      return balance.amount;
    }
    // Retain the pre-ledger retry guard. Never infer a historical deposit.
    if (balance.lastAdditionId === input.id) {
      if (reuse)
        throw new TRPCError({ code: "CONFLICT", message: "CASH_CONFLICT" });
      return balance.amount;
    }
    if (reuse && toDecimal(balance.amount) !== toDecimal(expectedBalanceBrl)) {
      throw new TRPCError({ code: "CONFLICT", message: "CASH_STALE" });
    }
    const amount = adjusted(balance.amount, delta);
    await tx.insert(cashMovements).values({
      userId,
      operationId: input.id,
      amountBrl: formatDecimal(delta),
      appliedOn,
      usdBrlRate: input.usdBrlRate ?? null,
    });
    await tx
      .update(cashBalances)
      .set({ amount, updatedAt: new Date() })
      .where(eq(cashBalances.userId, userId));
    return amount;
  });
}

export const cashProcedures = {
  addCash: protectedProcedure
    .input(addCashInput)
    .mutation(async ({ ctx, input }) => ({
      amount: await recordCash(ctx.user.id, input),
      currency: "BRL" as const,
    })),
  reuseCash: protectedProcedure
    .input(reuseCashInput)
    .mutation(async ({ ctx, input }) => ({
      amount: await recordCash(ctx.user.id, input, input.expectedBalanceBrl),
      currency: "BRL" as const,
    })),
  reverseCash: protectedProcedure
    .input(reverseCashInput)
    .mutation(({ ctx, input }) =>
      db.transaction(async (tx) => {
        const userId = ctx.user.id;
        const balance = await lockBalance(tx, userId);
        const where = movement(userId, input.id);
        const [row] = await tx.select().from(cashMovements).where(where);
        if (!row) throw new TRPCError({ code: "NOT_FOUND" });
        if (row.reversedAt !== null) return { amount: balance.amount };
        const amount = adjusted(balance.amount, -toDecimal(row.amountBrl));
        const now = new Date();
        await tx.update(cashMovements).set({ reversedAt: now }).where(where);
        await tx
          .update(cashBalances)
          .set({ amount, updatedAt: now })
          .where(eq(cashBalances.userId, userId));
        return { amount };
      }),
    ),
  cashHistory: protectedProcedure
    .input(cashHistoryInput)
    .query(async ({ ctx, input }) => {
      const rows = await db
        .select({
          id: cashMovements.operationId,
          amountBrl: cashMovements.amountBrl,
          appliedOn: cashMovements.appliedOn,
          reversedAt: cashMovements.reversedAt,
        })
        .from(cashMovements)
        .where(eq(cashMovements.userId, ctx.user.id))
        .orderBy(desc(cashMovements.createdAt), desc(cashMovements.operationId))
        .limit(PAGE_SIZE + 1)
        .offset(input.page * PAGE_SIZE);
      return {
        items: rows.slice(0, PAGE_SIZE).map(({ reversedAt, ...row }) => ({
          ...row,
          reversed: reversedAt !== null,
        })),
        more: rows.length > PAGE_SIZE,
      };
    }),
};
