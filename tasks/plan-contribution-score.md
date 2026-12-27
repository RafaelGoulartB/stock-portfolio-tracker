# Contribution plan

The engine is v6 (`CONTRIBUTION_POLICY.version` `2026-12-27-v6`, in
`packages/shared/src/contribution.ts`). It replaces the score of v1 to v3.

## Decision

The investor chooses the assets and their targets. The planner uses new
money to reduce relative shortfalls under those constraints. Neither the
ranking nor a change in distance predicts returns.

1. **Cash is an asset.** Its target is what the user left unassigned
   (`plan-cash-balance.md`), and it is bought by value under the same rule as
   the others. It can be excluded once. Using existing cash is opt-in per
   contribution, capped by both the requested amount and surplus above the
   post-deposit cash target. The raw BRL balance limits the withdrawal even
   in USD view. The investor enters either a maximum to use or a minimum
   balance to keep for this contribution. The latter is converted up to the
   next BRL ledger unit before spendable cents are rounded down. Both are
   restrictions on moving existing cash only. Neither changes how new money
   fills the cash target. A transfer between investments never increases book
   size.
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
   The order breakdown distinguishes today's weight, the lower weight with
   new money still unassigned, and the final weight. It shows each ceiling
   alongside total purchases in the class. Class labels do not reveal overlap
   within funds. The concentration comparison separately ranks direct stocks
   and BDRs today, after purchases and at target weights. It shows the largest
   position and up to three leaders as shares of the whole portfolio, including
   cash. Multiple tickers for an issuer remain distinct. Missing holding
   prices prevent a reliable current ranking.
4. **Executable orders.** The preferences are five orders and a BRL 250
   minimum, converted at spot when needed. The engine can relax either to
   avoid abandoning feasible purchases. Whole units, currency costs and
   fractional lots are settled separately. If the user requests a hard cap,
   keep the executable purchases with the lowest fills, favoring the larger
   order on a tie. Recompute within the original asset and class budgets.
   Cash takes no slot in the hard cap. Show both lists' costs, purchase counts,
   cash and distance. Warn if the chosen list moves further from the targets.
5. **Checkpoints.** Ask the user to review a purchase if any of these applies.
   - The price fell by `deepFall` (50%) or more in 12 months.
   - The newest grade, at most four quarters old, is below `gradePause` (5).
   - The price is at least `pricePause` (1.25) times a fair value at most two quarters old.

   The thresholds are configurable in code and serve as prompts. They
   do not estimate failure probabilities. Exceptions require an explanation
   for this contribution. A change in the examined pause, effective target,
   quote or execution price invalidates the exception. The purchase still
   needs budget and a valid lot.
6. **Size check.** Above `trimAbove` (2×) its target a holding is oversized.
   Compare a no-sale dilution timeline with a hypothetical reduction to
   `trimTo` (1.5×) using the existing sale limits. A deposit timeline holds
   quotes and FX fixed and assumes no further purchases of that holding. No
   trade or tax exemption is guaranteed.
7. **Missing data.** No grade, no fair value or less than a year of prices
   leaves that particular checkpoint unavailable. An unpriced holding stops
   the plan and hides portfolio weights, gaps and cash surplus estimates.
   Its target still counts in the same proportions. An unpriced watch-only
   asset keeps its target and receives no
   order. Rounding change and money without a destination increase the
   projected cash, even at a zero target. Cash alone absorbs surplus.
8. **Price checks.** The plan and the local checklist show the source and
   observation day of each quote. Manual prices have no market date. A cached
   price served during revalidation carries a warning. A refresh requests new
   spot quotes and leaves manual prices and a started checklist untouched.
   Failure of the 12-month check is visible separately from a missing quote.
9. **Conversion cost.** For USD purchases funded in BRL, the default
   estimate combines two factors (1.5% and 1.1%) multiplicatively. This is
   an illustrative cost, not a determination of the tax due. An optional
   all-in percentage over spot replaces both factors for this plan only.
   A zero cost uses spot. This changes the units the plan can afford and
   can redistribute change. It never revalues existing assets. The frozen
   checklist shows the assumed rate separately from the actual trade rate.

