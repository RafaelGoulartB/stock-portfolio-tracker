# Contribution plan

The engine is v6 (`CONTRIBUTION_POLICY.version` `2026-12-27-v6`, in
`packages/shared/src/contribution.ts`). It replaces the score of v1 to v3.

## Decision

The user decides what to own and how much of each. The app answers one
question: where does the next money close the largest gap? Nothing in the
answer is a forecast.

1. **Cash is an asset.** Its target is what the user left unassigned
   (`plan-cash-balance.md`), and it is bought by value under the same rule as
   the others. The user can leave it out of one contribution.
2. **Emptiest target first.** Money is poured into the assets with the lowest
   `fill = weight / target` until they reach a common level. Weights and
   targets divide the whole portfolio. Targets are read as proportions only
   when the user assigned more than 100%.
3. **Protect both budgets.** A purchase can spend at most
   `max(0, target × (book + deposit) − held)`. Apply this to both the
   ticker and its asset class. Include untargeted holdings in class exposure.
   Freeze a class that hits its ceiling and solve again for the others.
   Use the acquisition cost for these budgets, including exchange charges.
   The projected portfolio uses the value of the units at spot. Its weights
   can vary slightly from budget weights, since fees never become capital.
   Class labels do not reveal overlap within funds.
4. **Few real orders.** About five orders of at least R$ 250. Both are
   preferences: when keeping them would push an asset past its target, more or
   smaller orders open, and a small contribution is a single small order.
   Brazilian assets round to whole units, foreign ones pay the exchange cost,
   and what does not complete a unit stays in cash.
5. **Checkpoints.** New money waits, and the user can include the asset for
   that contribution with one click, when:
   - the price fell by `deepFall` (50%) or more in 12 months;
   - the newest grade, at most four quarters old, is below `gradePause` (5);
   - the price is `pricePause` (1.25) times a fair value at most two quarters
     old, or more.
6. **Size check.** Above `trimAbove` (2×) its target a holding is oversized.
   The app shows the sale that brings it back to `trimTo` (1.5×), limited for
   Brazilian shares to what is left of the monthly exemption minus a R$ 1,000
   margin. It is information. The app never recommends the sale.

Missing data is no opinion: no grade, no fair value or less than a year of
prices neither helps nor holds an asset. The order list waits for any missing holding values. An unpriced
watch-only asset keeps its target and receives no order. Rounding change
and money without a destination increase the projected cash, even when its
target is zero. Cash is the only class allowed to absorb such a surplus.

`apps/api/src/domain/contribution.ts` splits the money, `contribution-pause.ts`
decides what waits, `plan-position.ts` compares holdings with targets, and
`sell-plan.ts` sizes the trims. The web app calls the same functions, so the
preview and the API cannot disagree.

Using a plan freezes it as a checklist in the browser (`localStorage`, per
user, shared by tabs). Each line becomes a transaction only when the user
records the executed quantity and price, and the reason is saved as the trade
note. The line's id is the trade's id, which makes recording idempotent. The
cash line is added to the balance by the API, never written from a balance read
earlier. Fixed income is planned as money: the app does not register it as a
trade, so its line only points to where its value is kept.

## Evidence and limits

