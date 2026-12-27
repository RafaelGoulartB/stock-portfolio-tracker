import { z } from "zod";
import { positiveDecimal } from "./decimal";

/**
 * Policy of the retired v3 planner, kept only so stored accounts and old
 * backups do not lose their record. `CONTRIBUTION_POLICY` replaced it.
 *
 * How a contribution was turned into suggested slices. Distinct from
 * {@link ScoreConfig}: the score ranks *who* deserves capital, this policy
 * sizes *how many* names the amount can meaningfully move and how far any
 * one of them may take.
 */
export const contributionPlanConfigSchema = z.object({
  /** Bumped whenever the defaults below change, for traceability. */
  version: z.string(),
  /**
   * Minimum portfolio-weight effect on a small book (`V` at or below
   * {@link CONTRIBUTION_PLAN_SMALL_BOOK_VALUE}). `0.02` means 2%.
   */
  smallBookImpact: positiveDecimal,
  /**
   * Minimum portfolio-weight effect on a large book (`V` at or above
   * {@link CONTRIBUTION_PLAN_LARGE_BOOK_VALUE}). `0.005` means 0.50%.
   */
  largeBookImpact: positiveDecimal,
  /**
   * Hard cap on one asset's share of the contribution when two or more
   * names are selected. `0.70` means 70%.
   */
  maxShare: positiveDecimal.refine(
    (value) => Number(value) <= 1,
    "Must be at most 1",
  ),
  /** Diversification ceiling for a relatively large contribution. */
  maxAssets: z.number().int().min(1).max(50),
  /**
   * Share of its tilted target a not-yet-held asset may reach in one
   * contribution, so a new position is built over several cheques.
   * `0.5` means half the target.
   */
  starterFraction: positiveDecimal.refine(
    (value) => Number(value) <= 1,
    "Must be at most 1",
  ),
});

export type ContributionPlanConfig = z.infer<
  typeof contributionPlanConfigSchema
>;

/** Version stamp written when the user overrides the built-in defaults. */
export const CUSTOM_CONTRIBUTION_PLAN_VERSION = "custom";

/**
 * Display-currency book size at or below which {@link ContributionPlanConfig.smallBookImpact}
 * applies in full. Between this and {@link CONTRIBUTION_PLAN_LARGE_BOOK_VALUE}
 * the impact is interpolated in log space.
 */
export const CONTRIBUTION_PLAN_SMALL_BOOK_VALUE = "100000";

/** Display-currency book size at or above which the large-book impact applies. */
export const CONTRIBUTION_PLAN_LARGE_BOOK_VALUE = "1000000";

/**
 * User-editable fields of {@link ContributionPlanConfig}. The API owns
 * `version` (`DEFAULT_CONTRIBUTION_PLAN_CONFIG.version` or
 * {@link CUSTOM_CONTRIBUTION_PLAN_VERSION}).
 */
export const contributionPlanConfigUpdateSchema = contributionPlanConfigSchema
  .omit({ version: true })
  .superRefine((config, ctx) => {
    if (Number(config.smallBookImpact) < Number(config.largeBookImpact)) {
      ctx.addIssue({
        code: "custom",
        path: ["smallBookImpact"],
        message: "Small-book impact must be at least the large-book impact",
      });
    }
  });

export type ContributionPlanConfigUpdate = z.infer<
  typeof contributionPlanConfigUpdateSchema
>;

/**
 * Small books need a larger relative move to justify another name; large
 * books can rebalance in finer weight steps because the same percentage is
 * already a real cheque. One name may not take more than 70% when others
 * sit at the table. Five names is the diversification ceiling. A new
 * position reaches at most half its target in its first contribution.
 */
export const DEFAULT_CONTRIBUTION_PLAN_CONFIG: ContributionPlanConfig = {
  version: "2026-09-26-v2",
  smallBookImpact: "0.02",
  largeBookImpact: "0.005",
  maxShare: "0.70",
  maxAssets: 5,
  starterFraction: "0.5",
};
