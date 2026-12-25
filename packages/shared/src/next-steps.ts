import type { ReviewPeriod } from "./allocation";
import type { Currency } from "./currency";

/**
 * The overview's to-do list, most important first. The API domain decides
 * which steps exist and what they carry; the web app only words them.
 *
 * - `missing-quotes` — held assets nobody could price, so totals are partial.
 * - `oversized` — holdings far above their target.
 * - `contribute` — this month's planned contribution is not complete.
 * - `set-goal` — no goal, so there is no planned contribution to follow.
 * - `grade-results` — companies whose latest results are out and ungraded.
 * - `check-thesis` — targets whose price halved in a year: new money waits.
 * - `revalue` — price ran away from the day the fair value was written.
 */
export const NEXT_STEP_KINDS = [
  "missing-quotes",
  "oversized",
  "contribute",
  "set-goal",
  "grade-results",
  "check-thesis",
  "revalue",
] as const;

export type NextStepKind = (typeof NEXT_STEP_KINDS)[number];

export type NextStep =
  | { kind: "missing-quotes"; tickers: string[] }
  | {
      kind: "oversized";
      /** Largest `weight / target` first. */
      items: { ticker: string; fill: string }[];
    }
  | {
      kind: "contribute";
      currency: Currency;
      planned: string;
      /** Net new money this month; negative after net sales. */
      done: string;
      /** `planned - done`, always positive here. */
      remaining: string;
    }
  | { kind: "set-goal" }
  | {
      kind: "grade-results";
      /** Largest positions first. */
      items: { ticker: string; period: ReviewPeriod }[];
      /** Share of the portfolio held in these companies, `0`–`1`. */
      weight: string;
    }
  | {
      kind: "check-thesis";
      /** Deepest 12-month fall first. */
      items: { ticker: string; change: string }[];
    }
  | {
      kind: "revalue";
      /** Largest price move first. */
      items: { ticker: string; change: string }[];
    };
