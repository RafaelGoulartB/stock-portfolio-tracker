import { z } from "zod";
/**
 * Policy of the contribution planner and of the monthly size check. Every
 * threshold lives here; `tasks/plan-contribution-score.md` records why each
 * one has this value and what was tested against it.
 */
export const CONTRIBUTION_POLICY = {
  version: "2026-12-24-v4",
  /** Largest share of a contribution the reserve takes unless told otherwise. */
  reserveShare: "0.30",
  /** Orders a contribution aims for; a large one opens more. */
  maxOrders: 5,
  /** Smallest order worth placing. */
  minOrderBrl: "250",
  /** Pause after losing this share of the price in 12 months. */
  deepFall: "0.50",
  /** Pause while the newest recent grade is below this. */
  gradePause: "5",
  /** Quarters a grade speaks for the company. */
  gradeMaxAge: 4,
  /** Pause while the price is at least this multiple of the fair value. */
  pricePause: "1.25",
  /** Quarters a fair value stays usable for a pause. */
  fairValueMaxAge: 2,
  /** Distance from the target still read as "on plan". */
  onPlanBand: "0.05",
  /** A holding this many times its target is oversized... */
  trimAbove: "2",
  /** ...and is brought back to this many times its target. */
  trimTo: "1.5",
  /** Kept unused under the monthly exemption: prices move before a sale. */
  exemptionMarginBrl: "1000",
  /** Price move since the fair value was written that asks for a new one. */
  reviewDrift: "0.25",
} as const;

/**
 * Why new money waits for an asset. It is a checkpoint, not a forecast: it
 * never sells, and the user can include the asset in a contribution anyway.
 */
export const contributionPauseSchema = z.discriminatedUnion("reason", [
  /** `change`: price against 12 months ago, e.g. `-0.55`. */
  z.object({ reason: z.literal("deep-fall"), change: z.string() }),
  z.object({
    reason: z.literal("low-grade"),
    grade: z.string(),
    period: z.string(),
  }),
  /** `premium`: price over the user's fair value, e.g. `0.30`. */
  z.object({ reason: z.literal("above-fair-value"), premium: z.string() }),
]);

export type ContributionPause = z.infer<typeof contributionPauseSchema>;

/**
 * Where an asset stands against its target.
 *
 * - `no-target` — nothing to compare with; it receives no contribution.
 * - `no-price` — held but unpriced, so its size is unknown, not zero.
 * - `below`, `on-plan`, `above` — by {@link CONTRIBUTION_POLICY.onPlanBand}.
 * - `oversized` — past {@link CONTRIBUTION_POLICY.trimAbove} times the target.
 */
export const PLAN_STATUSES = [
  "no-target",
  "no-price",
  "below",
  "on-plan",
  "above",
  "oversized",
] as const;

export const planStatusSchema = z.enum(PLAN_STATUSES);
export type PlanStatus = z.infer<typeof planStatusSchema>;

/**
 * One asset against the plan. Targets divide the invested money, so weights
 * here leave cash out, and targets that miss 100% are read as proportions.
 */
export const planPositionSchema = z.object({
  status: planStatusSchema,
  /** Share of the invested money, `null` for an unpriced holding. */
  weight: z.string().nullable(),
  /**
   * Target once those of every priced asset are scaled to add up to 100%;
   * `null` without a target or for an unpriced holding.
   */
  target: z.string().nullable(),
  /** `weight / target`: `1` is on plan, `0.5` is half of what it should be. */
  fill: z.string().nullable(),
  /** `target - weight`; positive is still to buy. */
  gap: z.string().nullable(),
  /** Set when new money should wait, `null` otherwise. */
  pause: contributionPauseSchema.nullable(),
  /** Native price change over 12 months, `null` without that much history. */
  yearChange: z.string().nullable(),
  /**
   * Price change since the fair value was written (the later of its quarter
   * end and its last edit), `null` without a fair value or a reference price.
   */
  priceSinceFairValue: z.string().nullable(),
  /** True once {@link priceSinceFairValue} passes the review drift. */
  reviewSuggested: z.boolean(),
});

export type PlanPosition = z.infer<typeof planPositionSchema>;
