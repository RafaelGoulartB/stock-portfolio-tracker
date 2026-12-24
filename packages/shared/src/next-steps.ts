import type { ReviewPeriod } from "./allocation";
import type { Currency } from "./currency";

/**
 * The overview's to-do list, most important first. The API domain decides
 * which steps exist and what they carry; the web app only words them.
 *
 * - `missing-quotes` — held assets nobody could price, so totals are partial.
 * - `over-ceiling` — holdings past the most a contribution may take them to.
 * - `contribute` — this month's planned contribution is not complete.
 * - `set-goal` — no goal, so there is no planned contribution to follow.
 * - `grade-results` — companies whose latest results are out and ungraded.
 * - `revalue` — price ran away from the day the fair value was written.
 */
export const NEXT_STEP_KINDS = [
  "missing-quotes",
  "over-ceiling",
  "contribute",
  "set-goal",
  "grade-results",
  "revalue",
] as const;

export type NextStepKind = (typeof NEXT_STEP_KINDS)[number];

export type NextStep =
  | { kind: "missing-quotes"; tickers: string[] }
  | {
      kind: "over-ceiling";
      /** Heaviest excess first. */
      items: { ticker: string; weight: string; maxWeight: string }[];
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
      kind: "revalue";
      /** Largest price move first. */
      items: { ticker: string; change: string }[];
    };
