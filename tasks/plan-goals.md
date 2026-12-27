# Goals, contribution history and money-weighted return

## Decisions

- **One goal per account** (`financial_goals`, keyed by user, cascade). It
  stores the planned monthly contribution, the target as a monthly income or a
  portfolio value (`target_kind` + `target_amount`), the yearly withdrawal
  rate, three real yearly returns (conservative ≤ base ≤ optimistic, −100% to 20%)
  and an optional `YYYY-MM` target month. Convert the whole capital target
  into the display currency at today's exchange rate. This avoids amplifying
  rounding errors on monthly income. The editable examples are a 4% initial
  withdrawal and real annual returns of 2%, 4% and 6%. Create is conditional
  on an absent row. Edits and confirmed deletion compare the exact revision
  visible when the form opened, even across background refreshes. The API
  uses the existing account timestamp at JavaScript millisecond precision
  and advances it on every change.
- **Commitment.** A new plan has no suggested monthly amount. Bulk imports
  and reinvestments can inflate past purchases. The monthly amount comes
  from the user, with blank meaning zero. The form keeps separate drafts
  per currency and target kind, and previews both the capital target and
  the monthly budget before saving.
- **Real terms.** Enter constant annual returns after inflation, fees and
  taxes. Amounts are in today's money. An income goal implies a capital
  target of `income × 12 / withdrawal rate`. Multiplying a balance by the
  withdrawal rate and dividing by 12 illustrates a first monthly draw.
  It says nothing about earned dividends or the durability of that draw.
- **Projection.** In `domain/goals.ts` integer midpoint comparisons give the
  twelfth root of yearly growth rounded to eight places. Each month grows
  the balance and then credits the payment. A local trial can skip initial
  payments while continuing growth. For a deadline within 60 years the
  solver starts at the lowest whole cent that could reach the target given
  monthly rounding. It replays that amount and increases it a cent if needed.
  Rounding can change each effective payment by at most half a ledger unit.
  The first crossing and the deadline test answer different questions.
  With a negative real return even a balance that covers today's goal may
  fall short on the chosen date. Check the actual ending balance, replay
  every month, and keep the annuity divisor positive for either sign of
  growth. The −100% endpoint erases the previous balance every month and
  leaves only the final payment. Zero is a valid answer if growth alone suffices. A deadline before payments
  restart has no required amount if growth falls short.
- **Incomplete valuation.** The live book includes quoted holdings, fixed
  income and cash. A missing holding price or a target below the display
  currency's rounding threshold withholds projections and progress. A missing
  exchange rate for a foreign goal requires a rate before consolidation.
- **Retirement trial.** In `domain/withdrawals.ts` the selected starting
  balance is either today's portfolio or the target. Apply one extra loss
  to the entire balance before growth in month one or the first month of
  the last year. Compare both with a path without the shock. Monthly growth
  can be negative. Pay a constant real withdrawal at each month-end and stop
  at the first shortfall. Binary search finds the largest whole-cent payment
  each path can sustain through its last month, permitting a terminal value
  of zero. There is no mortality, bequest, tax or future exchange-rate model.
  Both trials run in memory, preserve inputs between tabs and reset on a
  saved goal or currency change.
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

## Evidence and limits

[Goda, Manchester and Sojourner (2014)](https://doi.org/10.1016/j.jpubeco.2014.08.005)
found that the assumptions used to present retirement projections affected
saving decisions. Keep the assumptions and the saved plan visible next to
the alternatives. The retirement trial illustrates [sequence risk](https://doi.org/10.2469/faj.v73.n4.5)
by holding the shock size fixed and changing its timing. [International
evidence on withdrawal rates](https://www.cambridge.org/core/journals/journal-of-pension-economics-and-finance/article/abs/safe-withdrawal-rate-evidence-from-a-broad-sample-of-developed-markets/5D6C1EBBAFE135FC27D236C9F46E677F)
depends on market history, lifespan and spending rules. None of these
papers establishes a safe rate for a specific Brazilian investor. The
default values illustrate the mechanics. No path is assigned a probability.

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