The class ceiling is a design choice for controlling exposure. No study
below establishes that it improves returns. In particular, [automated
rebalancing in German household portfolios](https://doi.org/10.1057/s41260-020-00183-0)
did not reliably improve performance. [Barber and Odean (2000)](https://faculty.haas.berkeley.edu/odean/Papers%20current%20versions/Individual_Investor_Performance_Final.pdf)
found lower net returns among the most active traders in their US brokerage
sample. We avoid forced sales and display the cost of the modeled FX trade.
The order count is a preference. Under perfectly aligned weights, respecting
both budgets may require more small purchases.

### Historical internal experiments, before v6

Two studies were written independently, by different models, from the same
brief and the same book, each with its own simulator. Neither harness is part
of the repository.

| | Study A | Study B |
|---|---|---|
| Horizon and paths | 20 years, 2,400 scenarios | 10 years, 600 seeds × 3 price laws |
| v4-like plan against v3 without cash | +2.2% ± 0.2 mean wealth, +8.0% ± 1.0 at the 5th percentile | about even: v3 ahead by 0.4 ± 0.3 points with no valuation skill, ahead by 2.7 with good skill, behind by 0.5 with biased skill |
| Valuation tilt | skilled +2.3%, biased −0.7% | skilled +2.0% to +5.4%, zero −0.1% to +0.5%, biased −1.0% to −1.3% |
| Momentum | +0.1% | −0.8% when prices revert, +1.6% when they trend |
| Automatic trims | +0.5% wealth, +2.4% risk-adjusted | +0.5% when prices revert, −3.5% when they trend |
| Volatility or risk-contribution rules | small or never bind | small or never bind |
| Three to eight orders, R$ 100 to 500 minimum | under 0.1% | under 0.2 points |

The studies disagree on small effects and agree on the shape: follow the
targets, leave no money without a destination, drop the signals. That agreement
is the reason for the change, more than any figure in the table. Study B tested
a close relative without the 50% checkpoint, which is where study A found most
of its gain. Most of the result comes from the market and from the targets.

**Cash departs from the studies.** Both kept it out of the ranking, as a
separate goal, because a residual target can take whole contributions. The user
decided otherwise: the unassigned part is a position they chose, held in
Tesouro Selic, and must be filled like the rest. The figures above were not
measured with that rule. The nearest case, a 10.5% cash goal in study A, had
the smallest drawdowns (39.2% against 45.4% without cash) at no cost in mean
wealth.

Reading the disagreements:

- **Valuation** pays for a skilled investor and costs a biased one. Skill is
  unknown until fair values have a year of outcomes, so it moves no money.
  `valuation-skill.ts` stays as a scoreboard. Reconsider once more than half
  of the targeted stocks carry fair values and non-overlapping 12-month
  outcomes show a correlation clearly above zero.
- **Trims** depend on whether winners keep winning, which nobody knows. Hence
  an alert with the numbers instead of a recommendation.
- **The 50% checkpoint** was tested only in study A: +1.3% to +3.5% when some
  companies collapse slowly, −0.3% to −0.9% when none do or falls revert. It
  is insurance with a cost, so the user can always override it. It reads the
  native price of any asset. A broad fund that halved would also wait: funds
  cannot be told apart from companies by asset class.
- **Grade and fair-value checkpoints** had no measurable value. They stay so
  that the app does not contradict what the user just wrote.

What the studies cannot settle: the user's real risk tolerance and expenses,
how often Brazilian companies collapse, and whether targets themselves are
good. Study B saw drawdowns of 70% at the 95th percentile with this book. A
contribution plan does not make a stock portfolio safe.

## Compatibility

- `user_score_configs` and `user_contribution_plan_configs` keep their rows
  and stay in the backup, but nothing reads them. Dropping them is a separate,
  explicit decision.
- `ScoreConfig` and the old planner schemas remain only to validate those
  rows and old backups.
- Targets are never rewritten. When they pass 100%, scaling happens in memory
  and the targets editor offers it as an action.

## Acceptance criteria

- Orders, change and undeployed money add up to the contribution.
- Orders cost at most what is available, with each one charged up to the next
  cent. Units are whole on B3, have four decimals abroad and eight in crypto.
- Prices reach the plan as quoted. Rounding one to cents before multiplying it
  by the units would overspend.
- Before the order limit, adding money never lowers the common fill level. The
  limit drops the smallest order, so near a tie more money can change which
  asset is left for next time.
- Equal fills receive money in proportion to their targets.
- A missing holding value stops the plan. Missing price history alone never
  favors a purchase.
- The cost of every order fits the post-deposit budget for both its ticker
  and its class. Neither rounding nor pausing a sibling removes the limits.
- Cash in the summary, projected weights and checklist includes the same
  remainder. Skipping cash explicitly leaves it out of the checklist.
- Trims of Brazilian shares never pass the exemption left this month minus its
  margin, measured in reais. Units, BDRs, funds and foreign assets never use
  the exemption and are shown as taxed.
- Recording a line of the checklist twice, by a retry or from a second tab,
  makes one trade, and adds the cash once. The same id with other values is
  a conflict, never a silent success.
