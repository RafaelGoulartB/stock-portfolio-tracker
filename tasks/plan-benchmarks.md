# Benchmarks and total return on Performance

Answers "compared with what?" for the window of the Performance screen: CDI,
Ibovespa, S&P 500 and IPCA, by return and in money.

## Decisions

- **Opening balance.** An account may begin with one batch containing past
  purchases. The screen offers an optional completed month inside the chosen
  window, starting with the first purchase month. Its closing market value
  becomes the opening value for price returns, XIRR and benchmark cash flows.
  The ledger still supplies quantities and original cost. Starting there
  excludes the whole opening month, including any genuine first-month returns.
  The screen never infers a purchase date or silently changes the period.
- **Coverage.** Each valuation discloses tickers priced at cost, at a flat
  manual price, or with a close carried over from an earlier month. These
  approximations can affect any return and drawdown. Suppress annualization
  for incomplete price history and ask before comparing estimates. If the
  independent requests disagree on the dates or price return, show the
  history alone until both are refreshed.
- **Sources.** CDI is BCB SGS 12 (daily % rate), IPCA is SGS 433 (monthly %),
  Ibovespa is Yahoo `^BVSP` (a total-return index by construction) and the
  S&P 500 is Yahoo `^SP500TR`, in USD. One adapter per benchmark behind
  `BenchmarkProvider` (`apps/api/src/lib/benchmarks`), memory cache only.
- **Own query.** `performance.benchmarks` takes the input of
  `performance.history` and never blocks it. A benchmark that fails is
  `unavailable` with a reason (`provider`, `invalid_data`, `no_data`, `fx`)
  and the others still answer.
- **Total return, separately labelled.** Benchmarks include the income of
  their assets, so the portfolio is compared with dividends. The price return
  of `performance.history` is unchanged and shown next to it.
- **Dividends are gross.** The benchmarks are gross too, the Dividends screen
  is gross, and the provider does not say which Brazilian payouts are JCP
  (15% or 17.5% withheld), so no rate is guessed. The usual 30% US
  withholding does not apply to every USD ticker (foreign issuers, Treasury
  ETFs), so it only sizes a disclosure: "up to X of this amount".
- **Missing dividends are named.** A failed ticker is listed and its income
  left out. If every lookup fails, the comparison uses the price return and
  says that dividends are excluded. Tickers without a single payout in the
  range are listed apart, because paying nothing is normal.

## Formulas

- **Portfolio month** (Modified Dietz, income as money paid out on the day it
  arrived): `(end - start - trades + income) / (start + w·trades - w·income)`,
  `w` being the share of the month left. Holdings already fell by the payout
  and cash is not a holding, so income counts once; a buy funded by a dividend
  cancels against it. Without income this is exactly the price return.
- **Income day**: payment date when known, else ex-date, converted at that
  day's rate. Payouts still to be paid do not count. The entitlement is
  `attachDividendEntitlements`. The same payout from two providers (ex-dates
  up to 3 days apart) is one event: Yahoo's split-adjusted amount with the
  other source's payment date.
- **Index level**: CDI compounds the rates dated up to the day, so a month
  matches BCB's published monthly CDI (SGS 4391); IPCA compounds months and
  takes a linear share inside one; the others use the last close. Levels are
  converted at each day's USD/BRL from the page's FX source.
- **Benchmark return**: levels at the portfolio's own month ends, compounded
  over the months in which the portfolio has a return.
- **Same cash flow**: `sum(flow × level(end) / level(day))` over the baseline
  value, every trade and every dividend (as money out). The difference is the
  portfolio value minus that.

## Limits

- An IPCA month that is not published is missing, never zero. Its row stops at
  the last published month and compares the portfolio through that month too.
- A daily series with more than 7 days without data is treated as missing from
  there on. A malformed SGS row rejects the answer, because skipping it would
  count as a 0% day.
- Cash and fixed income stay outside, as in the monthly history. Nothing is net
  of income tax, and benchmarks carry no fees.
- A manual USD/BRL rate has no history, so it adds no currency move; the UI
  says so.
- If sales exceed what the benchmark would have held, the same-cash-flow value
  has no meaning and is omitted.
- With `ALPHA_VANTAGE_API_KEY` set, this query uses the same `auto` dividend
  source as the Dividends screen and shares its daily quota. Without it only
  ex-dates are known.

## Acceptance criteria

- The price return equals `performance.history` for the same input.
- CDI and Ibovespa match an independent calculation from the raw series.
- One failed benchmark, or a failed FX source on a BRL-only portfolio, hides
  nothing else.
- BRL and USD display, `en` and `pt-BR`, 390 and 1360 px, light and dark.
- Above and below are written and marked with an arrow, and lines differ by
  dash pattern, so nothing depends on color alone.
