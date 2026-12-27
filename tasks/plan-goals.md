# Goals, contribution history and money-weighted return

## Decisions

- **One goal per account** (`financial_goals`, keyed by user, cascade). It
  stores the planned monthly contribution, the target as a monthly income or a
  portfolio value (`target_kind` + `target_amount`), the yearly withdrawal
  rate, three real yearly returns (conservative ≤ base ≤ optimistic, 0–20%)
  and an optional `YYYY-MM` target month. Amounts carry their own currency;
  the overview converts them into the display currency at today's rate.
  Defaults: 4% withdrawal, 2% / 4% / 6% real returns.
- **Real terms.** Returns are above inflation, so every projected amount is in
  today's money and no inflation series or provider is needed. An income goal
  becomes a value goal as `income × 12 / withdrawal rate`.
- **Projection** (`domain/goals.ts`): month by month the value grows at
  `(1 + yearly)^(1/12) − 1`, then the month's contribution lands. The monthly
  rate is the only float (the twelfth root) and is rounded to 8 places;
  compounding is decimal. It runs up to `GOAL_MAX_YEARS` (60): a goal beyond
  that is "not reached". With a target month it also reports the value at
  that month and the contribution that reaches the goal exactly then
  (annuity formula, never negative).
- **Today's value** is `summarizePositions(...).totalMarketValue` of the live
  book: quoted holdings, fixed-income balances and cash. Unquoted holdings are
  left out and disclosed.
- **Contributions are estimates.** Each month includes buys with fees less
  sale proceeds, plus signed, unreversed cash movements from contribution
  checklists. Reusing cash offsets the associated purchases. Trades and
  movements use their own exchange rate, then the current rate if missing.
  Imported balances, currency conversion costs, reinvested dividends and
  transactions across month boundaries can differ from bank deposits.
  Editing a cash or fixed-income balance directly does not count. A missing rate is disclosed.
  The last twelve months include only complete months.
- **Statement reconciliation.** The investor may supply actual net external
  funding in the display currency for a month. Store the difference from
  the unadjusted, cent-rounded estimate. A subsequent buy is still counted.
  The editor displays the original estimate and the active correction.
  Saving rechecks the month's trades and unreversed cash flows and the
  previous revision, so an old preview cannot replace a concurrent edit.
  Undo deletes just that revision. A correction is a user assertion about
  funding. It never affects balances, positions, performance, tax, prices
  or cost basis. An adjusted month is reconciled in its statement currency.
  Convert the monthly net once at the stored rate when changing display
  currency. Do not convert a correction separately from the receipts that
  were compared to the statement. Keep each trade's recorded rate in the
  underlying estimate, falling back to the statement rate and then spot.
  A fallback is flagged. A month with missing conversions cannot suggest a
  deposit. Review corrections after backfilling FX or importing more trades.
- **Budget currency.** Evaluate the current month's remaining contribution in
  the goal currency, using the same transaction, cash and correction rules.
  Convert the result for display at the current rate. This keeps a fully
  funded month closed even if the broker and current rates differ. The
  historical chart still reports actual flows in the display currency.
- **Money-weighted return (XIRR)** sits next to the time-weighted return on
  Performance, over the same flows and values: the baseline month-end value as
  a contribution on the baseline day, every non-fixed-income trade on its day,
  the last month-end value as the end. Bisection on `[-99%, +1000%]` a year;
  `null` under 182 days or without a root. Floats are confined to the root
  search; the result is a display ratio, never stored.

## Persistence

`financial_goals` is in backup v14 (record validated against the live
`goalSettingsInput`, at most one row), export/import ordering, manifest
counts, `data.summary` and delete-all. Checklist cash movements first
appear in v15. Monthly corrections in `contribution_adjustments` are
account-scoped, independent of goal deletion and included from backup v16.

## Not done

- A contribution journal (why each contribution was made, planner suggestion
  vs executed trades) needs its own table; it is P8 of the allocation study.
- Dividends are not recorded as received, so the headline time-weighted
  return, the money-weighted return and the contribution history exclude them.
  The benchmark comparison on Performance adds an estimated total return with
  dividends; see `plan-benchmarks.md`.