`apps/api/src/domain/contribution.ts` splits the money, `contribution-pause.ts`
decides what waits, `plan-position.ts` compares holdings with targets, and
`sell-plan.ts` sizes the trims. The web app uses these domain functions for local previews.

Using a plan freezes a checklist in the browser per user, shared across tabs.
Each purchase is recorded only on confirmation. The line ID makes retries
idempotent. The checklist compares actual quantities, prices, fees and FX
with the estimate. Only a complete set of receipts permits a suggestion for
the cash movement. A higher cost never authorizes an increased withdrawal.
A settled list compares confirmed purchases including fees plus the signed
cash movement with the planned new money. Skipped or separately handled
items, or a missing conversion, leave that total unknown. These local
receipts are a snapshot. Later edits and reversals change the ledger only.
Discarding an unfinished list needs confirmation and never reverses a trade.
Fixed income is managed through its own balance. For bank deposits that
differ from the estimate see [statement reconciliation](plan-goals.md).

## Reviewing a discretionary trade

The asset page uses the same executable lots, spend ceilings and allocation
distance as the planner. Compare investing the same new amount in one ticker
with the default plan. If no targets were assigned the reference leaves the
deposit in cash. A hypothetical sale moves a proportional share of the marked
value to cash before costs and taxes. Compare with continuing to hold. The
two price shocks vary only the selected ticker and keep FX constant. The
exercise cannot send an order, lift a pause, save a trade or edit a target.

## Evidence and limits

