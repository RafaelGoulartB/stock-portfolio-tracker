import { z } from "zod";
import { currencySchema } from "./currency";
import {
  isoDate,
  nonNegativeDecimal,
  positiveDecimal,
  signedDecimal,
} from "./decimal";
import { positionsListInput } from "./fx";

/**
 * What the goal is stated as: the monthly income the portfolio should be
 * able to pay, or the portfolio value itself.
 */
export const GOAL_TARGET_KINDS = ["income", "value"] as const;
export const goalTargetKindSchema = z.enum(GOAL_TARGET_KINDS);
export type GoalTargetKind = z.infer<typeof goalTargetKindSchema>;

/** Projection scenarios, from the most to the least cautious. */
export const GOAL_SCENARIOS = ["conservative", "base", "optimistic"] as const;
export type GoalScenario = (typeof GOAL_SCENARIOS)[number];

/** Longest projection, in years. A goal further out is "not reached". */
export const GOAL_MAX_YEARS = 60;

/**
 * Defaults for a new goal. Returns are real (above inflation) yearly rates, so
 * every projected amount is in today's money. The withdrawal rate is an
 * editable example with no guarantee of funding a particular lifespan.
 */
export const DEFAULT_GOAL_RATES = {
  withdrawalRate: "0.04",
  conservativeReturn: "0.02",
  baseReturn: "0.04",
  optimisticReturn: "0.06",
} as const;

/** Real yearly return in either accumulation or withdrawal scenarios. */
export const goalAnnualReturn = signedDecimal.refine(
  (value) => Number(value) >= -1 && Number(value) <= 0.2,
  "Use a yearly real return from -100% to 20%",
);

/** `YYYY-MM`. */
export const goalMonthSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Use the YYYY-MM format");

export const goalSettingsInput = z
  .object({
    /** Currency every amount of the goal is stated in. */
    currency: currencySchema,
    /** Planned contribution per month. */
    monthlyContribution: nonNegativeDecimal,
    targetKind: goalTargetKindSchema,
    /** Monthly income or portfolio value, per `targetKind`. */
    targetAmount: positiveDecimal,
    /** Share of the portfolio withdrawn per year to live on. */
    withdrawalRate: positiveDecimal.refine(
      (value) => Number(value) <= 0.2,
      "Use a withdrawal rate up to 20%",
    ),
    conservativeReturn: goalAnnualReturn,
    baseReturn: goalAnnualReturn,
    optimisticReturn: goalAnnualReturn,
    /** Month the goal should be reached by, optional. */
    targetMonth: goalMonthSchema.nullable(),
  })
  .refine(
    (goal) =>
      Number(goal.conservativeReturn) <= Number(goal.baseReturn) &&
      Number(goal.baseReturn) <= Number(goal.optimisticReturn),
    {
      message: "Order the returns from conservative to optimistic",
      path: ["baseReturn"],
    },
  );

export type GoalSettingsInput = z.infer<typeof goalSettingsInput>;

export type GoalSettings = GoalSettingsInput & { updatedAt: string };

/** A missing goal and an existing goal are two different editing snapshots. */
const goalRevision = z.iso.datetime({ precision: 3 });
export const saveGoalInput = goalSettingsInput.safeExtend({
  expectedUpdatedAt: goalRevision.nullable(),
});
export const removeGoalInput = z.strictObject({
  expectedUpdatedAt: goalRevision,
});

/** The live portfolio request, without a past snapshot. */
export const goalOverviewInput = positionsListInput.omit({ asOf: true });

export type GoalOverviewInput = z.input<typeof goalOverviewInput>;
/** One signed difference from the ledger, expressed in the statement's currency. */
export const ADJUSTMENT_NOTE_MAX = 160;
const statementMonth = goalMonthSchema.refine(
  (month) => isoDate.safeParse(`${month}-01`).success,
);
const signedMoney = signedDecimal.refine(
  (value) => /^-?\d+(?:\.\d{1,2}0*)?$/.test(value),
  "Use whole cents",
);
export const contributionAdjustmentSchema = z.strictObject({
  month: statementMonth,
  revision: z.uuid(),
  amount: signedMoney.refine((value) => /[1-9]/.test(value)),
  currency: currencySchema,
  usdBrlRate: positiveDecimal.nullable(),
  note: z.string().trim().max(ADJUSTMENT_NOTE_MAX).nullable(),
});
export type ContributionAdjustment = z.infer<
  typeof contributionAdjustmentSchema
>;
export const adjustContributionInput = contributionAdjustmentSchema
  .omit({ amount: true, revision: true })
  .extend({
    /** The signed net amount read from the statement. */
    actualNet: signedMoney,
    expectedEstimate: signedMoney,
    expectedRevision: z.uuid().nullable(),
  });

export const removeContributionAdjustmentInput =
  contributionAdjustmentSchema.pick({ month: true, revision: true });
