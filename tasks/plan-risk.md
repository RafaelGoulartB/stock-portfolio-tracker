# Risk of today's mix

Answers three questions for someone saving for the long run: how much can this
portfolio fall, what drives that, and which holdings are really the same bet.

## Decisions

- **Today's mix, not the ledger.** Every past week uses today's weights. The
  ledger was imported at once, so realized history says little about risk.
- **Weekly returns, 104 weeks**, from Friday to Friday in the display currency.
  Weekly closes hide the different B3 and NYSE sessions. The week in progress
  never counts. A holiday carries the last close for up to 10 days.
- **Nothing is filled in.** A holding without a price for every week is left
  out and named, with the reason. Percentages, weights and money then refer to
  the measured part (cash included), so no loss is extrapolated to the rest.
  Typed prices have no past, so they are never used as history. If any held
  price is missing, the denominator for the whole portfolio is unknown.
  Report the measured amount and the reason for exclusions. Overall coverage
  and the portfolio weights of omitted positions are then null. An empty
  cash row carries no exposure and never enters the calculation.
- **Cash keeps its value in BRL.** It is still in BRL and moves with the dollar
  when the display currency is USD.
- **One joint regression for stress**, not three. The Ibovespa, the S&P 500 and
  the dollar move together, so separate regressions count one fall several
  times. On the portfolio this was built for, the dollar alone had a beta of
  -1.0 (a weaker dollar looked like a gain, because Brazilian shares rose with
  it) and 0.03 once the two indexes were held still. The joint reading can also
  be added up, which "both markets fall" does.
- **Rank correlation for groups**, with every pair above the threshold
  (complete linkage). One crash week would otherwise link everything that fell
  in it, and chains would link holdings that do not move alike.
- **No advice.** The page may say that a holding weighs more in the swings than
  in the money. It never says what to do about it.
- Own query, `risk.overview`. Nothing is stored. Thresholds and shocks live in
  `packages/shared/src/risk.ts`.

## Formulas

- Portfolio week: `sum(w_i · r_i)`, cash with `r = 0` in BRL.
- Volatility: sample standard deviation of the weeks times `sqrt(52)`.
- Worst fall: largest distance from the previous high of the compounded weeks.
  Worst month: worst 4 weeks in a row.
- Share of the swings: `w_i · cov(r_i, r_p) / var(r_p)`. The shares add up to 1
  and may be negative for a holding that softened the swings.
- Same direction: share of weeks in which two holdings both rose or both fell.
- Stress: `sum(beta_k · shock_k)`, with the Ibovespa in BRL, the S&P 500 in USD
  and USD/BRL as factors.

## Limits

- Two years hold few crises. Bigger falls are possible, and the page says so.
- Holding weights constant assumes rebalancing every week.
- Closes exclude dividends. Reinvested income could change the measured falls.
- One week can dominate the variance. When it holds 20% or more, it is named.
- Betas are linear and measured on small moves; a real crisis can be worse, and
  factors rarely stand still while another one falls.
- Fixed income has no market price in the app, so it is left out and disclosed.
- With a manual USD/BRL rate the dollar never moves: its swings are missing and
  its stress reading is unavailable. The page says so.
- Without data for a factor, its shocks are unavailable and the other betas may
  absorb part of its effect.

## Acceptance criteria

- Shares of the swings add up to 1 by asset, category and currency.
- Volatility, worst fall and betas match an independent calculation from the
  raw closes.
- One failed asset, index or FX series never fails the page.
- BRL and USD, `en` and `pt-BR`, 390 and 1360 px, light and dark.
- Bars never depend on color alone, and every number on them is also text.