- [Barber and Odean (2008)](https://doi.org/10.1093/rfs/hhm079) found that
  individual buyers in their data were attracted to stocks capturing public
  attention. Recent winners receive no bonus. The overview focuses on the
  monthly plan with daily changes available on demand.
- [Madrian and Shea (2001)](https://doi.org/10.1162/003355301753265543)
  found that many automatically enrolled participants kept the starting
  contribution and fund allocation in a US retirement plan. Asking for a
  deliberate amount instead of prefilling all available cash is a precaution
  inspired by that setting. The paper did not study this withdrawal choice.
- [Odean (1998)](https://doi.org/10.1111/0022-1082.00072) observed the
  disposition effect in brokerage records. [Barber and Odean (2000)](https://doi.org/10.1111/0022-1082.00226)
  found lower net returns among the most active traders in their sample.
  Offer dilution before a sale and display modeled costs. Neither finding
  establishes the right decision on an individual security.
- [Elkind et al.](https://dspace.mit.edu/entities/publication/1503d6f7-5a75-4c09-b891-5525e11b4311)
  found that abrupt reductions in equity holdings clustered in market
  downturns. The comparison offers a separate prompt for liquidity needs
  because a planned withdrawal and a reaction to recent prices can have
  very different motives.
- [Goetzmann and Kumar (2008)](https://doi.org/10.1093/rof/rfn005)
  observed underdiversification in US brokerage accounts, including among
  investors who followed trends. Showing the leading tickers helps users
  decide what to stress test. Three is a display choice. The study establishes
  neither a safe portfolio weight nor a causal effect of this interface.
- [Lord, Lepper and Preston (1984)](https://pubmed.ncbi.nlm.nih.gov/6527215/)
  studied considering opposing evidence in judgment tasks. The optional
  review prompts and the request to justify a one-time exception adapt this
  idea. Their experiments did not measure portfolio returns.
- [DeMiguel, Garlappi and Uppal (2009)](https://doi.org/10.1093/rfs/hhm083)
  document how hard it is to improve on simple rules out of sample.
  [Horn and Oehler (2020)](https://doi.org/10.1057/s41260-020-00183-0)
  found no reliable gain from automatic rebalancing in the German households
  they studied. Here the objective is exposure control. There is no claim
  of a premium from rebalancing or of a safe mix for every investor.
- No cited study tested this implementation, its thresholds, the user's
  targets or any particular mix of Brazilian and US assets. The cutoffs are
  design choices. A historical fair-value correlation can be noisy and can
  contain overlapping observations. It never increases a purchase.

## Reproducible allocation stress tests

Run `pnpm --filter @portifolio-tracker/api exec tsx src/dev/contribution-scenarios.ts`.
The generator uses 60 starting seeds per case, 48 monthly deposits and
four combinations of purchase limits and explicit cash reuse, for 57,600
plans. Each path starts from BRL 60,000 at target or randomized exposure
around that amount. The synthetic targets are 30% Brazilian shares, 25%
US shares, 30% ETFs, 3% crypto and 12% cash. Foreign purchases use a
hypothetical 2.6% conversion charge. Cash prices stay flat. The replay
does not use market history, a database, taxes or actual asset returns.

The distance is half the sum of absolute asset weight gaps, including cash.
The table shows equal-weighted monthly averages without cash reuse. A smaller
distance measures closer adherence to the selected targets. It says nothing
about wealth, drawdowns or expected returns.

| Synthetic case | Flexible purchases | Hard cap of five | Flexible distance (pp) | Capped distance (pp) |
| --- | ---: | ---: | ---: | ---: |
| Flat prices, aligned start | 13.81 | 4.96 | 0.20 | 2.00 |
| Alternating price shocks | 4.55 | 4.13 | 2.07 | 2.13 |
| ETF purchases paused for 30 months | 3.70 | 3.53 | 11.57 | 11.59 |
| BRL 250 per month instead of BRL 2,000 | 1.36 | 1.36 | 9.89 | 9.89 |
| 60% Brazilian share loss and 12 months on hold | 3.82 | 3.54 | 12.02 | 12.08 |

The flat case illustrates the cost of a hard cap. Unused money increases
cash while other investments wait. Allowing full surplus reuse lowered the
flexible plan's distance in the prolonged ETF pause from 11.57 to 8.12 pp
and raised monthly modeled FX costs from BRL 23.26 to BRL 27.85. A user
may need the cash for expenses. Keep that decision explicit.

## Compatibility

- `user_score_configs` and `user_contribution_plan_configs` keep their rows
  and stay in the backup, but nothing reads them. Dropping them is a separate,
  explicit decision.
- `ScoreConfig` and the old planner schemas remain only to validate those
  rows and old backups.
- Targets are never rewritten. When they pass 100%, scaling happens in memory
  and the targets editor offers it as an action.

## Acceptance criteria

- Orders, change and undeployed money add up to the contribution plus the
  amount of existing cash actually used. Every withdrawal respects both
  the raw balance and the post-deposit cash target.
- Orders cost at most what is available, with each one charged up to the next
  cent. Units are whole on B3, have four decimals abroad and eight in crypto.
- Prices reach the plan as quoted. Rounding one to cents before multiplying it
  by the units would overspend.
- Before the order limit, adding money never lowers the common fill level.
  The flexible limit removes small orders only when the budget still fits.
  An explicit hard cap instead prioritizes lower fills. Near a tie, more
  money can change which asset is left for next time.
- Equal fills receive proportional amounts before limits and lot rounding.
- A missing holding value stops the plan. Missing price history alone never
  favors a purchase.
- The cost of every order fits the post-deposit budget for both its ticker
  and its class. Neither rounding nor pausing a sibling removes the limits.
- Cash in the summary, projected weights and checklist includes the same
  remainder. Skipping cash explicitly leaves it out of the checklist.
- Trims of Brazilian shares never pass the exemption left this month minus its
  margin, measured in reais. The simulation applies no such allowance to
  units, BDRs, funds or foreign assets.
- Recording a line of the checklist twice, by a retry or from a second tab,
  makes one trade, and adds the cash once. The same id with other values is
  a conflict, never a silent success.
