import type { I18n } from "@lingui/core";
import { t } from "@lingui/core/macro";
import type {
  AllocationRow,
  ContributionPause,
  NextResult,
} from "@portifolio-tracker/shared";
import {
  formatPercentAxis,
  formatSignedWeightPrecise,
  formatWeight,
  formatWeightPrecise,
} from "@/lib/format";
import { formatDecimalInput } from "@/lib/numeric-input";
import { formatQuarterTitle, toQuarter } from "@/lib/quarters";

/**
 * Warning that the price drifted far enough from the fair value's reference
 * close to warrant a fresh valuation, or `null` when no review is suggested.
 */
export function reviewNote(row: AllocationRow, i18n: I18n): string | null {
  const drift = row.plan.priceSinceFairValue;
  if (!row.plan.reviewSuggested || drift === null) return null;

  const period = row.fairValuePeriod
    ? formatQuarterTitle(toQuarter(row.fairValuePeriod))
    : "";

  return i18n._(
    t({
      id: "allocation.reviewSuggested",
      message: `Price moved ${formatSignedWeightPrecise(drift)} since the ${period} fair value: redo the valuation from scratch`,
    }),
  );
}

/** Why new money waits for an asset, or `null` when it does not. */
export function pauseReason(
  pause: ContributionPause | null,
  i18n: I18n,
): string | null {
  if (pause === null) return null;

  switch (pause.reason) {
    case "deep-fall":
      return i18n._(
        t({
          id: "plan.pauseDeepFall",
          message: `Down ${formatWeight(pause.change.replace("-", ""))} in 12 months. Read the case again before adding more.`,
        }),
      );
    case "low-grade":
      return i18n._(
        t({
          id: "plan.pauseLowGrade",
          message: `You graded it ${formatDecimalInput(pause.grade, i18n.locale)} in ${formatQuarterTitle(toQuarter(pause.period))}.`,
        }),
      );
    case "above-fair-value":
      return i18n._(
        t({
          id: "plan.pauseAboveFairValue",
          message: `${formatWeight(pause.premium)} above your own fair value.`,
        }),
      );
  }
}

/**
 * The target the plan compares with, when it is not the one the user typed:
 * targets that pass 100% are scaled. `null` when both read the same.
 */
export function scaledTarget(row: AllocationRow): string | null {
  if (row.targetWeight === null || row.plan.target === null) return null;
  const scaled = formatWeightPrecise(row.plan.target);

  return scaled === formatWeightPrecise(row.targetWeight) ? null : scaled;
}

/** One sentence on where an asset stands against the plan. */
export function planReason(row: AllocationRow, i18n: I18n): string {
  const { plan } = row;
  const fill =
    plan.fill === null
      ? ""
      : formatPercentAxis(Math.round(Number(plan.fill) * 100) / 100);
  const weight = plan.weight === null ? "—" : formatWeightPrecise(plan.weight);
  const target = plan.target === null ? "—" : formatWeightPrecise(plan.target);

  switch (plan.status) {
    case "no-target":
      return i18n._(
        t({
          id: "plan.reasonNoTarget",
          message: "No target, so it receives no contribution.",
        }),
      );
    case "no-price":
      if (!row.hasPosition || row.marketValue !== null) {
        return i18n._(
          t({
            id: "plan.partialWeights",
            message:
              "Portfolio weights are unavailable until every holding has a price.",
          }),
        );
      }
      return i18n._(
        t({
          id: "plan.reasonNoPrice",
          message:
            "No price, so its size is unknown. Type a value to bring it back to the plan.",
        }),
      );
    case "below":
      return i18n._(
        t({
          id: "plan.reasonBelowV5",
          message: `${weight} of the portfolio against a target of ${target}: ${fill} filled.`,
        }),
      );
    case "on-plan":
      return i18n._(
        t({
          id: "plan.reasonOnPlan",
          message: `On plan: ${weight} against a target of ${target}.`,
        }),
      );
    case "above":
      return i18n._(
        t({
          id: "plan.reasonAbove",
          message: `Above the plan: ${weight} against a target of ${target}. New contributions dilute it.`,
        }),
      );
    case "oversized":
      return i18n._(
        t({
          id: "plan.reasonOversized",
          message: `More than twice its target: ${weight} against ${target}. Check whether you want a position this large.`,
        }),
      );
  }
}

export function resultDateTitle(
  result: NextResult | undefined,
  i18n: I18n,
): string | undefined {
  if (!result) return undefined;

  const source =
    result.source === "cvm_b3"
      ? i18n._(t({ id: "allocation.resultSourceCvm", message: "CVM/B3" }))
      : result.source === "alpha_vantage"
        ? i18n._(
            t({
              id: "allocation.resultSourceAlpha",
              message: "Alpha Vantage",
            }),
          )
        : i18n._(
            t({ id: "allocation.resultSourceYahoo", message: "Yahoo Finance" }),
          );
  const details = [source, result.period].filter(Boolean);

  if (result.estimated) {
    details.push(
      i18n._(
        t({ id: "allocation.resultEstimated", message: "Estimated date" }),
      ),
    );
  }

  return details.join(" · ");
}
